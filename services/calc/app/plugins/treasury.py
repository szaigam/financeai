"""Financial statement analysis and treasury arithmetic.

Ratio definitions, buckets, scenarios and labels arrive with each request. An undefined figure is None, never zero.
"""
import calendar
from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, pct_change, quantize, to_storage
from ..statements import (
    AccountAmount,
    BalanceSheetRequest,
    CashFlowRequest,
    IncomeStatementRequest,
    LayoutLine,
    _cash_total,
    balance_sheet,
    by_section,
    cash_flow,
    income_statement,
    position_measures,
    profit_measures,
    signed,
)

router = APIRouter()
RATIO_PLACES = 4
HUNDRED = Decimal(100)
ONE = Decimal(1)


def _opt(value: Decimal | None) -> str | None:
    return None if value is None else to_storage(value)


class Row(AccountAmount):
    subtype: str = ""
    # The account's plan_account_tags view codes (LAND, SHARE_CAPITAL, SALES_MARKETING, RESEARCH_DEVELOPMENT, ...).
    tags: list[str] = []


def _flows(movements: list[Row], extras: dict[str, Decimal]) -> dict[str, Decimal]:
    totals = by_section([r for r in movements if r.statement == "PL"])
    profit = profit_measures(totals)
    flow = cash_flow(CashFlowRequest(movements=movements))
    ocf, cfi = Decimal(flow["operating"]), Decimal(flow["investing"])
    principal = extras["principal_repaid"] if "principal_repaid" in extras else extras.get("scheduled_principal_repayment", ZERO)
    return {
        **profit,
        "cogs": totals.get("COGS", ZERO), "opex": totals.get("OPEX", ZERO),
        "depreciation": totals.get("DEPRECIATION", ZERO), "other_income": totals.get("OTHER_INCOME", ZERO),
        # Operating expenses tagged by function; the rest of operating expenses is general and administrative.
        "sales_marketing_expense": sum((signed(r) for r in movements if r.statement == "PL" and "SALES_MARKETING" in r.tags), ZERO),
        "research_development_expense": sum((signed(r) for r in movements if r.statement == "PL" and "RESEARCH_DEVELOPMENT" in r.tags), ZERO),
        "finance_cost": totals.get("FINANCE_COST", ZERO), "tax": totals.get("TAX", ZERO),
        "operating_cash_flow": ocf, "free_cash_flow": ocf + cfi, "accruals": profit["net_income"] - ocf,
        "debt_service": totals.get("FINANCE_COST", ZERO) + principal,
        # Costs before tax, for expense growth.
        "total_expenses": totals.get("COGS", ZERO) + totals.get("OPEX", ZERO) + totals.get("DEPRECIATION", ZERO) + totals.get("FINANCE_COST", ZERO),
        # Day-to-day costs paid in cash, for the defensive interval.
        "cash_operating_costs": totals.get("COGS", ZERO) + totals.get("OPEX", ZERO),
        # Operating profit after tax at the company's own effective rate (tax ÷ profit before tax); see _unavailable.
        "nopat": profit["ebit"] * (ONE - totals.get("TAX", ZERO) / profit["profit_before_tax"]) if profit["profit_before_tax"] > ZERO else ZERO,
    }


def _positions(closing: list[Row]) -> dict[str, Decimal]:
    position = position_measures(closing)

    def subtype(*codes: str) -> Decimal:
        return sum((signed(r) for r in closing if r.subtype in codes), ZERO)

    cash = _cash_total(closing)
    debt = sum((signed(r) for r in closing if r.is_debt), ZERO)
    inventory = subtype("INVENTORY")
    investments = subtype("SHORT_TERM_INVESTMENT")
    return {
        **position, "cash": cash, "receivables": subtype("RECEIVABLES"), "inventory": inventory, "payables": subtype("PAYABLES"),
        "quick_assets": position["current_assets"] - inventory, "total_debt": debt,
        # Current assets that are not cash, receivables or stock (prepayments, deposits, short-term investments...).
        "other_current_assets": position["current_assets"] - cash - subtype("RECEIVABLES") - inventory,
        # Net debt is debt less cash and short-term investments, the liquid assets that could repay it.
        "net_debt": debt - cash - subtype("SHORT_TERM_INVESTMENT"),
        "working_capital": position["current_assets"] - position["current_liabilities"],
        "short_term_investments": investments, "liquid_assets": cash + investments,
        "defensive_assets": cash + investments + subtype("RECEIVABLES"),
        "non_current_assets": position["total_assets"] - position["current_assets"],
        "non_current_liabilities": position["total_liabilities"] - position["current_liabilities"],
        "land": sum((signed(r) for r in closing if "LAND" in r.tags), ZERO),
        "depreciable_non_current_assets": position["total_assets"] - position["current_assets"] - sum((signed(r) for r in closing if "LAND" in r.tags), ZERO),
        "share_capital": sum((signed(r) for r in closing if "SHARE_CAPITAL" in r.tags), ZERO),
        "capital_employed": position["total_assets"] - position["current_liabilities"],
        # Debt plus equity, less cash and short-term investments: the capital the operations use.
        "invested_capital": debt + position["total_equity"] - cash - investments,
    }


def _unavailable(flows: dict[str, Decimal], positions: dict[str, Decimal], extras: dict[str, Decimal]) -> dict[str, str]:
    """Measures that cannot be worked out from what was recorded, with the reason, so no ratio shows a guess."""
    out: dict[str, str] = {}
    if flows["profit_before_tax"] <= ZERO:
        out["nopat"] = "Profit before tax is not positive, so there is no effective tax rate to apply to operating profit."
    if "principal_repaid" not in extras and "scheduled_principal_repayment" not in extras and positions["total_debt"] != ZERO:
        out["debt_service"] = "Principal repayments are not recorded for this company (record them under Treasury, debt), so debt service cannot be measured."
    if extras.get("opening_unknown"):
        reason = ("This range holds the first uploaded balance sheet and nothing is recorded before it, so its figures are balances, "
                  "not movements, and no cash flow can be derived. Upload the previous year's balance sheet to measure it.")
        for key in ("operating_cash_flow", "free_cash_flow", "accruals"):
            out[key] = reason
    return out


class RatioDefinition(BaseModel):
    ratio_key: str
    formula_id: str | None = None
    category_code: str = ""
    label: str = ""
    formula: str = ""
    numerator_key: str | None = None
    denominator_key: str | None = None
    multiplier: Amount = Decimal(1)
    times_days: bool = False
    use_average: bool = False
    # NUMERATOR or DENOMINATOR: the side that is a flow, annualised by 12 / months in the range when set against a balance.
    annualise: str | None = None
    positive_denominator: bool = False
    unit_code: str = "TIMES"
    suffix: str = ""
    lower_is_better: bool = False
    review_below: Amount | None = None
    review_above: Amount | None = None
    notable_change_pct: Amount | None = None


class MeasureRule(BaseModel):
    measure_key: str
    label: str
    in_growth: bool = False
    notable_growth_pct: Amount | None = None
    rise_is_bad: bool = False


class Composition(BaseModel):
    ratio_key: str
    component_key: str
    sign: int


class DupontStep(BaseModel):
    step_no: int
    label: str
    formula: str
    numerator_key: str
    denominator_key: str
    # NUMERATOR or DENOMINATOR: the flow side, annualised as the ratio report annualises it (dupont_steps.annualise).
    annualise: str | None = None


class DupontModel(BaseModel):
    code: str
    label: str
    result_ratio_key: str
    steps: list[DupontStep]


class Peer(BaseModel):
    id: str
    ratio_key: str
    peer_name: str
    period_label: str
    value: Amount
    source_note: str


class RangeData(BaseModel):
    label: str = ""
    start: str
    end: str
    days_in_year: int | None = None
    # The months of trading the movements cover (twelve for each annual statement posted into one month); the range's
    # calendar months when not given.
    flow_months: int | None = None
    movements: list[Row]
    closing: list[Row]
    opening: list[Row] = []
    has_opening: bool = False
    extras: dict[str, Amount] = {}


def _context(data: RangeData, days_in_year: int | None = None) -> dict:
    flows, positions = _flows(data.movements, data.extras), _positions(data.closing)
    opening_pos = _positions(data.opening) if data.has_opening else None
    if opening_pos is not None:
        flows["purchases"] = flows["cogs"] + positions["inventory"] - opening_pos["inventory"]
        purchases_basis = "COGS_PLUS_DELTA_INVENTORY"
    else:
        flows["purchases"] = flows["cogs"]
        purchases_basis = "COGS_FALLBACK"
    if "principal_repaid" in data.extras:
        debt_service_basis = "ACTUAL_DEBT_TXN"
    elif "scheduled_principal_repayment" in data.extras:
        debt_service_basis = "ASSUMED_POLICY"
    else:
        debt_service_basis = "UNAVAILABLE" if positions["total_debt"] != ZERO else "NO_DEBT"
    effective_days = days_in_year or data.days_in_year
    calc_days = int(effective_days) if effective_days and effective_days > 0 else (date.fromisoformat(data.end) - date.fromisoformat(data.start)).days + 1
    # Calendar months the range covers, so a month's or a quarter's flows can be put on a yearly footing.
    d1, d2 = date.fromisoformat(data.start), date.fromisoformat(data.end)
    months = data.flow_months or max(1, (d2.year - d1.year) * 12 + d2.month - d1.month + 1)
    return {
        "flows": flows, "positions": positions,
        "opening": opening_pos,
        "days": calc_days,
        "months": months,
        "unavailable": _unavailable(flows, positions, data.extras),
        "purchases_basis": purchases_basis,
        "debt_service_basis": debt_service_basis,
    }


def _measure(ctx: dict, key: str, average: bool, basis: str = "default") -> tuple[Decimal, bool]:
    if key in ctx["flows"]:
        return ctx["flows"][key], False
    closing = ctx["positions"][key]
    effective_avg = False if basis == "closing" else (True if basis == "average" else average)
    if effective_avg and ctx["opening"] is not None:
        return (ctx["opening"][key] + closing) / 2, True
    return closing, False


def _ratio_value(d: RatioDefinition, ctx: dict, basis: str = "default") -> dict:
    missing = next((ctx["unavailable"][k] for k in (d.numerator_key, d.denominator_key) if k in ctx["unavailable"]), None)
    if missing:
        return {"numerator": None, "denominator": None, "averaged": False, "value": None, "reason": missing}
    numerator, avg_n = _measure(ctx, d.numerator_key, d.use_average, basis)
    denominator, avg_d = _measure(ctx, d.denominator_key, d.use_average, basis)
    averaged = avg_n or avg_d
    base = {"numerator": to_storage(numerator), "denominator": to_storage(denominator), "averaged": averaged}
    if denominator == ZERO:
        return {**base, "value": None, "reason": "The denominator is zero."}
    if d.positive_denominator and denominator < ZERO:
        return {**base, "value": None, "reason": "The denominator is negative, so this ratio has no meaning."}
    value = numerator / denominator * d.multiplier
    # A flow against a balance is a yearly rate: twelve over the months the range covers (1 for a twelve-month range).
    if d.annualise == "NUMERATOR":
        value *= Decimal(12) / Decimal(ctx["months"])
    elif d.annualise == "DENOMINATOR":
        value /= Decimal(12) / Decimal(ctx["months"])
    if d.times_days:
        value *= ctx["days"]
    # The unrounded value is kept for ratios composed of others (the cash conversion cycle), so they round once.
    return {**base, "value": quantize(value, RATIO_PLACES), "raw": value, "reason": None}


def _all_ratios(defs: list[RatioDefinition], compositions: list[Composition], ctx: dict, basis: str = "default") -> dict[str, dict]:
    results = {d.ratio_key: _ratio_value(d, ctx, basis) for d in defs if d.numerator_key and d.denominator_key}
    for d in defs:
        if d.ratio_key in results:
            continue
        parts = [c for c in compositions if c.ratio_key == d.ratio_key]
        values = [results.get(c.component_key, {}).get("raw", results.get(c.component_key, {}).get("value")) for c in parts]
        if not parts or any(v is None for v in values):
            results[d.ratio_key] = {
                "numerator": None, "denominator": None, "averaged": False, "value": None, "reason": "A component is not available.",
            }
        else:
            total = sum((c.sign * v for c, v in zip(parts, values)), ZERO)
            results[d.ratio_key] = {"numerator": None, "denominator": None, "averaged": False, "value": quantize(total, RATIO_PLACES), "reason": None}
    return results


def _review(d: RatioDefinition, value: Decimal | None) -> bool:
    if value is None:
        return False
    return (d.review_below is not None and value < d.review_below) or (d.review_above is not None and value > d.review_above)


def _dupont(models: list[DupontModel], ctx: dict) -> list[dict]:
    rendered = []
    for model in models:
        steps = []
        product: Decimal | None = Decimal(1)
        reason = None
        for step in model.steps:
            n, _ = _measure(ctx, step.numerator_key, False)
            d, _ = _measure(ctx, step.denominator_key, False)
            factor = None if d == ZERO else n / d
            if factor is not None and step.annualise:
                yearly = Decimal(12) / Decimal(ctx.get("months") or 12)
                factor = factor * yearly if step.annualise == "NUMERATOR" else factor / yearly
            if factor is None:
                product, reason = None, f"{step.label} is not available because its denominator is zero."
            elif product is not None:
                product *= factor
            steps.append({
                "step_no": step.step_no, "label": step.label, "formula": step.formula,
                "value": None if factor is None else format(quantize(factor, RATIO_PLACES), "f"),
            })
        rendered.append({
            "code": model.code, "label": model.label, "result_ratio_key": model.result_ratio_key, "steps": steps, "reason": reason,
            "result_percent": None if product is None else format(quantize(product * HUNDRED, RATIO_PLACES), "f"),
        })
    return rendered


class RatiosRequest(BaseModel):
    definitions: list[RatioDefinition]
    compositions: list[Composition] = []
    dupont: list[DupontModel] = []
    current: RangeData
    comparative: RangeData
    peers: list[Peer] = []
    measure_rules: list[MeasureRule] = []
    basis: str = "default"
    days_in_year: int | None = None
    share_price: Amount | None = None
    shares_outstanding: Amount | None = None


def _valuation_multiples(ctx: dict, share_price: Decimal | None, shares_outstanding: Decimal | None) -> dict:
    if share_price is None or share_price <= ZERO or shares_outstanding is None or shares_outstanding <= ZERO:
        return {
            "status": "NOT_AVAILABLE",
            "reason": "Set positive share price and shares outstanding assumptions to compute market valuation multiples.",
        }
    ni = ctx["flows"]["net_income"]
    ebitda = ctx["flows"]["ebitda"]
    rev = ctx["flows"]["revenue"]
    eq = ctx["positions"]["total_equity"]
    debt = ctx["positions"]["total_debt"]
    cash = ctx["positions"]["cash"]
    sti = ctx["positions"]["short_term_investments"]

    eps = ni / shares_outstanding
    bvps = eq / shares_outstanding
    mcap = share_price * shares_outstanding
    ev = mcap + debt - cash - sti
    pe = share_price / eps if eps > ZERO else None
    pb = share_price / bvps if bvps > ZERO else None
    ey = (eps / share_price) * HUNDRED if share_price > ZERO else None
    ev_ebitda = ev / ebitda if ebitda > ZERO else None
    ev_rev = ev / rev if rev > ZERO else None
    return {
        "status": "AVAILABLE",
        "reason": None,
        "share_price": to_storage(share_price),
        "shares_outstanding": to_storage(shares_outstanding),
        "eps": _opt(quantize(eps, RATIO_PLACES)),
        "bvps": _opt(quantize(bvps, RATIO_PLACES)),
        "pe_ratio": _opt(quantize(pe, RATIO_PLACES)) if pe is not None else None,
        "pb_ratio": _opt(quantize(pb, RATIO_PLACES)) if pb is not None else None,
        "earnings_yield_pct": _opt(quantize(ey, RATIO_PLACES)) if ey is not None else None,
        "market_cap": to_storage(mcap),
        "enterprise_value": to_storage(ev),
        "ev_to_ebitda": _opt(quantize(ev_ebitda, RATIO_PLACES)) if ev_ebitda is not None else None,
        "ev_to_revenue": _opt(quantize(ev_rev, RATIO_PLACES)) if ev_rev is not None else None,
    }


def _span(data: RangeData) -> str:
    return data.label or f"{data.start} to {data.end}"


def _fmt(value: Decimal, places: int = 2) -> str:
    return f"{quantize(value, places):,}"


def _insights(req: RatiosRequest, rows: list[dict], growth: dict) -> list[dict]:
    """Statements of fact about the figures, from thresholds held in the database. Each cites the figure, the periods,
    the formula and the threshold that made it notable, so a reader can check it. Nothing is estimated."""
    now, before = _span(req.current), _span(req.comparative)
    defs = {d.ratio_key: d for d in req.definitions}
    out: list[dict] = []

    def cite(**k) -> dict:
        return {"period": now, "comparative_period": before, "source": f"Posted journals, {before} and {now}", **k}

    # 1. Ratios outside their review limits.
    for r in rows:
        d = defs[r["ratio_key"]]
        if r["value"] is None or not r["review"]:
            continue
        value = Decimal(r["value"])
        below = d.review_below is not None and value < d.review_below
        limit = d.review_below if below else d.review_above
        out.append(cite(
            kind="REVIEW", severity="warning", subject=d.ratio_key, label=d.label, value=r["value"], comparative=r["comparative"],
            threshold=to_storage(limit), formula=d.formula,
            text=f"{d.label} is {_fmt(value)}{d.suffix} for {now}, {'below' if below else 'above'} the review limit of {_fmt(limit)}{d.suffix}.",
        ))
    # 2. Ratios that moved notably against the comparative range.
    for r in rows:
        d = defs[r["ratio_key"]]
        if d.notable_change_pct is None or r["value"] is None or r["comparative"] is None:
            continue
        value, prior = Decimal(r["value"]), Decimal(r["comparative"])
        change = pct_change(value, prior)
        if prior == ZERO or change is None or abs(change) < d.notable_change_pct:
            continue
        rising = value > prior
        improved = rising != d.lower_is_better
        out.append(cite(
            kind="RATIO_CHANGE", severity="positive" if improved else "warning", subject=d.ratio_key, label=d.label,
            value=r["value"], comparative=r["comparative"], change=r["change"], change_pct=format(change, "f"),
            threshold=to_storage(d.notable_change_pct), formula=d.formula,
            text=f"{d.label} {'rose' if rising else 'fell'} from {_fmt(prior)}{d.suffix} in {before} to {_fmt(value)}{d.suffix} in {now}"
                 f" ({'an improvement' if improved else 'a deterioration'}).",
        ))
    # 3. Measures that grew or shrank notably.
    for m in req.measure_rules:
        g = growth.get(m.measure_key)
        if not m.in_growth or m.notable_growth_pct is None or g is None or g["change_pct"] is None:
            continue
        pct = Decimal(g["change_pct"])
        if abs(pct) < m.notable_growth_pct:
            continue
        rising = pct > ZERO
        out.append(cite(
            kind="GROWTH", severity="warning" if rising == m.rise_is_bad else "positive", subject=m.measure_key, label=m.label,
            value=g["current"], comparative=g["comparative"], change=g["change"], change_pct=g["change_pct"],
            threshold=to_storage(m.notable_growth_pct), formula="(current − comparative) ÷ comparative × 100",
            text=f"{m.label} {'grew' if rising else 'fell'} {abs(pct)}%, from {_fmt(Decimal(g['comparative']), 0)} in {before}"
                 f" to {_fmt(Decimal(g['current']), 0)} in {now}.",
        ))
    # 4. What could not be measured, grouped by reason, so a gap is never silent.
    missing: dict[str, list[str]] = {}
    for r in rows:
        if r["value"] is None and r["reason"]:
            missing.setdefault(r["reason"], []).append(defs[r["ratio_key"]].label)
    for reason, labels in missing.items():
        out.append(cite(
            kind="NOT_AVAILABLE", severity="info", subject=None, label=", ".join(labels), formula=None,
            text=f"Not calculated for {now}: {', '.join(labels)}. {reason}",
        ))
    return out


@router.post("/v1/analysis/ratios")
def ratios(req: RatiosRequest) -> dict:
    basis = req.basis if req.basis in ("default", "closing", "average") else "default"
    cur_ctx = _context(req.current, req.days_in_year)
    cmp_ctx = _context(req.comparative, req.days_in_year)
    cur = _all_ratios(req.definitions, req.compositions, cur_ctx, basis)
    cmp_ = _all_ratios(req.definitions, req.compositions, cmp_ctx, basis)
    # Every ratio on both bases, so a reader can compare them. An average exists only where an opening balance does
    # and the ratio uses one; otherwise it is left empty rather than repeating the closing value.
    on_closing = _all_ratios(req.definitions, req.compositions, cur_ctx, "closing")
    on_average = _all_ratios(req.definitions, req.compositions, cur_ctx, "average")

    def average_of(key: str) -> str | None:
        a, c = on_average[key], on_closing[key]
        if a["value"] is None or not (a["averaged"] or a["value"] != c["value"]):
            return None
        return _opt(a["value"])

    rows = []
    for d in req.definitions:
        c, p = cur[d.ratio_key], cmp_[d.ratio_key]
        comparable = c["value"] is not None and p["value"] is not None
        source_basis = None
        if d.numerator_key == "debt_service" or d.denominator_key == "debt_service":
            source_basis = cur_ctx["debt_service_basis"]
        elif d.numerator_key == "purchases" or d.denominator_key == "purchases":
            source_basis = cur_ctx["purchases_basis"]
        rows.append({
            "ratio_key": d.ratio_key, "formula_id": d.formula_id, "category_code": d.category_code,
            "value_closing": _opt(on_closing[d.ratio_key]["value"]), "value_average": average_of(d.ratio_key), "label": d.label, "formula": d.formula, "unit_code": d.unit_code,
            "suffix": d.suffix, "lower_is_better": d.lower_is_better, "numerator": c["numerator"], "denominator": c["denominator"],
            "averaged": c["averaged"], "status": "AVAILABLE" if c["value"] is not None else "NOT_AVAILABLE", "reason": c["reason"],
            "source_basis": source_basis,
            "value": _opt(c["value"]), "comparative": _opt(p["value"]),
            "change": to_storage(c["value"] - p["value"]) if comparable else None,
            "review": _review(d, c["value"]),
            # The limits the review flag is judged against, from ratio_definitions, so a screen can say why without its own numbers.
            "review_below": None if d.review_below is None else to_storage(d.review_below),
            "review_above": None if d.review_above is None else to_storage(d.review_above),
            "peers": [
                {
                    "id": x.id, "peer_name": x.peer_name, "period_label": x.period_label, "value": to_storage(x.value),
                    "source_note": x.source_note, "difference": None if c["value"] is None else to_storage(c["value"] - x.value),
                }
                for x in req.peers if x.ratio_key == d.ratio_key
            ],
        })
    measures = {k: None if k in cur_ctx["unavailable"] else to_storage(v) for k, v in {**cur_ctx["flows"], **cur_ctx["positions"]}.items()}
    comparative_measures = {k: None if k in cmp_ctx["unavailable"] else to_storage(v) for k, v in {**cmp_ctx["flows"], **cmp_ctx["positions"]}.items()}
    # Growth of every measure from the comparative range to the current one. A change from zero or a negative base
    # has no meaningful percentage, so only the amount is given.
    growth = {}
    for k in measures:
        if measures[k] is None or comparative_measures[k] is None:
            continue
        now, before = Decimal(measures[k]), Decimal(comparative_measures[k])
        growth[k] = {
            "current": measures[k], "comparative": comparative_measures[k], "change": to_storage(now - before),
            "change_pct": None if before <= ZERO else format(quantize((now - before) / before * HUNDRED, 2), "f"),
        }
    # Opening to closing working capital. The named lines are the changes in each balance (payables reduce working
    # capital as they rise); "other current items" is the remainder, so the bridge always reconciles. None when a
    # figure it needs is unavailable in either range.
    bridge_keys = ("working_capital", "receivables", "inventory", "cash", "payables")
    working_capital_bridge = None
    if all(k in growth for k in bridge_keys):
        d = {k: Decimal(growth[k]["change"]) for k in bridge_keys}
        named = d["receivables"] + d["inventory"] + d["cash"] - d["payables"]
        working_capital_bridge = [
            {"step": "Opening working capital", "amount": comparative_measures["working_capital"], "kind": "total"},
            {"step": "Change in receivables", "amount": to_storage(d["receivables"]), "kind": "change"},
            {"step": "Change in inventory", "amount": to_storage(d["inventory"]), "kind": "change"},
            {"step": "Change in cash and equivalents", "amount": to_storage(d["cash"]), "kind": "change"},
            {"step": "Change in payables", "amount": to_storage(-d["payables"]), "kind": "change"},
            {"step": "Other current items", "amount": to_storage(d["working_capital"] - named), "kind": "change"},
            {"step": "Closing working capital", "amount": measures["working_capital"], "kind": "final"},
        ]
    return {
        "working_capital_bridge": working_capital_bridge,
        "basis_applied": basis,
        "debt_service_basis": cur_ctx["debt_service_basis"],
        "purchases_basis": cur_ctx["purchases_basis"],
        "growth": growth,
        "insights": _insights(req, rows, growth),
        "unavailable": cur_ctx["unavailable"],
        "comparative_unavailable": cmp_ctx["unavailable"],
        "ratios": rows,
        "measures": measures,
        "comparative_measures": comparative_measures,
        "days": cur_ctx["days"],
        "comparative_days": cmp_ctx["days"],
        "dupont": _dupont(req.dupont, cur_ctx),
        "dupont_comparative": _dupont(req.dupont, cmp_ctx),
        "valuation_multiples": _valuation_multiples(cur_ctx, req.share_price, req.shares_outstanding),
        "comparative_valuation_multiples": _valuation_multiples(cmp_ctx, req.share_price, req.shares_outstanding),
    }


def _analysed(current: Decimal, comparative: Decimal, base: Decimal, base_cmp: Decimal) -> dict:
    return {
        "change": to_storage(current - comparative),
        "change_pct": None if (p := pct_change(current, comparative)) is None else format(p, "f"),
        "common_size": None if base == ZERO else format(quantize(current / base * HUNDRED, 2), "f"),
        "common_size_comparative": None if base_cmp == ZERO else format(quantize(comparative / base_cmp * HUNDRED, 2), "f"),
    }


def _analyse_rows(rows: list[dict], base: Decimal, base_cmp: Decimal) -> list[dict]:
    out = []
    for row in rows:
        if row["kind"] == "section":
            lines = []
            cur_total = cmp_total = ZERO
            for line in row["lines"]:
                cur, cmp_ = Decimal(line["current"]), Decimal(line["comparative"])
                cur_total += cur
                cmp_total += cmp_
                lines.append({**line, **_analysed(cur, cmp_, base, base_cmp)})
            out.append({
                **row, "lines": lines, "current": to_storage(cur_total), "comparative": to_storage(cmp_total),
                **_analysed(cur_total, cmp_total, base, base_cmp),
            })
        else:
            out.append({**row, **_analysed(Decimal(row["current"]), Decimal(row["comparative"]), base, base_cmp)})
    return out


class StatementsRequest(BaseModel):
    income_layout: list[LayoutLine]
    balance_layout: list[LayoutLine]
    income_current: list[AccountAmount]
    income_comparative: list[AccountAmount] = []
    balance_current: list[AccountAmount]
    balance_comparative: list[AccountAmount] = []


@router.post("/v1/analysis/statements")
def statements(req: StatementsRequest) -> dict:
    """Horizontal analysis is the change columns; vertical (common-size) expresses each line against one base."""
    income = income_statement(IncomeStatementRequest(layout=req.income_layout, current=req.income_current, comparative=req.income_comparative))
    balance = balance_sheet(BalanceSheetRequest(layout=req.balance_layout, current=req.balance_current, comparative=req.balance_comparative))
    revenue = profit_measures(by_section(req.income_current))["revenue"]
    revenue_cmp = profit_measures(by_section(req.income_comparative))["revenue"]
    assets = position_measures(req.balance_current)["total_assets"]
    assets_cmp = position_measures(req.balance_comparative)["total_assets"]
    return {
        "income": _analyse_rows(income["rows"], revenue, revenue_cmp),
        "balance": _analyse_rows(balance["rows"], assets, assets_cmp),
        "balanced": balance["balanced"],
    }


class ReconcileItem(BaseModel):
    direction: int
    outstanding: Amount


class OpenItemsRequest(BaseModel):
    rows: list[ReconcileItem]


@router.post("/v1/treasury/open-items")
def open_items(req: OpenItemsRequest) -> dict:
    return {"total": to_storage(sum((r.direction * r.outstanding for r in req.rows), ZERO))}


def add_months(start: date, months: int, anchor_day: int | None = None) -> date:
    index = start.year * 12 + start.month - 1 + months
    year, month = index // 12, index % 12 + 1
    day = min(anchor_day or start.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def year_fraction(start: date, end: date, convention: str) -> Decimal:
    """From start up to but excluding end."""
    if convention == "ACT_365":
        return Decimal((end - start).days) / 365
    if convention == "ACT_360":
        return Decimal((end - start).days) / 360
    if convention == "THIRTY_360":
        d1 = min(start.day, 30)
        # The end date is exclusive, so a first-of-month end counts as a whole month.
        d2 = 30 if end.day == 31 and d1 == 30 else end.day
        return Decimal((end.year - start.year) * 360 + (end.month - start.month) * 30 + d2 - d1) / 360
    raise ValueError(f"unknown day count {convention}")


class AmortisationRequest(BaseModel):
    principal: Amount
    annual_rate_percent: Amount
    start_date: str
    periods: int
    months_per_period: int
    method: str
    day_count: str
    functional_minor_units: int


def _level_payment(principal: Decimal, rate: Decimal, periods: int, places: int) -> Decimal:
    if rate == ZERO:
        return quantize(principal / periods, places)
    return quantize(principal * rate / (1 - (1 + rate) ** -periods), places)


@router.post("/v1/treasury/amortisation")
def amortisation(req: AmortisationRequest) -> dict:
    if req.periods < 1 or req.principal <= ZERO:
        return {"valid": False, "errors": [{"message": "A schedule needs a positive principal and at least one period."}], "lines": []}
    if req.method not in ("ANNUITY", "EQUAL_PRINCIPAL", "BULLET"):
        return {"valid": False, "errors": [{"message": f"Unknown repayment method {req.method}."}], "lines": []}
    places = req.functional_minor_units
    start = date.fromisoformat(req.start_date)
    rate = req.annual_rate_percent / HUNDRED
    periodic = rate * req.months_per_period / 12
    level = _level_payment(req.principal, periodic, req.periods, places)
    equal = quantize(req.principal / req.periods, places)
    balance = req.principal
    previous = start
    lines = []
    total_interest = total_principal = ZERO
    for n in range(1, req.periods + 1):
        due = add_months(start, n * req.months_per_period, start.day)
        interest = quantize(balance * rate * year_fraction(previous, due, req.day_count), places)
        if n == req.periods:
            principal = balance  # the last line clears all rounding, so the schedule ends at exactly zero
        elif req.method == "ANNUITY":
            principal = max(min(level - interest, balance), ZERO)
        elif req.method == "EQUAL_PRINCIPAL":
            principal = min(equal, balance)
        else:
            principal = ZERO
        closing = balance - principal
        lines.append({
            "line_no": n, "due_date": due.isoformat(), "opening_balance": to_storage(balance), "principal": to_storage(principal),
            "interest": to_storage(interest), "payment": to_storage(principal + interest), "closing_balance": to_storage(closing),
        })
        total_interest += interest
        total_principal += principal
        balance, previous = closing, due
    return {
        "valid": True, "errors": [], "lines": lines, "maturity_date": lines[-1]["due_date"], "level_payment": to_storage(level),
        "total_principal": to_storage(total_principal), "total_interest": to_storage(total_interest), "closing_balance": to_storage(balance),
    }


class BalanceMove(BaseModel):
    date: str
    amount: Amount  # positive for a drawdown, negative for a repayment


class AccrualRequest(BaseModel):
    opening_balance: Amount
    movements: list[BalanceMove]
    date_from: str
    date_to: str
    annual_rate_percent: Amount
    day_count: str
    functional_minor_units: int


@router.post("/v1/treasury/accrual")
def accrual(req: AccrualRequest) -> dict:
    """Interest on the balance each day. A movement counts from its own date; both range ends are included."""
    start = date.fromisoformat(req.date_from)
    stop = date.fromisoformat(req.date_to) + timedelta(days=1)
    rate = req.annual_rate_percent / HUNDRED
    moves = sorted((date.fromisoformat(m.date), m.amount) for m in req.movements)
    balance = req.opening_balance + sum((a for d, a in moves if d < start), ZERO)
    cursor = start
    interest = ZERO
    segments = []
    for when, change in [m for m in moves if start <= m[0] < stop] + [(stop, ZERO)]:
        if when > cursor:
            part = balance * rate * year_fraction(cursor, when, req.day_count)
            interest += part
            segments.append({"from": cursor.isoformat(), "to": (when - timedelta(days=1)).isoformat(), "balance": to_storage(balance), "interest": to_storage(part)})
            cursor = when
        balance += change
    return {"interest": to_storage(quantize(interest, req.functional_minor_units)), "segments": segments, "closing_balance": to_storage(balance)}


class MovementRequest(BaseModel):
    kind: str
    limit_amount: Amount
    outstanding: Amount
    drawn: Amount = ZERO
    revolving: bool = False
    accrued_interest: Amount = ZERO
    principal: Amount = ZERO
    interest: Amount = ZERO


@router.post("/v1/treasury/movement")
def movement(req: MovementRequest) -> dict:
    """Checks a facility movement against its limits and returns the journal shape."""
    errors = []
    if req.kind == "DRAWDOWN":
        used = req.outstanding if req.revolving else req.drawn
        if used + req.principal > req.limit_amount:
            errors.append({"message": "This drawdown would exceed the facility limit."})
        entries = [
            {"role": "BANK", "debit": to_storage(req.principal), "credit": "0.0000"},
            {"role": "LIABILITY", "debit": "0.0000", "credit": to_storage(req.principal)},
        ]
    elif req.kind == "REPAYMENT":
        if req.principal > req.outstanding:
            errors.append({"message": "The principal repaid is more than the balance outstanding."})
        if req.interest > req.accrued_interest:
            errors.append({"message": "The interest paid is more than the interest accrued. Accrue interest first."})
        entries = [
            {"role": "LIABILITY", "debit": to_storage(req.principal), "credit": "0.0000"},
            {"role": "ACCRUED", "debit": to_storage(req.interest), "credit": "0.0000"},
            {"role": "BANK", "debit": "0.0000", "credit": to_storage(req.principal + req.interest)},
        ]
    else:
        entries = [
            {"role": "EXPENSE", "debit": to_storage(req.interest), "credit": "0.0000"},
            {"role": "ACCRUED", "debit": "0.0000", "credit": to_storage(req.interest)},
        ]
    return {
        "valid": not errors, "errors": errors,
        "entries": [e for e in entries if Decimal(e["debit"]) != ZERO or Decimal(e["credit"]) != ZERO],
    }


class ScheduleLine(BaseModel):
    due_date: str
    principal: Amount
    interest: Amount


class FacilityRow(BaseModel):
    id: str
    limit_amount: Amount
    is_committed: bool = True
    revolving: bool = False
    maturity_date: str
    drawn: Amount = ZERO
    repaid: Amount = ZERO
    accrued: Amount = ZERO
    interest_paid: Amount = ZERO
    lines: list[ScheduleLine] = []


class Bucket(BaseModel):
    sort_order: int
    label: str
    from_days: int
    to_days: int | None = None


class FacilitiesRequest(BaseModel):
    as_of: str
    facilities: list[FacilityRow]
    buckets: list[Bucket]


def _unpaid(row: FacilityRow, outstanding: Decimal, as_of: date) -> list[dict]:
    """Repayments clear the earliest lines first; whatever a schedule does not cover falls due at maturity."""
    paid = row.repaid
    remaining = outstanding
    unpaid = []
    for line in row.lines:
        cleared = min(paid, line.principal)
        paid -= cleared
        principal = min(line.principal - cleared, remaining)
        remaining -= principal
        future = date.fromisoformat(line.due_date) > as_of
        interest = line.interest if future and outstanding > ZERO else ZERO
        if principal > ZERO or interest > ZERO:
            unpaid.append({"due_date": line.due_date, "principal": principal, "interest": interest})
    if remaining > ZERO:
        unpaid.append({"due_date": row.maturity_date, "principal": remaining, "interest": ZERO})
    return unpaid


@router.post("/v1/treasury/facilities")
def facilities(req: FacilitiesRequest) -> dict:
    as_of = date.fromisoformat(req.as_of)
    rows = []
    amounts = {b.sort_order: ZERO for b in req.buckets}
    outstanding_total = accrued_total = undrawn_total = limit_total = ZERO
    for row in req.facilities:
        outstanding = row.drawn - row.repaid
        accrued = row.accrued - row.interest_paid
        used = outstanding if row.revolving else row.drawn
        undrawn = max(row.limit_amount - used, ZERO)
        committed = undrawn if row.is_committed and date.fromisoformat(row.maturity_date) > as_of else ZERO
        unpaid = _unpaid(row, outstanding, as_of)
        next_line = next((u for u in unpaid if date.fromisoformat(u["due_date"]) >= as_of), None)
        for item in unpaid:
            days = (date.fromisoformat(item["due_date"]) - as_of).days
            for bucket in req.buckets:
                if bucket.from_days <= days and (bucket.to_days is None or days <= bucket.to_days):
                    amounts[bucket.sort_order] += item["principal"]
                    break
        rows.append({
            "id": row.id, "outstanding": to_storage(outstanding), "accrued_interest": to_storage(accrued), "undrawn": to_storage(undrawn),
            "committed_undrawn": to_storage(committed),
            "unpaid": [{"due_date": u["due_date"], "principal": to_storage(u["principal"]), "interest": to_storage(u["interest"])} for u in unpaid],
            "next_due": None if next_line is None else {
                "due_date": next_line["due_date"], "principal": to_storage(next_line["principal"]), "interest": to_storage(next_line["interest"]),
            },
        })
        outstanding_total += outstanding
        accrued_total += accrued
        undrawn_total += committed
        limit_total += row.limit_amount
    return {
        "rows": rows, "outstanding": to_storage(outstanding_total), "accrued_interest": to_storage(accrued_total),
        "committed_undrawn": to_storage(undrawn_total), "limit": to_storage(limit_total),
        "ladder": [{"label": b.label, "amount": to_storage(amounts[b.sort_order])} for b in sorted(req.buckets, key=lambda b: b.sort_order)],
    }


class CashItem(BaseModel):
    source: str
    flow: str
    date: str
    amount: Amount
    months_step: int | None = None
    repeat_until: str | None = None


class Scenario(BaseModel):
    ar_delay_days: int = 0
    ar_haircut_pct: Amount = ZERO
    ap_accelerate_days: int = 0
    inflow_haircut_pct: Amount = ZERO
    outflow_uplift_pct: Amount = ZERO
    facility_drawable_pct: Amount = HUNDRED


class ForecastRequest(BaseModel):
    as_of: str
    weeks: int
    opening_cash: Amount
    committed_undrawn: Amount = ZERO
    minimum_cash: Amount | None = None
    items: list[CashItem]
    scenario: Scenario | None = None


def _expand(items: list[CashItem], as_of: date, horizon: date) -> list[CashItem]:
    expanded = []
    for item in items:
        if not item.months_step:
            expanded.append(item)
            continue
        first = date.fromisoformat(item.date)
        last = min(date.fromisoformat(item.repeat_until), horizon) if item.repeat_until else horizon
        n = 0
        while (when := add_months(first, n * item.months_step, first.day)) <= last:
            # Earlier occurrences of a recurring item are history, not overdue cash.
            if when >= as_of:
                expanded.append(item.model_copy(update={"date": when.isoformat(), "months_step": None}))
            n += 1
    return expanded


def _stressed(item: CashItem, s: Scenario, as_of: date) -> tuple[date, Decimal]:
    when, amount = date.fromisoformat(item.date), item.amount
    if item.source == "AR_OPEN":
        # Overdue money cannot arrive in the past, so a delay runs from the forecast date.
        return max(when, as_of) + timedelta(days=s.ar_delay_days), amount * (HUNDRED - s.ar_haircut_pct) / HUNDRED
    if item.source == "AP_OPEN":
        return when - timedelta(days=s.ap_accelerate_days), amount * (HUNDRED + s.outflow_uplift_pct) / HUNDRED
    if item.flow == "IN":
        return when, amount * (HUNDRED - s.inflow_haircut_pct) / HUNDRED
    return when, amount * (HUNDRED + s.outflow_uplift_pct) / HUNDRED


def _forecast(req: ForecastRequest) -> dict:
    as_of = date.fromisoformat(req.as_of)
    horizon = as_of + timedelta(days=7 * req.weeks - 1)
    weeks = [{"in": {}, "out": {}} for _ in range(req.weeks)]
    # The same items bucketed by calendar month in the same pass, so the monthly and weekly views cannot disagree.
    months: dict[str, dict[str, dict[str, Decimal]]] = {}
    overdue = {"IN": ZERO, "OUT": ZERO}
    beyond = {"IN": ZERO, "OUT": ZERO}
    for item in _expand(req.items, as_of, horizon):
        when, amount = _stressed(item, req.scenario, as_of) if req.scenario else (date.fromisoformat(item.date), item.amount)
        if when > horizon:
            beyond[item.flow] += amount
            continue
        if when < as_of:
            overdue[item.flow] += amount
        index = max((when - as_of).days, 0) // 7
        side = weeks[index]["in" if item.flow == "IN" else "out"]
        side[item.source] = side.get(item.source, ZERO) + amount
        month = months.setdefault(max(when, as_of).strftime("%Y-%m"), {"in": {}, "out": {}})["in" if item.flow == "IN" else "out"]
        month[item.source] = month.get(item.source, ZERO) + amount
    undrawn = req.committed_undrawn
    if req.scenario:
        undrawn = undrawn * req.scenario.facility_drawable_pct / HUNDRED
    rows = []
    balance = req.opening_cash
    lowest = balance
    first_deficit = None
    for n, week in enumerate(weeks):
        start = as_of + timedelta(days=7 * n)
        inflow, outflow = sum(week["in"].values(), ZERO), sum(week["out"].values(), ZERO)
        opening = balance
        balance = opening + inflow - outflow
        lowest = min(lowest, balance)
        surplus = None if req.minimum_cash is None else balance - req.minimum_cash
        status = None if surplus is None else ("DEFICIT" if surplus < ZERO else "SURPLUS")
        if status == "DEFICIT" and first_deficit is None:
            first_deficit = start.isoformat()
        rows.append({
            "week": n + 1, "start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat(), "opening": to_storage(opening),
            "inflows": {k: to_storage(v) for k, v in week["in"].items()}, "outflows": {k: to_storage(v) for k, v in week["out"].items()},
            "total_in": to_storage(inflow), "total_out": to_storage(outflow), "net": to_storage(inflow - outflow), "closing": to_storage(balance),
            "liquidity": to_storage(balance + undrawn), "surplus": _opt(surplus), "status": status,
        })
    month_rows = []
    month_balance = req.opening_cash
    cursor = date(as_of.year, as_of.month, 1)
    while cursor <= horizon:
        key = cursor.strftime("%Y-%m")
        last = date(cursor.year, cursor.month, calendar.monthrange(cursor.year, cursor.month)[1])
        bucket = months.get(key, {"in": {}, "out": {}})
        inflow, outflow = sum(bucket["in"].values(), ZERO), sum(bucket["out"].values(), ZERO)
        opening = month_balance
        month_balance = opening + inflow - outflow
        start, end = max(cursor, as_of), min(last, horizon)
        month_rows.append({
            "month": key, "start": start.isoformat(), "end": end.isoformat(), "partial": start != cursor or end != last,
            "opening": to_storage(opening), "inflows": {k: to_storage(v) for k, v in bucket["in"].items()},
            "outflows": {k: to_storage(v) for k, v in bucket["out"].items()}, "total_in": to_storage(inflow), "total_out": to_storage(outflow),
            "net": to_storage(inflow - outflow), "closing": to_storage(month_balance),
        })
        cursor = last + timedelta(days=1)
    return {
        "months": month_rows,
        "weeks": rows, "opening_cash": to_storage(req.opening_cash), "closing_cash": to_storage(balance), "lowest_cash": to_storage(lowest),
        "net_change": to_storage(balance - req.opening_cash),
        "committed_undrawn": to_storage(undrawn), "minimum_cash": _opt(req.minimum_cash), "first_deficit": first_deficit,
        "overdue_in": to_storage(overdue["IN"]), "overdue_out": to_storage(overdue["OUT"]),
        "beyond_in": to_storage(beyond["IN"]), "beyond_out": to_storage(beyond["OUT"]),
    }


@router.post("/v1/treasury/forecast")
def forecast(req: ForecastRequest) -> dict:
    return _forecast(req)


class ActualWeek(BaseModel):
    week: int
    closing: Amount
    inflows: dict[str, Amount] = {}
    outflows: dict[str, Amount] = {}


class ForecastWeek(BaseModel):
    week: int
    start: str
    end: str
    closing: Amount
    total_in: Amount
    total_out: Amount
    inflows: dict[str, Amount] = {}
    outflows: dict[str, Amount] = {}


class ActualsRequest(BaseModel):
    forecast: list[ForecastWeek]
    actuals: list[ActualWeek]
    labels: dict[str, str] = {}


def _categories(row_in: dict[str, Decimal], row_out: dict[str, Decimal]) -> dict[str, Decimal]:
    """Signed cash by category: inflows positive, outflows negative."""
    out: dict[str, Decimal] = {}
    for k, v in row_in.items():
        out[k] = out.get(k, ZERO) + v
    for k, v in row_out.items():
        out[k] = out.get(k, ZERO) - v
    return out


@router.post("/v1/treasury/forecast/actuals")
def forecast_actuals(req: ActualsRequest) -> dict:
    """Actual against forecast for the weeks that have ended. Variance is actual less forecast (positive: more cash than
    forecast). Each week's variance is explained by category, largest first. Accuracy is 100 less the weighted absolute
    percentage error of weekly net cash flow (sum of |actual - forecast| over sum of |actual|); with no actual movement
    there is nothing to weigh it by and it is not given."""
    actual = {a.week: a for a in req.actuals}
    rows = []
    abs_error = ZERO
    abs_actual = ZERO
    bias = ZERO
    for f in req.forecast:
        a = actual.get(f.week)
        if a is None:
            continue
        a_in, a_out = sum(a.inflows.values(), ZERO), sum(a.outflows.values(), ZERO)
        f_net, a_net = f.total_in - f.total_out, a_in - a_out
        variance = a_net - f_net
        abs_error += abs(variance)
        abs_actual += abs(a_net)
        bias += variance
        fc, ac = _categories(f.inflows, f.outflows), _categories(a.inflows, a.outflows)
        drivers = []
        for key in sorted(set(fc) | set(ac)):
            diff = ac.get(key, ZERO) - fc.get(key, ZERO)
            if diff != ZERO:
                drivers.append({"category": key, "label": req.labels.get(key, key), "forecast": to_storage(fc.get(key, ZERO)),
                                "actual": to_storage(ac.get(key, ZERO)), "variance": to_storage(diff)})
        drivers.sort(key=lambda d: abs(Decimal(d["variance"])), reverse=True)
        explanation = "; ".join(
            f"{d['label']} {'above' if Decimal(d['variance']) > ZERO else 'below'} forecast by {to_storage(abs(Decimal(d['variance'])))}"
            + (" (not forecast)" if Decimal(d["forecast"]) == ZERO else "")
            for d in drivers[:3]
        ) or "In line with forecast."
        rows.append({
            "week": f.week, "start": f.start, "end": f.end,
            "forecast_in": to_storage(f.total_in), "forecast_out": to_storage(f.total_out), "forecast_net": to_storage(f_net),
            "actual_in": to_storage(a_in), "actual_out": to_storage(a_out), "actual_net": to_storage(a_net),
            "variance": to_storage(variance), "variance_pct": _opt(pct_change(a_net, f_net)),
            "forecast_closing": to_storage(f.closing), "actual_closing": to_storage(a.closing), "closing_variance": to_storage(a.closing - f.closing),
            "drivers": drivers, "explanation": explanation,
        })
    wape = (abs_error / abs_actual * HUNDRED) if abs_actual > ZERO else None
    return {
        "weeks": rows, "weeks_compared": len(rows),
        "mean_absolute_error": to_storage(abs_error / len(rows)) if rows else None,
        "wape_pct": format(quantize(wape, 2), "f") if wape is not None else None,
        "accuracy_pct": format(quantize(max(HUNDRED - wape, ZERO), 2), "f") if wape is not None else None,
        "bias": to_storage(bias),
    }


class ForecastCompareRequest(BaseModel):
    base: list[ForecastWeek]
    other: list[ForecastWeek]


@router.post("/v1/treasury/forecast/compare")
def forecast_compare(req: ForecastCompareRequest) -> dict:
    """Two forecast versions week by week (other less base), matched on the week's start date, with what moved by category."""
    other = {w.start: w for w in req.other}
    rows = []
    for b in req.base:
        o = other.get(b.start)
        if o is None:
            continue
        bc, oc = _categories(b.inflows, b.outflows), _categories(o.inflows, o.outflows)
        moved = {k: to_storage(oc.get(k, ZERO) - bc.get(k, ZERO)) for k in sorted(set(bc) | set(oc)) if oc.get(k, ZERO) != bc.get(k, ZERO)}
        rows.append({
            "start": b.start, "end": b.end, "base_net": to_storage(b.total_in - b.total_out), "other_net": to_storage(o.total_in - o.total_out),
            "net_change": to_storage((o.total_in - o.total_out) - (b.total_in - b.total_out)),
            "base_closing": to_storage(b.closing), "other_closing": to_storage(o.closing), "closing_change": to_storage(o.closing - b.closing),
            "by_category": moved,
        })
    return {"weeks": rows, "overlapping_weeks": len(rows)}


class StressCase(BaseModel):
    code: str
    name: str
    description: str
    scenario: Scenario


class StressRequest(BaseModel):
    base: ForecastRequest
    cases: list[StressCase]


@router.post("/v1/treasury/stress")
def stress(req: StressRequest) -> dict:
    base = _forecast(req.base)
    cases = []
    for case in req.cases:
        result = _forecast(req.base.model_copy(update={"scenario": case.scenario}))
        cases.append({
            "code": case.code, "name": case.name, "description": case.description, **case.scenario.model_dump(mode="json"),
            "closing_cash": result["closing_cash"], "lowest_cash": result["lowest_cash"], "first_deficit": result["first_deficit"],
            "committed_undrawn": result["committed_undrawn"], "closing_change": to_storage(Decimal(result["closing_cash"]) - Decimal(base["closing_cash"])),
            "weeks": [{"week": w["week"], "start": w["start"], "closing": w["closing"], "liquidity": w["liquidity"], "status": w["status"]} for w in result["weeks"]],
        })
    return {"base": base, "cases": cases}


class RunwayMonth(BaseModel):
    label: str
    cash_change: Amount


class RunwayRequest(BaseModel):
    cash: Amount
    months: list[RunwayMonth]


@router.post("/v1/treasury/runway")
def runway(req: RunwayRequest) -> dict:
    if not req.months:
        return {"status": "NO_HISTORY", "average_change": None, "runway_months": None, "months": []}
    average = sum((m.cash_change for m in req.months), ZERO) / len(req.months)
    burning = average < ZERO
    return {
        "status": "BURNING" if burning else "GENERATING", "average_change": to_storage(average),
        "runway_months": format(quantize(req.cash / -average, 1), "f") if burning else None,
        "months": [{"label": m.label, "cash_change": to_storage(m.cash_change)} for m in req.months],
    }


class BankRow(BaseModel):
    id: str
    book_txn: Amount
    book_base: Amount
    statement_balance: Amount | None = None
    currency: str


class PositionRequest(BaseModel):
    ledger_cash: Amount
    banks: list[BankRow]
    # The treasury policy's minimum cash, when one is set, and the debits and credits to cash accounts to date.
    minimum_cash: Amount | None = None
    inflows: Amount = ZERO
    outflows: Amount = ZERO


class MeasuresRequest(BaseModel):
    ranges: list[RangeData]
    days_in_year: int | None = None


@router.post("/v1/analysis/measures")
def measures(req: MeasuresRequest) -> dict:
    """The engine's flows and positions for each range, as the ratio report computes them; a measure the range cannot
    state is None. principal is repayments recorded in the range, else the scheduled repayment, else None."""
    out = []
    for r in req.ranges:
        ctx = _context(r, req.days_in_year)
        values = {k: None if k in ctx["unavailable"] else to_storage(v) for k, v in {**ctx["flows"], **ctx["positions"]}.items() if isinstance(v, Decimal)}
        principal = r.extras.get("principal_repaid", r.extras.get("scheduled_principal_repayment"))
        out.append({**values, "principal": None if principal is None else to_storage(Decimal(principal))})
    return {"measures": out}


@router.post("/v1/treasury/position")
def position(req: PositionRequest) -> dict:
    mapped = sum((b.book_base for b in req.banks), ZERO)
    currencies: dict[str, dict] = {}
    for bank in req.banks:
        row = currencies.setdefault(bank.currency, {"currency": bank.currency, "balance": ZERO, "base": ZERO})
        row["balance"] += bank.book_txn
        row["base"] += bank.book_base
    return {
        "rows": [
            {
                "id": b.id, "book_txn": to_storage(b.book_txn), "book_base": to_storage(b.book_base), "statement_balance": _opt(b.statement_balance),
                "unreconciled": None if b.statement_balance is None else to_storage(b.statement_balance - b.book_txn),
            }
            for b in req.banks
        ],
        "by_currency": [{**c, "balance": to_storage(c["balance"]), "base": to_storage(c["base"]),
                         "share_pct": format(quantize(c["base"] / req.ledger_cash * HUNDRED, 1), "f") if req.ledger_cash > ZERO else None}
                        for c in sorted(currencies.values(), key=lambda c: c["currency"])],
        "total": to_storage(req.ledger_cash), "mapped": to_storage(mapped), "other_cash": to_storage(req.ledger_cash - mapped),
        "minimum_cash": _opt(req.minimum_cash),
        "above_minimum": None if req.minimum_cash is None else to_storage(req.ledger_cash - req.minimum_cash),
        "movements": {"total_inflows": to_storage(req.inflows), "total_outflows": to_storage(req.outflows), "net_movement": to_storage(req.inflows - req.outflows)},
    }


class CovenantRow(BaseModel):
    id: str
    value: Amount | None = None
    operator_code: str
    threshold: Amount
    warning_margin_pct: Amount = ZERO


class CovenantRequest(BaseModel):
    rows: list[CovenantRow]


@router.post("/v1/treasury/covenants")
def covenants(req: CovenantRequest) -> dict:
    out = []
    for row in req.rows:
        if row.value is None:
            out.append({"id": row.id, "status_code": "NOT_AVAILABLE", "headroom": None})  # an untestable covenant is never a pass
            continue
        headroom = row.value - row.threshold if row.operator_code == "GTE" else row.threshold - row.value
        margin = abs(row.threshold) * row.warning_margin_pct / HUNDRED
        status = "BREACH" if headroom < ZERO else ("WARNING" if headroom < margin else "PASS")
        out.append({"id": row.id, "status_code": status, "headroom": to_storage(headroom)})
    return {"rows": out, "breaches": sum(1 for r in out if r["status_code"] == "BREACH")}


class FxBalance(BaseModel):
    currency: str
    kind: str  # RECEIVABLE, PAYABLE or CASH
    amount: Amount
    base: Amount


class FxRate(BaseModel):
    currency: str
    rate: Amount
    inverted: bool = False
    rate_date: str
    source: str | None = None


class FxRequest(BaseModel):
    balances: list[FxBalance]
    rates: list[FxRate]
    shock_percent: Amount
    functional_minor_units: int


@router.post("/v1/treasury/fx-exposure")
def fx_exposure(req: FxRequest) -> dict:
    rates = {r.currency: r for r in req.rates}
    grouped: dict[str, dict[str, Decimal]] = {}
    for b in req.balances:
        row = grouped.setdefault(b.currency, {"RECEIVABLE": ZERO, "PAYABLE": ZERO, "CASH": ZERO, "carrying": ZERO})
        row[b.kind] += b.amount
        row["carrying"] += -b.base if b.kind == "PAYABLE" else b.base
    rows = []
    carrying_total = ZERO
    revalued_total: Decimal | None = ZERO
    shock_total: Decimal | None = ZERO
    for currency in sorted(grouped):
        g = grouped[currency]
        net = g["RECEIVABLE"] + g["CASH"] - g["PAYABLE"]
        rate = rates.get(currency)
        applied = None if rate is None else (1 / rate.rate if rate.inverted else rate.rate)
        revalued = None if applied is None else quantize(net * applied, req.functional_minor_units)
        shock = None if revalued is None else quantize(revalued * req.shock_percent / HUNDRED, req.functional_minor_units)
        carrying_total += g["carrying"]
        revalued_total = None if revalued is None or revalued_total is None else revalued_total + revalued
        shock_total = None if shock is None or shock_total is None else shock_total + abs(shock)
        rows.append({
            "currency": currency, "receivables": to_storage(g["RECEIVABLE"]), "payables": to_storage(g["PAYABLE"]), "cash": to_storage(g["CASH"]),
            "net": to_storage(net), "carrying_base": to_storage(g["carrying"]), "rate": None if applied is None else format(quantize(applied, 8), "f"),
            "rate_date": None if rate is None else rate.rate_date, "rate_source": None if rate is None else rate.source,
            "revalued_base": _opt(revalued), "unrealised": None if revalued is None else to_storage(revalued - g["carrying"]), "shock_effect": _opt(shock),
        })
    return {
        "rows": rows, "carrying_base": to_storage(carrying_total), "revalued_base": _opt(revalued_total), "gross_shock": _opt(shock_total),
        "shock_percent": format(req.shock_percent, "f"),
    }


class RateRow(BaseModel):
    id: str
    outstanding: Amount
    floating: bool


class RateShock(BaseModel):
    label: str
    basis_points: int


class RateRequest(BaseModel):
    rows: list[RateRow]
    shocks: list[RateShock]
    months: int
    functional_minor_units: int


@router.post("/v1/treasury/rate-sensitivity")
def rate_sensitivity(req: RateRequest) -> dict:
    floating = sum((r.outstanding for r in req.rows if r.floating), ZERO)
    fixed = sum((r.outstanding for r in req.rows if not r.floating), ZERO)
    return {
        "floating": to_storage(floating), "fixed": to_storage(fixed), "months": req.months,
        "shocks": [
            {
                "label": s.label, "basis_points": s.basis_points,
                "interest_change": to_storage(quantize(floating * s.basis_points / 10000 * req.months / 12, req.functional_minor_units)),
            }
            for s in req.shocks
        ],
    }


class HoldingRow(BaseModel):
    id: str
    cost: Amount
    market_value: Amount | None = None


class HoldingsRequest(BaseModel):
    rows: list[HoldingRow]


@router.post("/v1/treasury/holdings")
def holdings(req: HoldingsRequest) -> dict:
    valued = [r for r in req.rows if r.market_value is not None]
    valued_cost = sum((r.cost for r in valued), ZERO)
    market = sum((r.market_value for r in valued), ZERO)
    # Gains and the return are measured on valued holdings only: one without a valuation is unknown, not at cost.
    return {
        "rows": [{"id": r.id, "unrealised": None if r.market_value is None else to_storage(r.market_value - r.cost)} for r in req.rows],
        "cost": to_storage(sum((r.cost for r in req.rows), ZERO)),
        "market_value": to_storage(market),
        "valued_cost": to_storage(valued_cost),
        "unrealised": to_storage(market - valued_cost) if valued else None,
        "return_pct": format(quantize((market - valued_cost) / valued_cost * 100, 2), "f") if valued and valued_cost > ZERO else None,
        "unvalued": len(req.rows) - len(valued),
    }


class SurplusAnalysisRequest(BaseModel):
    cogs: Amount
    opex: Amount
    interest_expense: Amount = ZERO
    tax_expense: Amount = ZERO
    cash: Amount
    short_term_investments: Amount = ZERO
    total_debt: Amount = ZERO
    days_in_year: int = 365
    min_cash_days: Amount | None = None
    effective_interest_rate: Amount | None = None
    sti_market_yield: Amount | None = None
    tax_rate: Amount | None = None


@router.post("/v1/treasury/surplus-analysis")
def surplus_analysis(req: SurplusAnalysisRequest) -> dict:
    """Surplus cash deployment & minimum operating buffer analysis (F08)."""
    missing = []
    if req.min_cash_days is None:
        missing.append("min_cash_days")
    if req.sti_market_yield is None:
        missing.append("sti_market_yield")
    if req.effective_interest_rate is None and req.total_debt > ZERO:
        missing.append("effective_interest_rate")
    if req.tax_rate is None:
        missing.append("tax_rate")
    if missing or req.days_in_year <= 0:
        return {
            "status": "INCOMPLETE",
            "missing_assumptions": missing,
            "reason": f"Missing required treasury policy assumptions: {', '.join(missing)}" if missing else "days_in_year must be positive.",
        }

    eff_rate = req.effective_interest_rate if req.effective_interest_rate is not None else ZERO
    cash_outflows = req.cogs + req.opex + req.interest_expense + req.tax_expense
    daily_burn = cash_outflows / Decimal(req.days_in_year)
    min_operating_cash = daily_burn * req.min_cash_days
    total_liquidity = req.cash + req.short_term_investments
    surplus_liquidity = total_liquidity - min_operating_cash
    deployable = max(ZERO, min(surplus_liquidity, req.total_debt))
    tax_shield = ONE - req.tax_rate
    prepay_saving = deployable * eff_rate * tax_shield
    invest_benefit = deployable * req.sti_market_yield * tax_shield
    net_advantage = prepay_saving - invest_benefit
    recommendation = "PREPAY_DEBT" if net_advantage > ZERO else ("INVEST_IN_STI" if net_advantage < ZERO else "INDIFFERENT")
    return {
        "status": "COMPLETE",
        "reason": None,
        "cash_operating_outflows": to_storage(cash_outflows),
        "daily_operating_cash_burn": to_storage(daily_burn),
        "minimum_operating_cash": to_storage(min_operating_cash),
        "total_liquidity": to_storage(total_liquidity),
        "surplus_liquidity": to_storage(surplus_liquidity),
        "deployable_surplus_for_debt": to_storage(deployable),
        "effective_interest_rate": format(quantize(eff_rate, 6), "f"),
        "sti_market_yield": format(quantize(req.sti_market_yield, 6), "f"),
        "tax_rate": format(quantize(req.tax_rate, 6), "f"),
        "after_tax_debt_prepay_saving": to_storage(prepay_saving),
        "after_tax_sti_investment_return": to_storage(invest_benefit),
        "net_advantage_prepay_vs_invest": to_storage(net_advantage),
        "recommendation": recommendation,
    }


class ComparePair(BaseModel):
    key: str
    current: Decimal | None = None
    previous: Decimal | None = None


class CompareRequest(BaseModel):
    pairs: list[ComparePair]


@router.post("/v1/analysis/compare")
def compare(req: CompareRequest) -> dict:
    """Change between two periods for any figures (KPI cards, variance columns). The absolute change is always given
    when both values exist; the percentage only when the base allows it: none from a zero base, and none across a change
    of sign (a loss to a profit), where a percentage would mislead. The reason is given instead."""
    out = []
    for p in req.pairs:
        if p.current is None or p.previous is None:
            out.append({"key": p.key, "change": None, "change_pct": None, "note": "No value for one of the two periods."})
            continue
        change = p.current - p.previous
        note = None
        if p.previous == ZERO:
            pct, note = None, "The earlier value is zero, so there is no percentage change."
        elif (p.previous < ZERO) != (p.current < ZERO) and p.current != ZERO:
            pct, note = None, "The value changed sign, so a percentage change would mislead."
        else:
            pct = pct_change(p.current, p.previous)
        out.append({"key": p.key, "change": to_storage(change), "change_pct": None if pct is None else format(pct, "f"), "note": note})
    return {"changes": out}
