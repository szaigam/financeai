"""Financial statements, KPIs and observations from posted ledger aggregates.

Classification, layout, KPI definitions and observation rules arrive with each request; they live in the
database. This module holds only the arithmetic.
"""
from decimal import Decimal

from pydantic import BaseModel

from .money import ZERO, Amount, fmt, pct_change, quantize, ratio, to_storage


class AccountAmount(BaseModel):
    account_id: str
    code: str
    name: str
    statement: str
    section: str
    normal_side: str
    is_debt: bool = False
    cash_flow_tag: str = "OPERATING"
    debit: Amount
    credit: Amount
    subtype: str = ""  # finer than section; only some measures need it, such as inventory for the quick ratio
    # The part of debit and credit posted by journals that moved no cash (see ledgerBalances in the API). The cash
    # flow adds such an expense back once, so it is left out of this account's operating, investing or financing flow.
    non_cash_debit: Amount = Decimal(0)
    non_cash_credit: Amount = Decimal(0)


class LayoutLine(BaseModel):
    kind: str
    line_key: str
    label: str
    emphasis: bool = False


def signed(row: AccountAmount) -> Decimal:
    """Balance in the account's natural direction."""
    net = row.debit - row.credit
    return -net if row.normal_side == "CREDIT" else net


def by_section(rows: list[AccountAmount]) -> dict[str, Decimal]:
    totals: dict[str, Decimal] = {}
    for row in rows:
        totals[row.section] = totals.get(row.section, ZERO) + signed(row)
    return totals


def profit_measures(totals: dict[str, Decimal]) -> dict[str, Decimal]:
    def get(key: str) -> Decimal:
        return totals.get(key, ZERO)

    gross = get("REVENUE") - get("COGS")
    ebitda = gross - get("OPEX")
    ebit = ebitda - get("DEPRECIATION")
    pbt = ebit + get("OTHER_INCOME") - get("FINANCE_COST")
    return {
        "revenue": get("REVENUE"),
        "gross_profit": gross,
        "ebitda": ebitda,
        "ebit": ebit,
        "profit_before_tax": pbt,
        "net_income": pbt - get("TAX"),
    }


def accumulated_results(rows: list[AccountAmount]) -> Decimal:
    return profit_measures(by_section([r for r in rows if r.statement == "PL"]))["net_income"]


def position_measures(rows: list[AccountAmount]) -> dict[str, Decimal]:
    sections = by_section([r for r in rows if r.statement == "BS"])

    def get(key: str) -> Decimal:
        return sections.get(key, ZERO)

    current_assets = get("CURRENT_ASSET")
    current_liabilities = get("CURRENT_LIABILITY")
    total_liabilities = current_liabilities + get("NON_CURRENT_LIABILITY")
    equity = get("EQUITY") + accumulated_results(rows)
    return {
        "current_assets": current_assets,
        "total_assets": current_assets + get("NON_CURRENT_ASSET"),
        "current_liabilities": current_liabilities,
        "total_liabilities": total_liabilities,
        "total_equity": equity,
        "liabilities_and_equity": total_liabilities + equity,
    }


def _section_lines(current: list[AccountAmount], comparative: list[AccountAmount], section: str) -> list[dict]:
    keyed: dict[str, dict] = {}
    for bucket, rows in (("current", current), ("comparative", comparative)):
        for row in rows:
            if row.section != section:
                continue
            entry = keyed.setdefault(
                row.account_id,
                {"account_id": row.account_id, "code": row.code, "name": row.name, "current": ZERO, "comparative": ZERO},
            )
            entry[bucket] += signed(row)
    return [
        {**e, "current": to_storage(e["current"]), "comparative": to_storage(e["comparative"])}
        for e in sorted(keyed.values(), key=lambda e: e["code"])
    ]


def _render(
    layout: list[LayoutLine], current: list[AccountAmount], comparative: list[AccountAmount],
    cur: dict[str, Decimal], cmp_: dict[str, Decimal],
) -> list[dict]:
    rendered = []
    for line in layout:
        if line.kind == "SECTION":
            rendered.append({
                "kind": "section", "key": line.line_key, "label": line.label,
                "lines": _section_lines(current, comparative, line.line_key),
            })
        elif line.kind == "TOTAL":
            rendered.append({
                "kind": "total", "key": line.line_key, "label": line.label, "emphasis": line.emphasis,
                "current": to_storage(cur[line.line_key]), "comparative": to_storage(cmp_[line.line_key]),
            })
    return rendered


class IncomeStatementRequest(BaseModel):
    layout: list[LayoutLine]
    current: list[AccountAmount]
    comparative: list[AccountAmount] = []


def income_statement(req: IncomeStatementRequest) -> dict:
    cur = profit_measures(by_section(req.current))
    cmp_ = profit_measures(by_section(req.comparative))
    return {
        "rows": _render(req.layout, req.current, req.comparative, cur, cmp_),
        "net_income": to_storage(cur["net_income"]),
    }


class BalanceSheetRequest(BaseModel):
    """Cumulative balances for every account, P&L included; P&L rolls into accumulated results."""
    layout: list[LayoutLine]
    current: list[AccountAmount]
    comparative: list[AccountAmount] = []


def balance_sheet(req: BalanceSheetRequest) -> dict:
    cur = position_measures(req.current)
    cmp_ = position_measures(req.comparative)
    rows = _render(req.layout, req.current, req.comparative, cur, cmp_)
    results_label = next(l.label for l in req.layout if l.line_key == "accumulated_results")
    equity = next(r for r in rows if r["key"] == "EQUITY")
    equity["lines"].append({
        "account_id": None, "code": "", "name": results_label,
        "current": to_storage(accumulated_results(req.current)),
        "comparative": to_storage(accumulated_results(req.comparative)),
    })
    difference = cur["total_assets"] - cur["liabilities_and_equity"]
    return {"rows": rows, "difference": to_storage(difference), "balanced": difference == ZERO}


class CashFlowRequest(BaseModel):
    movements: list[AccountAmount]
    opening: list[AccountAmount] = []  # cumulative balances at the start of the range


def _cash_effect(row: AccountAmount) -> Decimal:
    """Credits to a non-cash account are a cash inflow. Amounts from journals that moved no cash are not a flow."""
    return (row.credit - row.non_cash_credit) - (row.debit - row.non_cash_debit)


def _flow_lines(rows: list[AccountAmount]) -> list[dict]:
    return [
        {"account_id": r.account_id, "code": r.code, "name": r.name, "amount": to_storage(_cash_effect(r))}
        for r in sorted(rows, key=lambda r: r.code)
        if _cash_effect(r) != ZERO
    ]


def _cash_total(rows: list[AccountAmount]) -> Decimal:
    return sum((r.debit - r.credit for r in rows if r.cash_flow_tag == "CASH"), ZERO)


def cash_flow(req: CashFlowRequest) -> dict:
    pl = [r for r in req.movements if r.statement == "PL"]
    bs = [r for r in req.movements if r.statement == "BS" and r.cash_flow_tag != "CASH"]

    net_income = profit_measures(by_section(pl))["net_income"]
    non_cash_pl = [r for r in pl if r.cash_flow_tag == "NON_CASH"]
    addbacks = sum((r.debit - r.credit for r in non_cash_pl), ZERO)

    def tagged(tag: str) -> list[AccountAmount]:
        return [r for r in bs if r.cash_flow_tag == tag]

    def total(rows: list[AccountAmount]) -> Decimal:
        return sum((_cash_effect(r) for r in rows), ZERO)

    operating, investing, financing = tagged("OPERATING"), tagged("INVESTING"), tagged("FINANCING")
    # Non-cash balance-sheet accounts (accumulated depreciation, amortisation) move by the charge the indirect method
    # already adds back. Anything beyond it - a balance carried in with the first uploaded balance sheet, or depreciation
    # removed on a disposal - offsets the asset cost in investing activities; left out, the statement did not reconcile
    # (5,00,000 of inherited depreciation in the first month).
    # Raw movements on both sides, matched against the depreciation and amortisation charge only (other non-cash items,
    # such as unrealised exchange differences, post against operating balances, not against accumulated depreciation).
    # A depreciation journal moves no cash, so its cash effect is nil, but the charge it posts is the one being matched.
    # Only where an accumulated-depreciation account moved: a company carrying assets net of depreciation credits the
    # charge to the (investing) asset itself, and there is nothing to match.
    accumulated = tagged("NON_CASH")
    charge = sum((r.debit - r.credit for r in non_cash_pl if r.section == "DEPRECIATION"), ZERO)
    residual = sum((r.credit - r.debit for r in accumulated), ZERO) - charge if accumulated else ZERO
    cfo = net_income + addbacks + total(operating)
    cfi = total(investing) + residual
    cff = total(financing)
    net_change = cfo + cfi + cff
    actual_change = _cash_total(req.movements)
    difference = net_change - actual_change
    opening_cash = _cash_total(req.opening)
    return {
        "net_income": to_storage(net_income),
        "non_cash_adjustments": [
            {"account_id": r.account_id, "code": r.code, "name": r.name, "amount": to_storage(r.debit - r.credit)}
            for r in sorted(non_cash_pl, key=lambda r: r.code)
        ],
        "operating_lines": _flow_lines(operating),
        # The residual shows as its own line on the accumulated-depreciation account, so the lines still add to the total.
        "investing_lines": _flow_lines(investing) + ([{
            "account_id": tagged("NON_CASH")[0].account_id, "code": tagged("NON_CASH")[0].code,
            "name": f"{tagged('NON_CASH')[0].name} carried in or released on disposal", "amount": to_storage(residual),
        }] if residual != ZERO and tagged("NON_CASH") else []),
        "financing_lines": _flow_lines(financing),
        "operating": to_storage(cfo),
        "investing": to_storage(cfi),
        "financing": to_storage(cff),
        "net_change": to_storage(net_change),
        "opening_cash": to_storage(opening_cash),
        "closing_cash": to_storage(opening_cash + actual_change),
        "actual_cash_change": to_storage(actual_change),
        "difference": to_storage(difference),
        "reconciled": difference == ZERO,
    }


class MonthData(BaseModel):
    label: str
    start: str
    end: str
    period_days: int | None = None
    data_basis: str = "ACTUAL_MONTHLY"
    movements: list[AccountAmount]
    closing: list[AccountAmount]


class KpiDefinition(BaseModel):
    kpi_key: str
    label: str
    kind: str
    formula: str


class ObservationRule(BaseModel):
    metric: str
    title: str
    kind: str
    rise_is_bad: bool
    threshold_pct: Amount
    calculation: str


class DashboardRequest(BaseModel):
    months: list[MonthData]
    kpis: list[KpiDefinition] = []
    rules: list[ObservationRule] = []


def _month_metrics(month: MonthData) -> dict[str, Decimal | None]:
    pl = [r for r in month.movements if r.statement == "PL"]
    totals = by_section(pl)
    position = position_measures(month.closing)
    debt = sum((signed(r) for r in month.closing if r.is_debt), ZERO)
    flow = cash_flow(CashFlowRequest(movements=month.movements))
    expense_keys = ("COGS", "OPEX", "DEPRECIATION", "FINANCE_COST", "TAX")

    def subtype(*codes: str) -> Decimal:
        return sum((signed(r) for r in month.closing if r.subtype in codes), ZERO)

    inventory = subtype("INVENTORY")
    receivables = subtype("RECEIVABLES")
    payables = subtype("PAYABLES")
    ca = position["current_assets"]
    cl = position["current_liabilities"]
    wc = ca - cl

    profit = profit_measures(totals)
    rev = profit["revenue"]
    cogs = totals.get("COGS", ZERO)
    days = Decimal(month.period_days) if month.period_days and month.period_days > 0 else Decimal(30)

    dso = quantize(receivables * days / rev, 2) if rev > ZERO else None
    dio = quantize(inventory * days / cogs, 2) if cogs > ZERO else None
    dpo = quantize(payables * days / cogs, 2) if cogs > ZERO else None
    ccc = quantize(dso + dio - dpo, 2) if (dso is not None and dio is not None and dpo is not None) else None

    return {
        **profit,
        "expenses": sum((totals.get(k, ZERO) for k in expense_keys), ZERO),
        "opex": totals.get("OPEX", ZERO),
        "cogs": totals.get("COGS", ZERO),
        "depreciation": totals.get("DEPRECIATION", ZERO),
        "cash": _cash_total(month.closing),
        "operating_cash_flow": Decimal(flow["operating"]),
        "investing_cash_flow": Decimal(flow["investing"]),
        "financing_cash_flow": Decimal(flow["financing"]),
        "net_cash_flow": Decimal(flow["net_change"]),
        "working_capital": wc,
        "current_assets": ca,
        "current_liabilities": cl,
        "inventory": inventory,
        "receivables": receivables,
        "payables": payables,
        "dso": dso,
        "dio": dio,
        "dpo": dpo,
        "cash_conversion_cycle": ccc,
        "current_ratio": ratio(ca, cl),
        "debt_to_equity": ratio(debt, position["total_equity"]),
        "total_assets": position["total_assets"],
        "total_liabilities": position["total_liabilities"],
        "total_equity": position["total_equity"],
        "period_days": int(days),
        "data_basis": month.data_basis,
    }


def _observations(rules: list[ObservationRule], cur: dict, prev: dict, label: str, prev_label: str) -> list[dict]:
    found = []
    for rule in rules:
        # A rule whose figure a month lacks (DSO with no revenue, a metric this view does not carry) is skipped, as the
        # overview's observations skip it; a missing figure is never compared.
        current, previous = cur.get(rule.metric), prev.get(rule.metric)
        if rule.kind == "NEGATIVE":
            if current is not None and current < ZERO:
                found.append({
                    "severity": "warning",
                    "title": f"{rule.title} was negative in {label}",
                    "current": to_storage(current), "previous": None if previous is None else to_storage(previous),
                    "calculation": rule.calculation, "source": f"Posted journals, {label}",
                })
            continue
        if current is None or previous is None:
            continue
        change = pct_change(current, previous)
        if change is None or abs(change) < rule.threshold_pct:
            continue
        rising = change > ZERO
        found.append({
            "severity": "warning" if rising == rule.rise_is_bad else "positive",
            "title": f"{rule.title} {'rose' if rising else 'fell'} {abs(change)}% in {label}",
            "current": to_storage(current), "previous": to_storage(previous),
            "calculation": rule.calculation, "source": f"Posted journals, {prev_label} and {label}",
        })
    return found


def dashboard(req: DashboardRequest) -> dict:
    metrics = [_month_metrics(m) for m in req.months]
    series = [
        {
            "label": m.label, "start": m.start, "end": m.end,
            **{k: None if v is None else (to_storage(v) if isinstance(v, Decimal) else v) for k, v in row.items()},
        }
        for m, row in zip(req.months, metrics)
    ]
    kpis = []
    observations = []
    if metrics:
        cur = metrics[-1]
        prev = metrics[-2] if len(metrics) > 1 else None
        for definition in req.kpis:
            value = cur[definition.kpi_key]
            previous = prev[definition.kpi_key] if prev else None
            comparable = value is not None and previous is not None
            kpis.append({
                "key": definition.kpi_key, "label": definition.label,
                "kind": definition.kind, "formula": definition.formula,
                "value": None if value is None else to_storage(value),
                "previous": None if previous is None else to_storage(previous),
                "change": to_storage(value - previous) if comparable else None,
                "change_pct": fmt(pct_change(value, previous)) if comparable else None,
            })
        if prev:
            observations = _observations(req.rules, cur, prev, req.months[-1].label, req.months[-2].label)
    return {"kpis": kpis, "series": series, "observations": observations}
