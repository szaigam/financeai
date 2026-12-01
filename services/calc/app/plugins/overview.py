"""The executive overview: a range (month, quarter or year to date) against the same range before it, the monthly trend with
quarterly and yearly totals, margins, the cash bridge, working capital, runway, health score, complete 24 executive KPIs,
detailed balance sheet breakdown and validation, profitability waterfall, and working capital cash conversion cycle.
Every figure comes from posted ledger aggregates; nothing is estimated.
"""
from datetime import date
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, fmt, pct_change, quantize, ratio, to_storage
from ..statements import (
    AccountAmount,
    CashFlowRequest,
    MonthData,
    ObservationRule,
    _cash_total,
    _month_metrics,
    accumulated_results,
    by_section,
    cash_flow,
    position_measures,
    profit_measures,
    signed,
)

router = APIRouter()
HUNDRED = Decimal(100)
MIN_MEASURED = Decimal("0.6")
FLOWS = (
    "revenue", "gross_profit", "ebitda", "ebit", "profit_before_tax", "net_income",
    "expenses", "opex", "cogs", "operating_cash_flow", "investing_cash_flow", "financing_cash_flow", "net_cash_flow",
)


class RangeData(BaseModel):
    label: str
    start: str
    end: str
    days_in_year: int | None = None
    # The months of trading the movements cover (twelve for each annual statement posted into one month).
    flow_months: int | None = None
    data_basis: str = "ACTUAL_MOVEMENT"
    movements: list[AccountAmount]
    closing: list[AccountAmount]
    opening: list[AccountAmount] = []
    # The range holds the first uploaded balance sheet and nothing before it: its figures are balances, not
    # movements, so no cash flow can be derived for it.
    opening_unknown: bool = False


class HealthRule(BaseModel):
    key: str
    label: str
    metric: str
    good: Amount
    weak: Amount
    higher_is_better: bool
    weight: Amount


class HealthBand(BaseModel):
    label: str
    min_score: Amount
    tone: str


class OverviewRequest(BaseModel):
    current: RangeData
    previous: RangeData
    months: list[MonthData]
    quarter_starts: list[str] = []  # first month of each fiscal quarter, so quarters follow the fiscal year
    year_starts: list[str] = []
    health_rules: list[HealthRule] = []
    health_bands: list[HealthBand] = []
    # Measures to compare line by line, chosen by the caller (the statement summary's lines are data).
    summary_measures: list[str] = []
    # Observation rules (observation_rules table), applied to the current range against the comparative one.
    rules: list[ObservationRule] = []
    # How many of the latest months the monthly views show. More months may be sent so years can be grouped (for
    # companies whose figures come from annual statements); None shows them all.
    months_shown: int | None = None


# The 24 core executive KPIs required for the CFO command centre
EXECUTIVE_KPIS = (
    "gross_revenue", "sales_returns", "discounts", "net_revenue",
    "cogs", "gross_profit", "gross_profit_margin",
    "ebitda", "ebitda_margin", "ebit", "ebit_margin",
    "profit_before_tax", "income_tax", "net_income", "net_profit_margin",
    "total_assets", "total_liabilities", "total_equity",
    "cash", "operating_cash_flow", "working_capital",
    "net_debt", "current_ratio", "quick_ratio",
)

# Ratios whose period-on-period change is tracked
RATIO_KEYS = (
    "gross_margin", "ebitda_margin", "ebit_margin", "net_margin",
    "current_ratio", "quick_ratio", "cash_ratio", "liquid_ratio",
    "debt_to_equity", "debt_to_assets", "liabilities_to_assets", "equity_ratio", "interest_cover",
    "return_on_assets", "return_on_equity",
    "dso", "dio", "dpo", "cash_conversion_cycle", "asset_turnover",
)


def _measures(r: RangeData) -> dict[str, Decimal | None]:
    pl = [x for x in r.movements if x.statement == "PL"]
    totals = by_section(pl)
    profit = profit_measures(totals)
    position = position_measures(r.closing)

    def subtype(code: str) -> Decimal:
        return sum((signed(x) for x in r.closing if x.subtype == code), ZERO)

    flow = cash_flow(CashFlowRequest(movements=r.movements, opening=r.opening))
    debt = sum((signed(x) for x in r.closing if x.is_debt), ZERO)
    cash = _cash_total(r.closing)
    current_assets, current_liabilities = position["current_assets"], position["current_liabilities"]
    revenue = profit["revenue"]

    # Revenue decomposition (Gross, Returns, Discounts, Net)
    pl_rev = [x for x in pl if x.section == "REVENUE"]
    sales_returns = sum((signed(x) for x in pl_rev if "return" in (x.name or "").lower() or "return" in (x.code or "").lower()), ZERO)
    discounts = sum((signed(x) for x in pl_rev if "discount" in (x.name or "").lower() or "discount" in (x.code or "").lower()), ZERO)
    if sales_returns == ZERO and discounts == ZERO:
        rev_debits = sum((x.debit for x in pl_rev), ZERO)
        rev_credits = sum((x.credit for x in pl_rev), ZERO)
        if rev_debits > ZERO and rev_credits >= rev_debits:
            gross_revenue = rev_credits
            sales_returns = rev_debits
        else:
            gross_revenue = revenue
    else:
        gross_revenue = max(revenue, revenue + sales_returns + discounts)

    cogs = totals.get("COGS", ZERO)
    gross_profit = profit["gross_profit"]
    ebitda = profit["ebitda"]
    ebit = profit["ebit"]
    income_tax = totals.get("TAX", ZERO)
    net_income = profit["net_income"]
    opex = totals.get("OPEX", ZERO)
    depreciation = totals.get("DEPRECIATION", ZERO)
    finance_cost = totals.get("FINANCE_COST", ZERO)
    other_income = totals.get("OTHER_INCOME", ZERO)

    total_assets = position["total_assets"]
    total_liabilities = position["total_liabilities"]
    total_equity = position["total_equity"]
    working_capital = current_assets - current_liabilities
    short_term_investments = subtype("SHORT_TERM_INVESTMENT")
    net_debt = debt - cash - short_term_investments
    current_ratio = ratio(current_assets, current_liabilities)
    inventory = subtype("INVENTORY")
    receivables = subtype("RECEIVABLES")
    payables = subtype("PAYABLES")
    quick_ratio = ratio(current_assets - inventory, current_liabilities)
    cash_ratio = ratio(cash, current_liabilities)
    liquid_assets = cash + short_term_investments
    liquid_ratio = ratio(liquid_assets, current_liabilities)

    # Days in the range the revenue and COGS cover: a month is ~30, a quarter ~91. The company's day-count convention
    # (365 or 360) replaces the count only for a full-year range; applying it to one month's revenue inflated DSO 12x.
    try:
        days = Decimal((date.fromisoformat(r.end) - date.fromisoformat(r.start)).days + 1)
    except (TypeError, ValueError):
        days = Decimal(30)
    if r.days_in_year and r.days_in_year > 0 and days >= 360:
        days = Decimal(r.days_in_year)
    # Returns and turnover set the range's flows against balances: put a month or a quarter on a yearly footing
    # (twelve over the months covered; 1 for a twelve-month range), as the ratio report does.
    try:
        d1, d2 = date.fromisoformat(r.start), date.fromisoformat(r.end)
        annual = Decimal(12) / Decimal(r.flow_months or max(1, (d2.year - d1.year) * 12 + d2.month - d1.month + 1))
    except (TypeError, ValueError, ArithmeticError):
        annual = Decimal(1)

    dso = quantize(receivables * days / revenue, 1) if revenue > ZERO else None
    dio = quantize(inventory * days / cogs, 1) if cogs > ZERO else None
    dpo = quantize(payables * days / cogs, 1) if cogs > ZERO else None
    ccc = quantize(dio + dso - dpo, 1) if (dio is not None and dso is not None and dpo is not None) else None

    # Balance sheet validation: Assets = Liabilities + Equity
    bs_diff = total_assets - (total_liabilities + total_equity)

    return {
        **profit,
        "gross_revenue": gross_revenue,
        "sales_returns": sales_returns,
        "discounts": discounts,
        "sales_deductions": sales_returns + discounts,
        "net_revenue": revenue,
        "cogs": cogs,
        "gross_profit_margin": None if revenue == ZERO else quantize(gross_profit / revenue * HUNDRED, 2),
        "ebitda_margin": None if revenue == ZERO else quantize(ebitda / revenue * HUNDRED, 2),
        "ebit_margin": None if revenue == ZERO else quantize(ebit / revenue * HUNDRED, 2),
        "income_tax": income_tax,
        "net_profit_margin": None if revenue == ZERO else quantize(net_income / revenue * HUNDRED, 2),
        "expenses": sum((totals.get(k, ZERO) for k in ("COGS", "OPEX", "DEPRECIATION", "FINANCE_COST", "TAX")), ZERO),
        "finance_cost": finance_cost,
        "other_income": other_income,
        "operating_expenses": opex,
        "depreciation": depreciation,
        "total_debt": debt,
        "net_debt": net_debt,
        "cash": cash,
        "operating_cash_flow": None if r.opening_unknown else Decimal(flow["operating"]),
        "investing_cash_flow": None if r.opening_unknown else Decimal(flow["investing"]),
        "financing_cash_flow": None if r.opening_unknown else Decimal(flow["financing"]),
        "net_cash_flow": None if r.opening_unknown else Decimal(flow["net_change"]),
        "current_assets": current_assets,
        "current_liabilities": current_liabilities,
        "inventory": inventory,
        "receivables": receivables,
        "payables": payables,
        "total_assets": total_assets,
        "total_liabilities": total_liabilities,
        "equity": total_equity,
        "total_equity": total_equity,
        "working_capital": working_capital,
        "current_ratio": current_ratio,
        "quick_ratio": quick_ratio,
        "cash_ratio": cash_ratio,
        "liquid_ratio": liquid_ratio,
        "liquid_assets": liquid_assets,
        "debt_to_equity": ratio(debt, total_equity),
        "debt_to_assets": ratio(debt, total_assets),
        "liabilities_to_assets": ratio(total_liabilities, total_assets),
        "equity_ratio": ratio(total_equity, total_assets),
        "interest_cover": ratio(ebit, finance_cost),
        "gross_margin": None if revenue == ZERO else quantize(gross_profit / revenue * HUNDRED, 2),
        "net_margin": None if revenue == ZERO else quantize(net_income / revenue * HUNDRED, 2),
        "ocf_margin": None if revenue == ZERO or r.opening_unknown else quantize(Decimal(flow["operating"]) / revenue * HUNDRED, 2),
        "return_on_assets": None if total_assets == ZERO else quantize(net_income * annual / total_assets * HUNDRED, 2),
        "return_on_equity": None if total_equity == ZERO else quantize(net_income * annual / total_equity * HUNDRED, 2),
        "asset_turnover": ratio(revenue * annual, total_assets),
        "dso": dso,
        "dio": dio,
        "dpo": dpo,
        "cash_conversion_cycle": ccc,
        "balance_sheet_diff": bs_diff,
        "is_balanced": (bs_diff == ZERO),
        # Balance sheet granular classifications
        "cash_and_bank": cash,
        "other_current_assets": subtype("OTHER_CURRENT_ASSET"),
        "short_term_investments": subtype("SHORT_TERM_INVESTMENT"),
        "non_current_assets": total_assets - current_assets,
        "short_term_debt": subtype("SHORT_TERM_DEBT"),
        "other_current_liabilities": subtype("OTHER_CURRENT_LIABILITY"),
        "long_term_debt": subtype("LONG_TERM_DEBT"),
        "other_non_current_liabilities": subtype("OTHER_NON_CURRENT_LIABILITY"),
        "non_current_liabilities": total_liabilities - current_liabilities,
        "share_capital_reserves": total_equity - accumulated_results(r.closing),
        "current_period_earnings": accumulated_results(r.closing),
    }


def _out(values: dict[str, object]) -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in values.items():
        if v is None:
            out[k] = None
        elif isinstance(v, bool):
            out[k] = v
        elif isinstance(v, Decimal):
            if k.endswith(("_ratio", "_margin", "_cover", "_to_equity", "_to_assets", "_turnover", "_on_assets", "_on_equity")) or k in ("dso", "dio", "dpo", "cash_conversion_cycle"):
                out[k] = fmt(v)
            else:
                out[k] = to_storage(v)
        else:
            out[k] = v
    return out


def _grouped(months: list[dict], starts: list[str]) -> list[dict]:
    """Flows are added up; balances are taken at the last month of each group."""
    groups: list[dict] = []
    for m in months:
        if not groups or m["start"] in starts:
            groups.append({"label": m["label"], "start": m["start"], "end": m["end"], "_n": 0, **{k: ZERO for k in FLOWS}})
        g = groups[-1]
        g["_n"] += 1
        g["end"] = m["end"]
        g["label_end"] = m["label"]
        for k, v in m["_raw"].items():
            if k in FLOWS:
                g[k] += v or ZERO
            else:
                g[k] = v
    out = []
    for g in groups:
        label = g["label"] if g["_n"] == 1 else f'{g["label"]} to {g["label_end"]}'
        out.append({"label": label, "start": g["start"], "end": g["end"], "months": g["_n"],
                    **{k: (None if v is None else (to_storage(v) if isinstance(v, Decimal) else v)) for k, v in g.items() if k not in ("label", "label_end", "start", "end", "_n")}})
    return out


def _score(rules: list[HealthRule], bands: list[HealthBand], values: dict[str, Decimal | None]) -> dict | None:
    """Each component scores its full weight at or beyond its good threshold, nothing at or beyond its weak one, and a
    straight-line share between. Components that cannot be measured are left out rather than counted as zero."""
    if not rules:
        return None
    parts, earned, possible = [], ZERO, ZERO
    for r in rules:
        value = values.get(r.metric)
        if value is None:
            parts.append({"key": r.key, "label": r.label, "value": None, "score": None, "weight": fmt(r.weight)})
            continue
        if r.higher_is_better:
            share = Decimal(1) if value >= r.good else ZERO if value <= r.weak else (value - r.weak) / (r.good - r.weak)
        else:
            share = Decimal(1) if value <= r.good else ZERO if value >= r.weak else (r.weak - value) / (r.weak - r.good)
        points = r.weight * share
        earned += points
        possible += r.weight
        parts.append({"key": r.key, "label": r.label, "value": fmt(value), "score": fmt(quantize(points, 1)), "weight": fmt(r.weight)})
    total = sum((r.weight for r in rules), ZERO)
    # A score from a minority of its parts would read as a verdict it is not, so it needs most of the weight measured.
    if possible == ZERO or possible < total * MIN_MEASURED:
        return {"score": None, "band": None, "tone": None, "components": parts, "measured_weight": fmt(possible), "total_weight": fmt(total),
                "reason": "Too few parts can be measured from the figures posted, often because there is no balance sheet."}
    score = quantize(earned / possible * HUNDRED, 0)
    band = next((b for b in sorted(bands, key=lambda b: b.min_score, reverse=True) if score >= b.min_score), None)
    return {"score": fmt(score), "band": band.label if band else None, "tone": band.tone if band else None, "components": parts, "measured_weight": fmt(possible), "total_weight": fmt(total), "reason": None}


# Rule metrics named differently in the overview's measures.
OBSERVATION_ALIASES = {"opex": "operating_expenses"}


def _range_observations(rules: list[ObservationRule], cur: dict, prev: dict, label: str, prev_label: str) -> list[dict]:
    """The observation rules applied to the current range against the comparative range: the same two ranges the
    overview's cards compare. A rule is skipped when a figure it needs is missing; a change from zero has no
    percentage, so it is not reported as one."""
    found = []
    for rule in rules:
        key = OBSERVATION_ALIASES.get(rule.metric, rule.metric)
        current, previous = cur.get(key), prev.get(key)
        if rule.kind == "NEGATIVE":
            if current is not None and current < ZERO:
                found.append({"severity": "warning", "title": f"{rule.title} was negative in {label}", "metric": rule.metric,
                              "current": to_storage(current), "previous": None if previous is None else to_storage(previous),
                              "calculation": rule.calculation, "source": f"Posted journals, {label}"})
            continue
        if current is None or previous is None:
            continue
        change = pct_change(current, previous)
        if change is None or abs(change) < rule.threshold_pct:
            continue
        rising = change > ZERO
        found.append({
            "severity": "warning" if rising == rule.rise_is_bad else "positive", "metric": rule.metric,
            "title": f"{rule.title} {'rose' if rising else 'fell'} {abs(change)}% in {label} against {prev_label}",
            "current": to_storage(current), "previous": to_storage(previous), "change_pct": format(change, "f"),
            "calculation": rule.calculation, "source": f"Posted journals, {prev_label} and {label}",
        })
    return found


@router.post("/v1/dashboard/overview")
def overview(req: OverviewRequest) -> dict:
    cur, prev = _measures(req.current), _measures(req.previous)

    # 24 Executive KPIs with variance calculations
    kpis = {}
    for key in EXECUTIVE_KPIS:
        c, p = cur.get(key), prev.get(key)
        is_pct = key.endswith(("_margin", "_ratio"))
        chg = fmt(c - p) if is_pct and c is not None and p is not None else (fmt(pct_change(c, p)) if c is not None and p is not None else None)
        kpis[key] = {
            "value": fmt(c) if is_pct else (to_storage(c) if c is not None else None),
            "previous": fmt(p) if is_pct else (to_storage(p) if p is not None else None),
            "change_pct": chg,
        }

    # Backward compatibility alias
    kpis["revenue"] = kpis["net_revenue"]

    margins = {}
    for key in ("gross_margin", "ebitda_margin", "ebit_margin", "net_margin"):
        c, p = cur.get(key), prev.get(key)
        margins[key] = {"value": fmt(c) if c is not None else None, "previous": fmt(p) if p is not None else None, "change_pp": fmt(c - p) if c is not None and p is not None else None}

    all_months = []
    for m in req.months:
        raw = _month_metrics(m)
        all_months.append({
            "label": m.label, "start": m.start, "end": m.end, "_raw": raw, "_annual": m.data_basis == "ANNUAL_LUMP_SUM",
            **{k: None if v is None else (to_storage(v) if isinstance(v, Decimal) else v) for k, v in raw.items()},
        })
    monthly = all_months[-req.months_shown:] if req.months_shown else all_months
    changes = []
    for i, m in enumerate(monthly):
        if i:
            changes.append(m["_raw"]["cash"] - monthly[i - 1]["_raw"]["cash"])
    recent = changes[-3:]
    average = sum(recent, ZERO) / len(recent) if recent else None
    # Cash recorded once a year from annual statements gives no monthly burn rate: one month would carry a year's change.
    annual_cash = any(m["_annual"] for m in monthly[-4:])
    if annual_cash:
        average = None
    runway = {
        "status": "ANNUAL_DATA" if annual_cash else "NO_HISTORY" if average is None else "BURNING" if average < ZERO else "GENERATING",
        "average_monthly_change": None if average is None else to_storage(average),
        "months": None if average is None or average >= ZERO else fmt(quantize(cur["cash"] / -average, 1)),
        "basis": "Cash is recorded once a year from annual statements, so a monthly burn rate cannot be measured" if annual_cash else "Average change in cash over the last three months",
    }
    wc_previous_month = monthly[-2]["_raw"]["working_capital"] if len(monthly) > 1 else None

    # Top expense accounts for detailed expense intelligence
    expense_accounts = []
    for x in req.current.movements:
        if x.statement == "PL" and x.section not in ("REVENUE", "OTHER_INCOME"):
            amt = signed(x)
            if amt > ZERO:
                expense_accounts.append({
                    "account_id": x.account_id,
                    "code": x.code,
                    "name": x.name,
                    "section": x.section,
                    "amount": to_storage(amt),
                })
    expense_accounts.sort(key=lambda a: Decimal(a["amount"]), reverse=True)
    top_expenses = expense_accounts[:10]
    # Each part as a share of total expenses, so screens show proportions without working them out. No share when the
    # total is not positive (a share of a negative or zero total has no meaning).
    total_expenses = cur["expenses"]
    def _share(amount):
        return None if amount is None or total_expenses is None or total_expenses <= ZERO else str(quantize(Decimal(amount) / total_expenses * HUNDRED, 1))
    for a in top_expenses:
        a["share_pct"] = _share(a["amount"])

    # Profitability waterfall
    waterfall = [
        {"step": "Net Revenue", "amount": to_storage(cur["net_revenue"]), "type": "total"},
        {"step": "Cost of Goods Sold", "amount": to_storage(-cur["cogs"]), "type": "reduction"},
        {"step": "Gross Profit", "amount": to_storage(cur["gross_profit"]), "type": "subtotal"},
        {"step": "Operating Expenses", "amount": to_storage(-cur["operating_expenses"]), "type": "reduction"},
        {"step": "EBITDA", "amount": to_storage(cur["ebitda"]), "type": "subtotal"},
        {"step": "Depreciation & Amort.", "amount": to_storage(-cur["depreciation"]), "type": "reduction"},
        {"step": "Operating Profit (EBIT)", "amount": to_storage(cur["ebit"]), "type": "subtotal"},
        {"step": "Finance & Other Income", "amount": to_storage(cur["other_income"] - cur["finance_cost"]), "type": "adjustment"},
        {"step": "Profit Before Tax", "amount": to_storage(cur["profit_before_tax"]), "type": "subtotal"},
        {"step": "Income Tax", "amount": to_storage(-cur["income_tax"]), "type": "reduction"},
        {"step": "Net Income", "amount": to_storage(cur["net_income"]), "type": "final"},
    ]

    # Balance Sheet summary and reconciliation
    balance_sheet_summary = {
        "assets": {
            "cash_and_bank": to_storage(cur["cash_and_bank"]),
            "accounts_receivable": to_storage(cur["receivables"]),
            "inventory": to_storage(cur["inventory"]),
            "short_term_investments": to_storage(cur["short_term_investments"]),
            "other_current_assets": to_storage(cur["other_current_assets"]),
            "total_current_assets": to_storage(cur["current_assets"]),
            "total_non_current_assets": to_storage(cur["non_current_assets"]),
            "total_assets": to_storage(cur["total_assets"]),
        },
        "liabilities": {
            "trade_payables": to_storage(cur["payables"]),
            "short_term_debt": to_storage(cur["short_term_debt"]),
            "other_current_liabilities": to_storage(cur["other_current_liabilities"]),
            "total_current_liabilities": to_storage(cur["current_liabilities"]),
            "long_term_debt": to_storage(cur["long_term_debt"]),
            "total_debt": to_storage(cur["short_term_debt"] + cur["long_term_debt"]),
            "other_non_current_liabilities": to_storage(cur["other_non_current_liabilities"]),
            "total_non_current_liabilities": to_storage(cur["non_current_liabilities"]),
            "total_liabilities": to_storage(cur["total_liabilities"]),
        },
        "equity": {
            "share_capital_reserves": to_storage(cur["share_capital_reserves"]),
            "current_period_earnings": to_storage(cur["current_period_earnings"]),
            "total_equity": to_storage(cur["total_equity"]),
        },
        "validation": {
            "total_assets": to_storage(cur["total_assets"]),
            "total_liabilities_and_equity": to_storage(cur["total_liabilities"] + cur["total_equity"]),
            "difference": to_storage(cur["balance_sheet_diff"]),
            "is_balanced": bool(cur["is_balanced"]),
        },
    }

    # Working capital & liquidity metrics
    working_capital_details = {
        "current_assets": to_storage(cur["current_assets"]),
        "current_liabilities": to_storage(cur["current_liabilities"]),
        "working_capital": to_storage(cur["working_capital"]),
        "current_ratio": fmt(cur["current_ratio"]) if cur["current_ratio"] is not None else None,
        "quick_ratio": fmt(cur["quick_ratio"]) if cur["quick_ratio"] is not None else None,
        "cash_ratio": fmt(cur["cash_ratio"]) if cur["cash_ratio"] is not None else None,
        "liquid_ratio": fmt(cur["liquid_ratio"]) if cur["liquid_ratio"] is not None else None,
        "liquid_assets": to_storage(cur["liquid_assets"]),
        "net_debt": to_storage(cur["net_debt"]),
        "debt_to_equity": fmt(cur["debt_to_equity"]) if cur["debt_to_equity"] is not None else None,
        "debt_to_assets": fmt(cur["debt_to_assets"]) if cur["debt_to_assets"] is not None else None,
        "liabilities_to_assets": fmt(cur["liabilities_to_assets"]) if cur["liabilities_to_assets"] is not None else None,
        "equity_ratio": fmt(cur["equity_ratio"]) if cur["equity_ratio"] is not None else None,
        "dso": fmt(cur["dso"]) if cur["dso"] is not None else None,
        "dio": fmt(cur["dio"]) if cur["dio"] is not None else None,
        "dpo": fmt(cur["dpo"]) if cur["dpo"] is not None else None,
        "cash_conversion_cycle": fmt(cur["cash_conversion_cycle"]) if cur["cash_conversion_cycle"] is not None else None,
    }

    return {
        "observations": _range_observations(req.rules, cur, prev, req.current.label, req.previous.label),
        "current": {"label": req.current.label, "start": req.current.start, "end": req.current.end, "data_basis": req.current.data_basis, **_out(cur)},
        "previous": {"label": req.previous.label, "start": req.previous.start, "end": req.previous.end, "data_basis": req.previous.data_basis, **_out(prev)},
        "kpis": kpis,
        "margins": margins,
        "cash_bridge": {k: None if cur[f"{k}_cash_flow"] is None else to_storage(cur[f"{k}_cash_flow"]) for k in ("operating", "investing", "financing", "net")},
        "working_capital_change_pct": fmt(pct_change(cur["working_capital"], wc_previous_month)) if wc_previous_month is not None else None,
        "working_capital_details": working_capital_details,
        "balance_sheet_summary": balance_sheet_summary,
        "balance_sheet_classifications": balance_sheet_summary,
        "profitability_waterfall": waterfall,
        "waterfall": waterfall,
        "expense_analytics": {
            "composition": {
                "cogs": to_storage(cur["cogs"]),
                "operating_expenses": to_storage(cur["operating_expenses"]),
                "depreciation": to_storage(cur["depreciation"]),
                "finance_cost": to_storage(cur["finance_cost"]),
                "income_tax": to_storage(cur["income_tax"]),
                "tax_and_finance_cost": to_storage(cur["income_tax"] + cur["finance_cost"]),
                "total_expenses": to_storage(cur["expenses"]),
            },
            "composition_share_pct": {k: _share(cur[k]) for k in ("cogs", "operating_expenses", "depreciation", "finance_cost", "income_tax")},
            "top_accounts": top_expenses,
        },
        "trend": {
            "monthly": [{k: v for k, v in m.items() if k not in ("_raw", "_annual")} for m in monthly],
            "quarterly": _grouped(monthly, req.quarter_starts) if req.quarter_starts else [],
            "yearly": _grouped(all_months, req.year_starts) if req.year_starts else [],
        },
        "runway": runway,
        "health": _score(req.health_rules, req.health_bands, cur),
        "ratios": {k: {
            "value": None if cur.get(k) is None else fmt(cur[k]),
            "previous": None if prev.get(k) is None else fmt(prev[k]),
            "change": fmt(cur[k] - prev[k]) if cur.get(k) is not None and prev.get(k) is not None else None,
        } for k in RATIO_KEYS},
        "summary": [{
            "measure": k, "current": to_storage(cur[k]), "previous": to_storage(prev[k]),
            "change": to_storage(cur[k] - prev[k]), "change_pct": fmt(pct_change(cur[k], prev[k])),
        } if cur.get(k) is not None and prev.get(k) is not None else {"measure": k, "current": None, "previous": None, "change": None, "change_pct": None}
            for k in req.summary_measures],
    }
