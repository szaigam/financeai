"""Risk, audit and close arithmetic. Rates and populations arrive with each request; nothing here holds a policy."""
import hashlib
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize, to_storage

router = APIRouter()
HUNDRED = Decimal(100)


class EclBucket(BaseModel):
    label: str
    exposure: Amount
    rate_percent: Amount


class EclRequest(BaseModel):
    buckets: list[EclBucket]
    existing_allowance: Amount
    minor_units: int


@router.post("/v1/assurance/ecl")
def expected_credit_loss(req: EclRequest) -> dict:
    """Provision matrix: each aging bucket's exposure times its rate. A credit balance in a bucket carries no allowance."""
    lines = []
    total = ZERO
    for bucket in req.buckets:
        allowance = quantize(max(bucket.exposure, ZERO) * bucket.rate_percent / HUNDRED, req.minor_units)
        total += allowance
        lines.append({"label": bucket.label, "exposure": to_storage(bucket.exposure), "rate_percent": format(bucket.rate_percent, "f"), "allowance": to_storage(allowance)})
    return {"lines": lines, "required": to_storage(total), "existing": to_storage(req.existing_allowance), "adjustment": to_storage(total - req.existing_allowance)}


class Exposure(BaseModel):
    name: str
    amount: Amount


class ConcentrationRequest(BaseModel):
    rows: list[Exposure]
    top: int


@router.post("/v1/assurance/concentration")
def concentration(req: ConcentrationRequest) -> dict:
    owed = sorted((r for r in req.rows if r.amount > ZERO), key=lambda r: r.amount, reverse=True)
    total = sum((r.amount for r in owed), ZERO)
    rows = [{"name": r.name, "amount": to_storage(r.amount), "share_percent": format(quantize(r.amount / total * HUNDRED, 2), "f")} for r in owed]
    top = sum((r.amount for r in owed[: req.top]), ZERO)
    return {
        "rows": rows, "total": to_storage(total), "top_count": min(req.top, len(owed)),
        "top_share_percent": None if total == ZERO else format(quantize(top / total * HUNDRED, 2), "f"),
    }


class SampleRequest(BaseModel):
    population: list[str]
    size: int
    seed: str


@router.post("/v1/assurance/sample")
def sample(req: SampleRequest) -> dict:
    """Ranks each item by a hash of the seed and its id, so anyone with the seed and the population can reproduce the selection."""
    ranked = sorted(set(req.population), key=lambda item: hashlib.sha256(f"{req.seed}|{item}".encode()).hexdigest())
    return {"selected": ranked[: max(req.size, 0)], "population_size": len(ranked), "method": "SHA-256 rank of seed and journal id"}


class SubstantiationRow(BaseModel):
    id: str
    ledger_balance: Amount
    supported_balance: Amount | None = None


class SubstantiationRequest(BaseModel):
    rows: list[SubstantiationRow]


@router.post("/v1/assurance/substantiation")
def substantiation(req: SubstantiationRequest) -> dict:
    rows = []
    for row in req.rows:
        difference = None if row.supported_balance is None else row.ledger_balance - row.supported_balance
        rows.append({"id": row.id, "difference": None if difference is None else to_storage(difference), "agrees": difference == ZERO})
    return {"rows": rows, "unsupported": sum(1 for r in rows if not r["agrees"])}


ONE = Decimal(1)
_RATIO_PLACES = 4


def _rquant(v: Decimal | None) -> str | None:
    return None if v is None else format(quantize(v, _RATIO_PLACES), "f")


class ScheduleIIIPeriod(BaseModel):
    label: str
    current_assets: Amount
    current_liabilities: Amount
    total_debt: Amount
    total_equity: Amount
    total_assets: Amount
    revenue: Amount
    cogs: Amount
    net_income: Amount
    depreciation: Amount = ZERO
    interest_expense: Amount = ZERO
    ebit: Amount
    inventory: Amount = ZERO
    receivables: Amount = ZERO
    payables: Amount = ZERO
    short_term_investments: Amount = ZERO
    investment_income: Amount = ZERO
    purchases: Amount | None = None
    principal_repaid: Amount | None = None
    pp_and_e: Amount = ZERO
    cash_and_equivalents: Amount = ZERO
    non_current_liabilities: Amount = ZERO


class ScheduleIIIRequest(BaseModel):
    current: ScheduleIIIPeriod
    comparative: ScheduleIIIPeriod
    opening_for_comparative: ScheduleIIIPeriod | None = None
    variance_threshold: Amount = Decimal("0.25")  # 25%


@router.post("/v1/assurance/schedule-iii")
def schedule_iii(req: ScheduleIIIRequest) -> dict:
    """Schedule III / Statutory Regulatory 11 Ratios with >25% variance Explanation flag (R08)."""
    def _compute(cur: ScheduleIIIPeriod, prev: ScheduleIIIPeriod | None) -> dict[str, Decimal | None]:
        def avg(a: Decimal, b: Decimal | None) -> Decimal:
            return (a + b) / Decimal(2) if b is not None else a

        eq_base = avg(cur.total_equity, prev.total_equity if prev else None)
        inv_base = avg(cur.inventory, prev.inventory if prev else None)
        ar_base = avg(cur.receivables, prev.receivables if prev else None)
        ap_base = avg(cur.payables, prev.payables if prev else None)
        if cur.purchases is not None:
            purchases = cur.purchases
        elif prev is not None:
            purchases = cur.cogs + cur.inventory - prev.inventory
        else:
            purchases = cur.cogs

        wc = cur.current_assets - cur.current_liabilities
        cap_emp = cur.total_assets - cur.current_liabilities
        dscr_denom = cur.interest_expense + (cur.principal_repaid or ZERO)
        return {
            "current_ratio": cur.current_assets / cur.current_liabilities if cur.current_liabilities > ZERO else None,
            "debt_equity_ratio": cur.total_debt / cur.total_equity if cur.total_equity > ZERO else None,
            "dscr": (cur.net_income + cur.depreciation + cur.interest_expense) / dscr_denom if (cur.principal_repaid is not None and dscr_denom > ZERO) else None,
            "roe": cur.net_income / eq_base if eq_base > ZERO else None,
            "inventory_turnover": cur.cogs / inv_base if inv_base > ZERO else None,
            "receivables_turnover": cur.revenue / ar_base if ar_base > ZERO else None,
            "payables_turnover": purchases / ap_base if ap_base > ZERO else None,
            "net_capital_turnover": cur.revenue / wc if wc > ZERO else None,
            "net_profit_ratio": cur.net_income / cur.revenue if cur.revenue > ZERO else None,
            "roce": cur.ebit / cap_emp if cap_emp > ZERO else None,
            "roi": cur.investment_income / cur.short_term_investments if cur.short_term_investments > ZERO else None,
        }

    cur_vals = _compute(req.current, req.comparative)
    cmp_vals = _compute(req.comparative, req.opening_for_comparative)
    meta = [
        ("current_ratio", "(a) Current ratio", "Current assets ÷ Current liabilities", "TIMES"),
        ("debt_equity_ratio", "(b) Debt-equity ratio", "Total debt ÷ Shareholders equity", "TIMES"),
        ("dscr", "(c) Debt service coverage ratio", "(NI + D&A + Interest) ÷ (Interest + Principal)", "TIMES"),
        ("roe", "(d) Return on equity", "NI ÷ Average equity", "PERCENT"),
        ("inventory_turnover", "(e) Inventory turnover", "COGS ÷ Average inventory", "TIMES"),
        ("receivables_turnover", "(f) Trade receivables turnover", "Revenue ÷ Average trade receivables", "TIMES"),
        ("payables_turnover", "(g) Trade payables turnover", "Purchases ÷ Average trade payables", "TIMES"),
        ("net_capital_turnover", "(h) Net capital turnover", "Revenue ÷ Working capital", "TIMES"),
        ("net_profit_ratio", "(i) Net profit ratio", "NI ÷ Revenue", "PERCENT"),
        ("roce", "(j) Return on capital employed", "EBIT ÷ (Total assets − Current liabilities)", "PERCENT"),
        ("roi", "(k) Return on investment", "Investment income ÷ Short-term investments", "PERCENT"),
    ]
    rows = []
    explain_count = 0
    for key, label, formula, unit in meta:
        c, p = cur_vals[key], cmp_vals[key]
        if c is not None and p is not None and p != ZERO:
            var_dec = (c / p) - ONE
            flag = "Explain" if abs(var_dec) > req.variance_threshold else "OK"
            var_pct = format(quantize(var_dec * HUNDRED, 2), "f")
        elif c is not None and p == ZERO and c == ZERO:
            var_pct = "0.00"
            flag = "OK"
        else:
            var_pct = None
            flag = "OK" if c is not None else "N/A"
        if flag == "Explain":
            explain_count += 1
        rows.append({
            "key": key, "label": label, "formula": formula, "unit": unit,
            "current": _rquant(c), "comparative": _rquant(p),
            "variance_pct": var_pct, "status": flag,
        })
    return {
        "current_label": req.current.label,
        "comparative_label": req.comparative.label,
        "variance_threshold_pct": format(quantize(req.variance_threshold * HUNDRED, 2), "f"),
        "explain_count": explain_count,
        "ratios": rows,
        "balance_sheet_abstract": {
            "shareholders_funds": {"current": to_storage(req.current.total_equity), "comparative": to_storage(req.comparative.total_equity)},
            "non_current_liabilities": {"current": to_storage(req.current.non_current_liabilities), "comparative": to_storage(req.comparative.non_current_liabilities)},
            "current_liabilities": {"current": to_storage(req.current.current_liabilities), "comparative": to_storage(req.comparative.current_liabilities)},
            "total_equity_and_liabilities": {"current": to_storage(req.current.total_equity + req.current.non_current_liabilities + req.current.current_liabilities), "comparative": to_storage(req.comparative.total_equity + req.comparative.non_current_liabilities + req.comparative.current_liabilities)},
            "pp_and_e": {"current": to_storage(req.current.pp_and_e), "comparative": to_storage(req.comparative.pp_and_e)},
            "current_investments": {"current": to_storage(req.current.short_term_investments), "comparative": to_storage(req.comparative.short_term_investments)},
            "inventories": {"current": to_storage(req.current.inventory), "comparative": to_storage(req.comparative.inventory)},
            "trade_receivables": {"current": to_storage(req.current.receivables), "comparative": to_storage(req.comparative.receivables)},
            "cash_and_equivalents": {"current": to_storage(req.current.cash_and_equivalents), "comparative": to_storage(req.comparative.cash_and_equivalents)},
            "total_assets": {"current": to_storage(req.current.total_assets), "comparative": to_storage(req.comparative.total_assets)},
        },
    }


class AuditMaterialityRequest(BaseModel):
    profit_before_tax: Amount
    net_income: Amount
    # The benchmarks come from the company's assumptions or the platform settings (audit_*_pct); none is built in.
    materiality_pct: Amount
    pm_pct: Amount
    trivial_pct: Amount
    # Tax expense for the range; the effective rate is tax over profit before tax (checked positive below).
    tax_expense: Amount
    # Balances from which additions and average debt are worked out here.
    current_ppe: Amount = ZERO
    prior_ppe: Amount = ZERO
    current_debt: Amount = ZERO
    prior_debt: Amount = ZERO
    facility_rates: list[Amount] = []
    prior_depreciation: Amount = ZERO
    current_depreciation: Amount = ZERO
    depreciation_rate: Amount | None = None
    ar_balance: Amount = ZERO
    ar_prior: Amount = ZERO
    ar_ecl_provision: Amount = ZERO
    suggested_ecl_amount: Amount = ZERO
    share_capital_change: Amount = ZERO
    shares_prior: Amount | None = None
    shares_current: Amount | None = None
    interest_expense: Amount = ZERO
    sti_balance: Amount = ZERO
    sti_income: Amount = ZERO
    sti_yield: Amount | None = None
    minor_units: int = 2


@router.post("/v1/assurance/audit-materiality")
def audit_materiality(req: AuditMaterialityRequest) -> dict:
    """ISA 320 Audit Materiality benchmarks & automated analytical audit findings (R07)."""
    if req.profit_before_tax <= ZERO:
        return {"valid": False, "reason": "Profit before tax must be positive to compute PBT-based ISA 320 materiality."}
    om = req.profit_before_tax * req.materiality_pct
    pm = om * req.pm_pct
    trivial = om * req.trivial_pct

    pp_additions = req.current_ppe - req.prior_ppe + req.current_depreciation  # net of disposals
    avg_debt = (req.current_debt + req.prior_debt) / 2
    # Simple average of the active facilities' stated rates (percentages), as a fraction.
    stated_rate = sum(req.facility_rates, ZERO) / len(req.facility_rates) / HUNDRED if req.facility_rates else None

    def _finding(code: str, area: str, desc: str, impact: Decimal, rec: str, review: bool = False) -> dict:
        ratio_pm = impact / pm if pm > ZERO else ZERO
        sev = "High" if impact >= om else ("Medium" if impact >= trivial else "Low")
        status = "Review" if impact >= trivial or review else "OK"
        return {
            "code": code, "area": area, "description": desc,
            "impact": to_storage(quantize(impact, req.minor_units)),
            "pct_of_pm": format(quantize(ratio_pm * HUNDRED, 2), "f"),
            "severity": sev, "status": status, "recommendation": rec,
        }

    findings: list[dict] = []
    # Fixed assets: additions with unchanged/zero incremental depreciation
    flagged = pp_additions > ZERO and req.current_depreciation <= req.prior_depreciation
    unsized = flagged and req.depreciation_rate is None
    fa_impact = pp_additions * req.depreciation_rate if flagged and req.depreciation_rate is not None else ZERO
    findings.append(_finding(
        "AF-FA", "Fixed assets",
        (f"PP&E additions of {to_storage(pp_additions)} with D&A at {to_storage(req.current_depreciation)} vs prior {to_storage(req.prior_depreciation)}."
         + (" Enter the depreciation rate in the company assumptions to size the effect." if unsized else "")) if flagged else "Fixed asset depreciation consistent with additions.",
        fa_impact, "Verify capitalisation dates and charge depreciation from date available for use.", review=unsized,
    ))
    # Receivables: AR growth with zero ECL
    ar_impact = req.suggested_ecl_amount if (req.ar_balance > req.ar_prior and req.ar_ecl_provision == ZERO) else ZERO
    findings.append(_finding(
        "AF-AR", "Receivables",
        f"Receivables grew from {to_storage(req.ar_prior)} to {to_storage(req.ar_balance)} with no ECL allowance." if ar_impact > ZERO else "Receivables allowance consistent with exposure.",
        ar_impact, "Recognise IFRS 9 expected credit loss provision based on aging matrix.",
    ))
    # Equity / EPS: Share capital increase with unchanged share count
    eq_impact = req.share_capital_change if (req.share_capital_change > ZERO and req.shares_prior is not None and req.shares_current is not None and req.shares_current == req.shares_prior) else ZERO
    findings.append(_finding(
        "AF-EQ", "Equity / EPS",
        f"Share capital increased by {to_storage(req.share_capital_change)} while share count remained flat." if eq_impact > ZERO else "Share count movement consistent with share capital.",
        eq_impact, "Confirm share issuance terms and restate weighted-average shares (IAS 33).",
    ))
    # Finance cost: Interest vs Average debt * stated rate
    fin_impact = abs(req.interest_expense - avg_debt * stated_rate) if (stated_rate is not None and avg_debt > ZERO) else ZERO
    findings.append(_finding(
        "AF-FIN", "Finance cost",
        f"Recorded interest {to_storage(req.interest_expense)} differs from {format(quantize(stated_rate * HUNDRED, 4), 'f')}% of avg debt ({to_storage(avg_debt)})." if fin_impact > ZERO and stated_rate is not None else "Finance cost aligns with average debt.",
        fin_impact, "Reconcile interest accruals against average borrowings schedule.",
    ))
    # Investments: STI holding with zero investment income
    inv_impact = (req.sti_balance * req.sti_yield) if (req.sti_balance > ZERO and req.sti_income == ZERO and req.sti_yield is not None) else ZERO
    findings.append(_finding(
        "AF-INV", "Investments",
        f"Short-term investments of {to_storage(req.sti_balance)} show zero investment income." if inv_impact > ZERO else "Investment yield recorded or no idle STI.",
        inv_impact, "Verify accrued return / custody statements for short-term investments.",
    ))

    unadj_pre_tax = -(fa_impact + ar_impact)
    tax_rate = req.tax_expense / req.profit_before_tax
    unadj_post_tax = unadj_pre_tax * (ONE - tax_rate)
    adj_ni = req.net_income + unadj_post_tax
    breach = abs(unadj_pre_tax) >= om
    open_reviews = sum(1 for f in findings if f["status"] == "Review")

    return {
        "valid": True,
        "overall_materiality": to_storage(quantize(om, req.minor_units)),
        "performance_materiality": to_storage(quantize(pm, req.minor_units)),
        "clearly_trivial": to_storage(quantize(trivial, req.minor_units)),
        "findings": findings,
        "open_findings": open_reviews,
        "unadjusted_pre_tax_total": to_storage(quantize(unadj_pre_tax, req.minor_units)),
        "effective_tax_rate": format(quantize(tax_rate * HUNDRED, 2), "f"),
        "unadjusted_after_tax_total": to_storage(quantize(unadj_post_tax, req.minor_units)),
        "adjusted_net_income": to_storage(quantize(adj_ni, req.minor_units)),
        "aggregate_vs_materiality": "Breach" if breach else "Within",
        "indicative_opinion": "Adjust or qualify" if breach else "Unmodified (immaterial)",
    }
