"""Budget, forecast and scenario arithmetic. Plans never reach the ledger; this module only aggregates and projects."""
import re
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, fmt, pct_change, quantize, to_storage
from ..statements import profit_measures

router = APIRouter()

# Two-sided Student t critical values, by degrees of freedom. These are mathematical constants, not policy.
# Between listed rows the lower degrees of freedom is used, which only ever widens the range.
_T_TABLE: dict[int, dict[int, str]] = {
    1: {80: "3.078", 90: "6.314", 95: "12.706"}, 2: {80: "1.886", 90: "2.920", 95: "4.303"},
    3: {80: "1.638", 90: "2.353", 95: "3.182"}, 4: {80: "1.533", 90: "2.132", 95: "2.776"},
    5: {80: "1.476", 90: "2.015", 95: "2.571"}, 6: {80: "1.440", 90: "1.943", 95: "2.447"},
    7: {80: "1.415", 90: "1.895", 95: "2.365"}, 8: {80: "1.397", 90: "1.860", 95: "2.306"},
    9: {80: "1.383", 90: "1.833", 95: "2.262"}, 10: {80: "1.372", 90: "1.812", 95: "2.228"},
    11: {80: "1.363", 90: "1.796", 95: "2.201"}, 12: {80: "1.356", 90: "1.782", 95: "2.179"},
    13: {80: "1.350", 90: "1.771", 95: "2.160"}, 14: {80: "1.345", 90: "1.761", 95: "2.145"},
    15: {80: "1.341", 90: "1.753", 95: "2.131"}, 16: {80: "1.337", 90: "1.746", 95: "2.120"},
    17: {80: "1.333", 90: "1.740", 95: "2.110"}, 18: {80: "1.330", 90: "1.734", 95: "2.101"},
    19: {80: "1.328", 90: "1.729", 95: "2.093"}, 20: {80: "1.325", 90: "1.725", 95: "2.086"},
    21: {80: "1.323", 90: "1.721", 95: "2.080"}, 22: {80: "1.321", 90: "1.717", 95: "2.074"},
    23: {80: "1.319", 90: "1.714", 95: "2.069"}, 24: {80: "1.318", 90: "1.711", 95: "2.064"},
    25: {80: "1.316", 90: "1.708", 95: "2.060"}, 26: {80: "1.315", 90: "1.706", 95: "2.056"},
    27: {80: "1.314", 90: "1.703", 95: "2.052"}, 28: {80: "1.313", 90: "1.701", 95: "2.048"},
    29: {80: "1.311", 90: "1.699", 95: "2.045"}, 30: {80: "1.310", 90: "1.697", 95: "2.042"},
    40: {80: "1.303", 90: "1.684", 95: "2.021"}, 60: {80: "1.296", 90: "1.671", 95: "2.000"},
    120: {80: "1.289", 90: "1.658", 95: "1.980"},
}


def t_critical(df: int, confidence: int) -> Decimal | None:
    usable = max((d for d in _T_TABLE if d <= df), default=None)
    if usable is None or confidence not in _T_TABLE[usable]:
        return None
    return Decimal(_T_TABLE[usable][confidence])


def _sum(values) -> Decimal:
    return sum(values, ZERO)


# ---- Grid ----


class GridCell(BaseModel):
    key: str
    bucket: str
    amount: Amount


class GridRequest(BaseModel):
    buckets: list[str]
    keys: list[str]
    cells: list[GridCell]


@router.post("/v1/planning/grid")
def grid(req: GridRequest) -> dict:
    """Totals a set of cells into rows, columns and a grand total, for monthly, quarterly and annual views."""
    table: dict[tuple[str, str], Decimal] = {}
    for cell in req.cells:
        table[(cell.key, cell.bucket)] = table.get((cell.key, cell.bucket), ZERO) + cell.amount
    rows = []
    for key in req.keys:
        values = [table.get((key, b), ZERO) for b in req.buckets]
        rows.append({"key": key, "cells": [to_storage(v) for v in values], "total": to_storage(_sum(values))})
    columns = [_sum(table.get((k, b), ZERO) for k in req.keys) for b in req.buckets]
    return {"rows": rows, "totals": [to_storage(v) for v in columns], "total": to_storage(_sum(columns))}


# ---- Actuals on the account's normal side ----


class NaturalRow(BaseModel):
    key: str
    bucket: str
    debit: Amount
    credit: Amount
    normal_side: str


class NaturalRequest(BaseModel):
    rows: list[NaturalRow]


def _natural(row: NaturalRow) -> Decimal:
    return row.debit - row.credit if row.normal_side == "DEBIT" else row.credit - row.debit


@router.post("/v1/planning/natural")
def natural(req: NaturalRequest) -> dict:
    return {"rows": [{"key": r.key, "bucket": r.bucket, "amount": to_storage(_natural(r))} for r in req.rows]}


# ---- Variance ----


class VarianceCell(BaseModel):
    key: str
    group: str
    bucket: str
    plan: Amount
    actual: Amount
    higher_is_favourable: bool


class VarianceRequest(BaseModel):
    buckets: list[str]
    cells: list[VarianceCell]


def _direction(variance: Decimal, higher_is_favourable: bool) -> str:
    if variance == ZERO:
        return "ON_PLAN"
    return "FAVOURABLE" if (variance > ZERO) == higher_is_favourable else "ADVERSE"


def _measure(plan: Decimal, actual: Decimal, higher_is_favourable: bool) -> dict:
    variance = actual - plan
    return {
        "plan": to_storage(plan), "actual": to_storage(actual), "variance": to_storage(variance),
        "variance_percent": fmt(pct_change(actual, plan)), "direction": _direction(variance, higher_is_favourable),
    }


@router.post("/v1/planning/variance")
def variance(req: VarianceRequest) -> dict:
    """Variance is actual less plan. The direction comes from the classification the caller read, never from the sign alone."""
    rows: dict[str, dict] = {}
    groups: dict[str, dict] = {}
    for cell in req.cells:
        row = rows.setdefault(cell.key, {"group": cell.group, "plan": ZERO, "actual": ZERO, "higher": cell.higher_is_favourable, "buckets": {}})
        row["plan"] += cell.plan
        row["actual"] += cell.actual
        bucket = row["buckets"].setdefault(cell.bucket, [ZERO, ZERO])
        bucket[0] += cell.plan
        bucket[1] += cell.actual
        group = groups.setdefault(cell.group, {"plan": ZERO, "actual": ZERO, "higher": cell.higher_is_favourable, "impact": ZERO, "buckets": {}})
        group["plan"] += cell.plan
        group["actual"] += cell.actual
        group["impact"] += (cell.actual - cell.plan) if cell.higher_is_favourable else (cell.plan - cell.actual)
        total = group["buckets"].setdefault(cell.bucket, [ZERO, ZERO])
        total[0] += cell.plan
        total[1] += cell.actual

    def by_bucket(buckets: dict, higher: bool) -> list[dict]:
        return [{"bucket": b, **_measure(*buckets.get(b, (ZERO, ZERO)), higher)} for b in req.buckets]

    net = _sum(g["impact"] for g in groups.values())
    return {
        "rows": [{"key": k, "group": r["group"], **_measure(r["plan"], r["actual"], r["higher"]), "buckets": by_bucket(r["buckets"], r["higher"])} for k, r in rows.items()],
        "groups": [{
            "group": k, **_measure(g["plan"], g["actual"], g["higher"]), "impact": to_storage(g["impact"]), "buckets": by_bucket(g["buckets"], g["higher"]),
        } for k, g in groups.items()],
        "net_impact": to_storage(net), "net_direction": _direction(net, True),
    }


# ---- Statistical forecasting ----


class ForecastSeries(BaseModel):
    key: str
    history: list[Amount]


class ForecastRequest(BaseModel):
    method: str
    horizon: int
    window: int | None = None
    min_history: int
    confidence: int | None = None
    minor_units: int
    series: list[ForecastSeries]


def _moving_average(history: list[Decimal], horizon: int, window: int) -> tuple[list[Decimal], str]:
    mean = _sum(history[-window:]) / window
    return [mean] * horizon, f"Mean of the last {window} months"


def _seasonal_naive(history: list[Decimal], horizon: int, season: int) -> tuple[list[Decimal], str]:
    last = history[-season:]
    return [last[i % season] for i in range(horizon)], f"Same month of the previous {season}-month season"


def _linear(history: list[Decimal], horizon: int, confidence: int | None, places: int):
    n = len(history)
    count = Decimal(n)
    xs = [Decimal(i) for i in range(n)]
    x_mean = _sum(xs) / count
    y_mean = _sum(history) / count
    sxx = _sum((x - x_mean) ** 2 for x in xs)
    slope = _sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, history)) / sxx
    intercept = y_mean - slope * x_mean
    points = [Decimal(n + i) for i in range(horizon)]
    values = [intercept + slope * x for x in points]
    basis = f"Least-squares line, slope {fmt(quantize(slope, places))} a month, over {n} months"
    if confidence is None or n < 3:
        return values, None, None, basis
    df = n - 2
    critical = t_critical(df, confidence)
    if critical is None:
        return values, None, None, basis
    sse = _sum((y - (intercept + slope * x)) ** 2 for x, y in zip(xs, history))
    s = (sse / Decimal(df)).sqrt()
    margins = [critical * s * (1 + 1 / count + (x - x_mean) ** 2 / sxx).sqrt() for x in points]
    return values, [v - m for v, m in zip(values, margins)], [v + m for v, m in zip(values, margins)], basis


def _project(req: ForecastRequest, history: list[Decimal]) -> dict:
    window = req.window
    needed = req.min_history
    if req.method in ("MOVING_AVERAGE", "SEASONAL_NAIVE"):
        if not window or window < 1:
            return {"ok": False, "error": "This method needs a window of at least one month."}
        needed = max(needed, window)
    if len(history) < needed:
        return {"ok": False, "error": f"Needs {needed} months of posted history; {len(history)} available."}
    lower = upper = None
    if req.method == "MOVING_AVERAGE":
        values, basis = _moving_average(history, req.horizon, window)
    elif req.method == "SEASONAL_NAIVE":
        values, basis = _seasonal_naive(history, req.horizon, window)
    elif req.method == "LINEAR_TREND":
        values, lower, upper, basis = _linear(history, req.horizon, req.confidence, req.minor_units)
    else:
        return {"ok": False, "error": f"Unknown method {req.method}."}
    rounded = lambda items: [to_storage(quantize(v, req.minor_units)) for v in items] if items is not None else None
    return {"ok": True, "values": rounded(values), "lower": rounded(lower), "upper": rounded(upper), "basis": basis, "history_months": len(history)}


@router.post("/v1/planning/forecast")
def forecast(req: ForecastRequest) -> dict:
    """Projects each series from its own history. A series without enough history returns an error, never a guess."""
    results = [{"key": s.key, **_project(req, s.history)} for s in req.series]
    return {
        "method": req.method, "confidence": req.confidence if any(r.get("lower") for r in results) else None, "series": results,
    }


# ---- Forecast accuracy ----


class AccuracyRow(BaseModel):
    key: str
    bucket: str
    forecast: Amount
    actual: Amount


class AccuracyRequest(BaseModel):
    rows: list[AccuracyRow]


def _accuracy(rows: list[AccuracyRow]) -> dict:
    absolute = _sum(abs(r.actual - r.forecast) for r in rows)
    actual = _sum(abs(r.actual) for r in rows)
    bias = _sum(r.forecast - r.actual for r in rows)
    scored = [r for r in rows if r.actual != ZERO]
    mape = None
    if scored:
        mape = quantize(_sum(abs(r.actual - r.forecast) / abs(r.actual) for r in scored) / Decimal(len(scored)) * 100, 2)
    wape = quantize(absolute / actual * 100, 2) if actual != ZERO else None
    return {
        "observations": len(rows), "zero_actuals_excluded_from_mape": len(rows) - len(scored),
        "mean_absolute_error": to_storage(absolute / Decimal(len(rows))) if rows else None,
        "bias": to_storage(bias), "mape_percent": fmt(mape), "wape_percent": fmt(wape),
        "accuracy_percent": fmt(max(Decimal(100) - wape, ZERO)) if wape is not None else None,
    }


@router.post("/v1/planning/accuracy")
def accuracy(req: AccuracyRequest) -> dict:
    """WAPE is total absolute error over total absolute actual. Bias above zero means the forecast ran high."""
    keys = list(dict.fromkeys(r.key for r in req.rows))
    return {"overall": _accuracy(req.rows), "rows": [{"key": k, **_accuracy([r for r in req.rows if r.key == k])} for k in keys]}


# ---- Drivers ----

_TOKEN = re.compile(r"\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(.))")


class FormulaError(ValueError):
    pass


def _tokens(formula: str) -> list[tuple[str, str]]:
    found = []
    for number, name, symbol in _TOKEN.findall(formula.strip()):
        if number:
            found.append(("number", number))
        elif name:
            found.append(("name", name.upper()))
        elif symbol in tuple("+-*/()"):
            found.append(("symbol", symbol))
        elif symbol.strip():
            raise FormulaError(f"Unexpected character {symbol!r}.")
    if not found:
        raise FormulaError("The formula is empty.")
    return found


class _Parser:
    """Recursive descent over + - * / and brackets, so a formula can only ever do arithmetic on named assumptions."""

    def __init__(self, tokens: list[tuple[str, str]], values: dict[str, Decimal] | None):
        self.tokens = tokens
        self.values = values
        self.at = 0
        self.names: list[str] = []

    def peek(self) -> str | None:
        return self.tokens[self.at][1] if self.at < len(self.tokens) and self.tokens[self.at][0] == "symbol" else None

    def expression(self) -> Decimal:
        value = self.term()
        while self.peek() in ("+", "-"):
            sign = self.peek()
            self.at += 1
            right = self.term()
            value = value + right if sign == "+" else value - right
        return value

    def term(self) -> Decimal:
        value = self.factor()
        while self.peek() in ("*", "/"):
            sign = self.peek()
            self.at += 1
            right = self.factor()
            if sign == "*":
                value = value * right
            elif self.values is None:
                pass
            elif right == ZERO:
                raise FormulaError("The formula divides by zero.")
            else:
                value = value / right
        return value

    def factor(self) -> Decimal:
        if self.peek() in ("-", "+"):
            sign = self.peek()
            self.at += 1
            value = self.factor()
            return -value if sign == "-" else value
        if self.peek() == "(":
            self.at += 1
            value = self.expression()
            if self.peek() != ")":
                raise FormulaError("A bracket is not closed.")
            self.at += 1
            return value
        if self.at >= len(self.tokens) or self.tokens[self.at][0] == "symbol":
            raise FormulaError("The formula is incomplete.")
        kind, text = self.tokens[self.at]
        self.at += 1
        if kind == "number":
            return Decimal(text)
        self.names.append(text)
        if self.values is None:
            return ZERO
        if text not in self.values:
            raise FormulaError(f"{text} is not an assumption in this version.")
        return self.values[text]


def _parse(formula: str, values: dict[str, Decimal] | None) -> tuple[Decimal, list[str]]:
    parser = _Parser(_tokens(formula), values)
    result = parser.expression()
    if parser.at != len(parser.tokens):
        raise FormulaError("The formula has something left over at the end.")
    return result, parser.names


def _substitute(formula: str, values: dict[str, Decimal]) -> str:
    parts = []
    for kind, text in _tokens(formula):
        parts.append(fmt(values[text].normalize() + ZERO) if kind == "name" else text)
    return " ".join(parts)


class FormulaRequest(BaseModel):
    formula: str


@router.post("/v1/planning/formula")
def formula_check(req: FormulaRequest) -> dict:
    try:
        _, names = _parse(req.formula, None)
    except FormulaError as error:
        return {"valid": False, "error": str(error), "names": []}
    return {"valid": True, "error": None, "names": list(dict.fromkeys(names))}


class Assumption(BaseModel):
    code: str
    value: Amount
    by_period: dict[str, Amount] = {}


class Driver(BaseModel):
    id: str
    formula: str


class DriversRequest(BaseModel):
    periods: list[str]
    minor_units: int
    assumptions: list[Assumption]
    drivers: list[Driver]


@router.post("/v1/planning/drivers")
def drivers(req: DriversRequest) -> dict:
    """Evaluates each driver for each month and keeps the working, so every figure can be traced to its assumptions."""
    lines = []
    errors = []
    for driver in req.drivers:
        for period in req.periods:
            values = {a.code.upper(): a.by_period.get(period, a.value) for a in req.assumptions}
            try:
                result, _ = _parse(driver.formula, values)
            except FormulaError as error:
                errors.append({"driver_id": driver.id, "period": period, "message": str(error)})
                continue
            rounded = quantize(result, req.minor_units)
            lines.append({
                "driver_id": driver.id, "period": period, "amount": to_storage(rounded),
                "trace": f"{' '.join(t for _, t in _tokens(driver.formula))} = {_substitute(driver.formula, values)} = {fmt(rounded)}",
            })
    return {"lines": lines, "errors": errors, "valid": not errors}


# ---- Scenarios ----


class ScenarioCell(BaseModel):
    group: str
    amount: Amount
    net_sign: int
    adjustments: list[Amount] = []


class ScenarioColumn(BaseModel):
    id: str
    cells: list[ScenarioCell]


class ScenarioRequest(BaseModel):
    minor_units: int
    groups: list[str]
    base: ScenarioColumn
    scenarios: list[ScenarioColumn]


def _scenario_totals(column: ScenarioColumn, groups: list[str], places: int) -> tuple[dict[str, Decimal], Decimal]:
    totals = {g: ZERO for g in groups}
    net = ZERO
    for cell in column.cells:
        value = cell.amount
        for percent in cell.adjustments:
            value = value * (1 + percent / 100)
        value = quantize(value, places)
        totals[cell.group] = totals.get(cell.group, ZERO) + value
        net += value * cell.net_sign
    return totals, net


@router.post("/v1/planning/scenario-compare")
def scenario_compare(req: ScenarioRequest) -> dict:
    """Each scenario is the base version with percentages compounded per cell, then compared with the base."""
    base, base_net = _scenario_totals(req.base, req.groups, req.minor_units)

    def column(col: ScenarioColumn) -> dict:
        totals, net = _scenario_totals(col, req.groups, req.minor_units)
        return {
            "id": col.id,
            "groups": [{
                "group": g, "amount": to_storage(totals.get(g, ZERO)), "change": to_storage(totals.get(g, ZERO) - base.get(g, ZERO)),
                "change_percent": fmt(pct_change(totals.get(g, ZERO), base.get(g, ZERO))),
            } for g in req.groups],
            "net_result": to_storage(net), "net_change": to_storage(net - base_net), "net_change_percent": fmt(pct_change(net, base_net)),
        }

    return {"base": column(req.base), "scenarios": [column(c) for c in req.scenarios]}


# ---- Profit measures for actuals, budgets and forecasts ----

# The measures FP&A compares, with whether a higher actual than plan is good.
MEASURES = (("revenue", True), ("gross_profit", True), ("operating_expenses", False), ("ebitda", True), ("net_income", True))


class MeasureRow(BaseModel):
    series: str
    bucket: str
    section: str
    amount: Amount  # in the account's natural direction, as plan lines and natural actuals are
    key: str = ""  # the account, for the largest differences


class MeasuresRequest(BaseModel):
    series: list[str]
    buckets: list[str]
    rows: list[MeasureRow]
    actual: str | None = None
    plan: str | None = None
    compare: list[str] | None = None  # buckets the comparison covers, such as this month or the year to date; all when None
    driver_count: int = 0
    # Series complete up to and including a bucket, where a bucket with no rows means zero rather than no figures:
    # actuals from posted journals are, since a month with no postings had no activity. A budget is not.
    complete_through: dict[str, str] = {}


# Sections where more than planned is good; for every other section (costs, tax) less is good.
HIGHER_IS_GOOD = {"REVENUE", "OTHER_INCOME"}


def _profit(rows: list[MeasureRow]) -> dict[str, Decimal]:
    totals: dict[str, Decimal] = {}
    for row in rows:
        totals[row.section] = totals.get(row.section, ZERO) + row.amount
    return {**profit_measures(totals), "operating_expenses": totals.get("OPEX", ZERO)}


@router.post("/v1/planning/measures")
def measures(req: MeasuresRequest) -> dict:
    """
    Revenue, gross profit, operating expenses, EBITDA and net income for each series (such as actuals, a budget and a
    forecast) in each bucket and in total, by the same section rules as the income statement. With an actual and a plan
    series named, also each measure's variance: actual less plan, as a percentage of plan, and whether it is favourable.
    """
    names = [m for m, _ in MEASURES]
    out = lambda values: {k: to_storage(values[k]) for k in names}  # noqa: E731
    present = {(r.series, r.bucket) for r in req.rows} | {(s, b) for s, last in req.complete_through.items() for b in req.buckets if b <= last}
    buckets = [{
        "bucket": b,
        # A series with no rows in a bucket has no figures there, which is not the same as zero.
        "series": {s: out(_profit([r for r in req.rows if r.series == s and r.bucket == b])) if (s, b) in present else None for s in req.series},
    } for b in req.buckets]
    totals = {s: _profit([r for r in req.rows if r.series == s]) for s in req.series}
    comparison: list[dict] = []
    drivers: list[dict] = []
    compared: set[str] = set()
    if req.actual and req.plan:
        # Only buckets with both actuals and plan are compared, so a part year never reads as a saving.
        compared = {b for s, b in present if s == req.actual} & {b for s, b in present if s == req.plan}
        if req.compare is not None:
            compared &= set(req.compare)
        actual = _profit([r for r in req.rows if r.series == req.actual and r.bucket in compared])
        plan = _profit([r for r in req.rows if r.series == req.plan and r.bucket in compared])
        for key, higher_is_good in MEASURES:
            variance = actual[key] - plan[key]
            comparison.append({
                "measure": key, "actual": to_storage(actual[key]), "plan": to_storage(plan[key]), "variance": to_storage(variance),
                "variance_percent": fmt(pct_change(actual[key], plan[key])),
                "favourable": None if variance == ZERO else (variance > ZERO) == higher_is_good,
            })
        if req.driver_count:
            # The accounts that differ most from plan over the compared buckets, by size of the difference.
            by_key: dict[str, dict] = {}
            for r in req.rows:
                if not r.key or r.bucket not in compared or r.series not in (req.actual, req.plan):
                    continue
                entry = by_key.setdefault(r.key, {"section": r.section, "actual": ZERO, "plan": ZERO})
                entry["actual" if r.series == req.actual else "plan"] += r.amount
            ranked = sorted(by_key.items(), key=lambda kv: abs(kv[1]["actual"] - kv[1]["plan"]), reverse=True)
            for key, e in ranked[:req.driver_count]:
                variance = e["actual"] - e["plan"]
                if variance == ZERO:
                    break
                drivers.append({
                    "key": key, "section": e["section"], "actual": to_storage(e["actual"]), "plan": to_storage(e["plan"]), "variance": to_storage(variance),
                    "variance_percent": fmt(pct_change(e["actual"], e["plan"])),
                    "favourable": (variance > ZERO) == (e["section"] in HIGHER_IS_GOOD),
                })
    return {"buckets": buckets, "totals": {s: out(v) for s, v in totals.items()}, "comparison": comparison, "drivers": drivers, "compared_buckets": sorted(compared)}


_ONE = Decimal(1)
_HUNDRED = Decimal(100)


class FlexedLineInput(BaseModel):
    key: str
    label: str
    prior_actual: Amount
    actual: Amount
    budget_growth: Amount | None = None
    explicit_budget: Amount | None = None
    cost_behavior: str = "FIXED"  # "REVENUE" | "VARIABLE" | "FIXED"


class FlexedBridgeRequest(BaseModel):
    lines: list[FlexedLineInput]


@router.post("/v1/planning/fpa/flexed-bridge")
def flexed_bridge(req: FlexedBridgeRequest) -> dict:
    """Flexed Budget & 4-Step EBITDA Variance Bridge (F03)."""
    rev_line = next((x for x in req.lines if x.cost_behavior == "REVENUE"), None)
    if rev_line is None:
        return {"valid": False, "reason": "A REVENUE line is required for flexed budgeting."}
    rev_budget = rev_line.explicit_budget if rev_line.explicit_budget is not None else rev_line.prior_actual * (_ONE + (rev_line.budget_growth or ZERO))
    rev_actual = rev_line.actual
    if rev_budget <= ZERO:
        return {"valid": False, "reason": "Budget revenue must be positive to compute flexed variable costs and bridge."}

    var_lines = [x for x in req.lines if x.cost_behavior == "VARIABLE"]
    fix_lines = [x for x in req.lines if x.cost_behavior == "FIXED"]

    rows = []
    bud_var_total = act_var_total = flex_var_total = ZERO
    bud_fix_total = act_fix_total = flex_fix_total = ZERO

    def _row_dict(x: FlexedLineInput, bud: Decimal, flex: Decimal) -> dict:
        act = x.actual
        var_vs_bud = act - bud
        var_vs_flex = act - flex
        favourable = (var_vs_bud >= ZERO) if x.cost_behavior == "REVENUE" else (var_vs_bud <= ZERO)
        return {
            "key": x.key, "label": x.label, "cost_behavior": x.cost_behavior,
            "prior_actual": to_storage(x.prior_actual), "budget": to_storage(bud),
            "actual": to_storage(act), "variance": to_storage(var_vs_bud),
            "variance_pct": format(quantize(var_vs_bud / bud * _HUNDRED, 2), "f") if bud != ZERO else None,
            "flexed_budget": to_storage(flex), "flexed_variance": to_storage(var_vs_flex),
            "status": "Favourable" if favourable else "Adverse",
        }

    rows.append(_row_dict(rev_line, rev_budget, rev_actual))
    for x in var_lines:
        bud = x.explicit_budget if x.explicit_budget is not None else x.prior_actual * (_ONE + (x.budget_growth or ZERO))
        flex = bud * (rev_actual / rev_budget)
        bud_var_total += bud
        act_var_total += x.actual
        flex_var_total += flex
        rows.append(_row_dict(x, bud, flex))

    bud_gp = rev_budget - bud_var_total
    act_gp = rev_actual - act_var_total
    flex_gp = rev_actual - flex_var_total
    rows.append({
        "key": "gross_profit", "label": "Gross profit", "cost_behavior": "SUBTOTAL",
        "prior_actual": None, "budget": to_storage(bud_gp), "actual": to_storage(act_gp),
        "variance": to_storage(act_gp - bud_gp),
        "variance_pct": format(quantize((act_gp - bud_gp) / bud_gp * _HUNDRED, 2), "f") if bud_gp != ZERO else None,
        "flexed_budget": to_storage(flex_gp), "flexed_variance": to_storage(act_gp - flex_gp),
        "status": "Favourable" if act_gp >= bud_gp else "Adverse",
    })

    for x in fix_lines:
        bud = x.explicit_budget if x.explicit_budget is not None else x.prior_actual * (_ONE + (x.budget_growth or ZERO))
        flex = bud
        bud_fix_total += bud
        act_fix_total += x.actual
        flex_fix_total += flex
        rows.append(_row_dict(x, bud, flex))

    bud_ebitda = bud_gp - bud_fix_total
    act_ebitda = act_gp - act_fix_total
    flex_ebitda = flex_gp - flex_fix_total
    rows.append({
        "key": "ebitda", "label": "EBITDA", "cost_behavior": "TOTAL",
        "prior_actual": None, "budget": to_storage(bud_ebitda), "actual": to_storage(act_ebitda),
        "variance": to_storage(act_ebitda - bud_ebitda),
        "variance_pct": format(quantize((act_ebitda - bud_ebitda) / bud_ebitda * _HUNDRED, 2), "f") if bud_ebitda != ZERO else None,
        "flexed_budget": to_storage(flex_ebitda), "flexed_variance": to_storage(act_ebitda - flex_ebitda),
        "status": "Favourable" if act_ebitda >= bud_ebitda else "Adverse",
    })

    bud_gm = _ONE - bud_var_total / rev_budget
    volume_var = (rev_actual - rev_budget) * bud_gm
    cogs_eff_var = flex_var_total - act_var_total
    opex_spend_var = bud_fix_total - act_fix_total
    reconciled_ebitda = bud_ebitda + volume_var + cogs_eff_var + opex_spend_var
    diff_ebitda = reconciled_ebitda - act_ebitda
    return {
        "valid": True,
        "rows": rows,
        "ebitda_bridge": {
            "budget_ebitda": to_storage(bud_ebitda),
            "volume_variance": to_storage(volume_var),
            "cogs_efficiency_variance": to_storage(cogs_eff_var),
            "opex_spending_variance": to_storage(opex_spend_var),
            "actual_ebitda": to_storage(reconciled_ebitda),
            "check_vs_actual": to_storage(ZERO if abs(diff_ebitda) < Decimal("0.00005") else diff_ebitda),
        },
    }


class AFNGrowthRequest(BaseModel):
    net_income: Amount
    equity: Amount
    total_assets: Amount
    short_term_investments: Amount = ZERO
    payables: Amount = ZERO
    revenue_s0: Amount
    # Next year's revenue; left out, it is base revenue grown at planned_growth.
    revenue_s1: Amount | None = None
    net_margin_s1: Amount | None = None
    # The company's dividend payout ratio; required, never assumed.
    payout_ratio: Amount
    planned_growth: Amount
    target_horizon_revenue: Amount | None = None
    forecast_horizon_revenue: Amount | None = None
    horizon_years: int = 5


@router.post("/v1/planning/fpa/afn-growth")
def afn_growth(req: AFNGrowthRequest) -> dict:
    """Sustainable Growth (SGR), Internal Growth (IGR) & Additional Funds Needed (F10)."""
    if req.equity <= ZERO or req.total_assets <= ZERO or req.revenue_s0 <= ZERO:
        return {"valid": False, "reason": "Equity, total assets, and base revenue must be positive."}
    if req.revenue_s1 is None:
        req.revenue_s1 = req.revenue_s0 * (_ONE + req.planned_growth)
    roe = req.net_income / req.equity
    roa = req.net_income / req.total_assets
    b = _ONE - req.payout_ratio
    sgr_denom = _ONE - roe * b
    igr_denom = _ONE - roa * b
    sgr = (roe * b / sgr_denom) if sgr_denom > ZERO else None
    igr = (roa * b / igr_denom) if igr_denom > ZERO else None

    a_star = req.total_assets - req.short_term_investments
    l_star = req.payables
    delta_s = req.revenue_s1 - req.revenue_s0
    margin = req.net_margin_s1 if req.net_margin_s1 is not None else (req.net_income / req.revenue_s0)
    afn = (a_star / req.revenue_s0) * delta_s - (l_star / req.revenue_s0) * delta_s - margin * req.revenue_s1 * b

    target_gap = None
    if req.target_horizon_revenue and req.target_horizon_revenue > ZERO and req.forecast_horizon_revenue and req.forecast_horizon_revenue > ZERO and req.horizon_years > 0:
        n = Decimal(req.horizon_years)
        req_cagr = (req.target_horizon_revenue / req.revenue_s0) ** (_ONE / n) - _ONE
        fc_cagr = (req.forecast_horizon_revenue / req.revenue_s0) ** (_ONE / n) - _ONE
        target_gap = {
            "required_cagr_pct": format(quantize(req_cagr * _HUNDRED, 2), "f"),
            "forecast_cagr_pct": format(quantize(fc_cagr * _HUNDRED, 2), "f"),
            "gap_to_target": to_storage(req.forecast_horizon_revenue - req.target_horizon_revenue),
            "on_track": fc_cagr >= req_cagr,
        }

    return {
        "valid": True,
        "roe_pct": format(quantize(roe * _HUNDRED, 2), "f"),
        "roa_pct": format(quantize(roa * _HUNDRED, 2), "f"),
        "retention_ratio": format(quantize(b, 4), "f"),
        "sgr_pct": format(quantize(sgr * _HUNDRED, 2), "f") if sgr is not None else None,
        "igr_pct": format(quantize(igr * _HUNDRED, 2), "f") if igr is not None else None,
        "within_sgr": (req.planned_growth <= sgr) if sgr is not None else None,
        "spontaneous_assets": to_storage(a_star),
        "spontaneous_liabilities": to_storage(l_star),
        "afn": to_storage(afn),
        "financing_status": "External funding needed" if afn > ZERO else "Self-funded (surplus)",
        "target_gap": target_gap,
    }


class ScenarioDrivers(BaseModel):
    rev_growth_y1: Amount
    growth_fade: Amount = ZERO
    gross_margin: Amount
    sm_pct: Amount
    rd_pct: Amount
    ga_pct: Amount
    capex_pct: Amount
    dso: Amount
    dio: Amount
    dpo: Amount
    interest_rate: Amount


class ScenarioShock(BaseModel):
    """A rule from plan_scenario_shocks: how a scenario moves one driver from the base case."""
    scenario: str
    driver: str
    method: str  # ADD (a fraction or days added) or MULTIPLY
    value: Amount
    floor: Amount | None = None
    cap: Amount | None = None


class ScenarioSuiteRequest(BaseModel):
    base_year_label: str = "Actual"
    base_revenue: Amount
    base_depreciable_ppe: Amount
    base_land: Amount = ZERO
    base_total_debt: Amount
    base_cash: Amount
    base_sti: Amount = ZERO
    base_ar: Amount
    base_inventory: Amount
    base_ap: Amount
    base_retained_earnings: Amount
    base_share_capital: Amount
    terminal_growth: Amount
    depreciation_rate: Amount
    tax_rate: Amount
    payout_ratio: Amount = ZERO
    scheduled_debt_repayment: Amount = ZERO
    shares_outstanding: Amount | None = None
    days_in_year: int = 365
    horizon_years: int = 5
    active_scenario: str = "BASE"
    # The base case's drivers, the configured shocks that build the other scenarios from it, and any values the user
    # entered for a scenario (which win over its shocks).
    scenarios: dict[str, ScenarioDrivers]
    shocks: list[ScenarioShock] = []
    overrides: dict[str, dict[str, Amount]] = {}
    # Sensitivity design, from platform settings: tornado move (percent of each driver) and the 2-D grid's axes.
    # Absent: no tornado or grid is produced (callers that need only the projection leave them out).
    tornado_shift_pct: Amount | None = None
    grid_growth_pct: list[Amount] = []
    grid_margin_steps_pp: list[Amount] = []


class BaseDriversRequest(BaseModel):
    # The engine's measures for the twelve months to the period end (see /v1/analysis/measures).
    measures: dict[str, Amount | None]
    # The company's assumptions (entity_financial_assumptions), fractions as stored.
    assumptions: dict[str, Amount | None]
    # Days in the measured range, used unless the company set days_in_year.
    range_days: int
    # Values the user entered for the base case, which win over what the ledger implies.
    overrides: dict[str, Amount] = {}


@router.post("/v1/planning/fpa/base")
def base_drivers(req: BaseDriversRequest) -> dict:
    """The forecast's base year from the ledger and the company's assumptions. Every input that is missing is named; none
    is replaced by zero, one or a percentage. Zero is used only where the ledger itself says zero (no debt, no stock)."""
    m, a, o = req.measures, req.assumptions, req.overrides
    missing: list[str] = []

    def need(source: dict, key: str, label: str | None = None) -> Decimal | None:
        if source.get(key) is None:
            missing.append(label or key)
        return source.get(key)

    keys = ("revenue", "gross_profit", "cogs", "opex", "depreciation", "tax", "profit_before_tax", "finance_cost", "receivables",
            "inventory", "payables", "cash", "short_term_investments", "total_debt", "total_equity", "share_capital", "land",
            "depreciable_non_current_assets", "sales_marketing_expense", "research_development_expense")
    v = {k: need(m, k) for k in keys}
    g1 = o.get("rev_growth_y1", a.get("revenue_growth_y1"))
    fade = o.get("growth_fade", a.get("growth_fade_pp"))
    capex = o.get("capex_pct", a.get("capex_pct_revenue"))
    for key, value in (("revenue_growth_y1", g1), ("growth_fade_pp", fade), ("capex_pct_revenue", capex),
                       ("terminal_growth_rate", a.get("terminal_growth_rate")), ("dividend_payout_ratio", a.get("dividend_payout_ratio"))):
        if value is None:
            missing.append(key)
    if missing:
        return {"valid": False, "status": "INCOMPLETE", "missing_assumptions": missing}
    rev = v["revenue"]
    if rev <= ZERO:
        return {"valid": False, "status": "INCOMPLETE", "missing_assumptions": ["revenue above zero"]}
    # The convention (365/360) stands in only for a full-year range; a month's revenue is measured over its own days,
    # or DSO/DIO/DPO come out ~12x too high.
    days = Decimal(int(a["days_in_year"])) if a.get("days_in_year") is not None and req.range_days >= 360 else Decimal(req.range_days)

    def days_of(balance: Decimal, cost: Decimal, label: str) -> Decimal | None:
        if balance == ZERO:
            return ZERO
        if cost <= ZERO:
            missing.append(label)
            return None
        return balance / cost * days

    dio = days_of(v["inventory"], v["cogs"], "cost of sales above zero (for inventory days)")
    dpo = days_of(v["payables"], v["cogs"], "cost of sales above zero (for payable days)")
    if v["total_debt"] == ZERO:
        interest, repayment = ZERO, ZERO
    else:
        interest = v["finance_cost"] / v["total_debt"]
        repayment = a.get("scheduled_ltd_repayment")
        if repayment is None:
            missing.append("scheduled_ltd_repayment")
    tax = v["tax"] / v["profit_before_tax"] if v["profit_before_tax"] > ZERO else None
    if tax is None:
        missing.append("effective tax rate (profit before tax is not above zero)")
    dep_rate = a.get("forecast_da_rate")
    if dep_rate is None:
        if v["depreciable_non_current_assets"] > ZERO:
            dep_rate = v["depreciation"] / v["depreciable_non_current_assets"]
        else:
            missing.append("forecast_da_rate")
    if missing:
        return {"valid": False, "status": "INCOMPLETE", "missing_assumptions": missing}

    general = v["opex"] - v["sales_marketing_expense"] - v["research_development_expense"]
    drivers = {
        "rev_growth_y1": g1, "growth_fade": fade, "gross_margin": v["gross_profit"] / rev,
        "sm_pct": v["sales_marketing_expense"] / rev, "rd_pct": v["research_development_expense"] / rev, "ga_pct": general / rev,
        "capex_pct": capex, "dso": v["receivables"] / rev * days, "dio": dio, "dpo": dpo, "interest_rate": interest,
    }
    drivers.update({k: val for k, val in o.items() if k in drivers})
    base = {
        "base_revenue": rev, "base_depreciable_ppe": v["depreciable_non_current_assets"], "base_land": v["land"],
        "base_total_debt": v["total_debt"], "base_cash": v["cash"], "base_sti": v["short_term_investments"], "base_ar": v["receivables"],
        "base_inventory": v["inventory"], "base_ap": v["payables"], "base_share_capital": v["share_capital"],
        "base_retained_earnings": v["total_equity"] - v["share_capital"],
        "terminal_growth": a["terminal_growth_rate"], "depreciation_rate": dep_rate, "tax_rate": tax,
        "payout_ratio": a["dividend_payout_ratio"], "scheduled_debt_repayment": repayment,
    }
    as_text = lambda d: {k: format(x, "f") for k, x in d.items()}  # noqa: E731
    return {"valid": True, "drivers": as_text(drivers), "base": as_text(base), "days_in_year": int(days)}


@router.post("/v1/planning/fpa/scenario-suite")
def scenario_suite(req: ScenarioSuiteRequest) -> dict:
    """Integrated three-statement forecast (F05) over the requested horizon, the configured scenarios, a 2-D grid and a
    tornado (F11) whose steps come from the request."""
    if req.base_revenue <= ZERO or not req.scenarios:
        return {"valid": False, "reason": "Positive base revenue and at least one scenario are required."}
    # Every scenario named by a rule or an override, other than the base, starts from the base drivers, takes its
    # rules (each clamped to its floor and cap) and then the values the user entered.
    base_key = next(iter(req.scenarios))
    base_drivers = req.scenarios[base_key].model_dump()
    for code in sorted(({s.scenario for s in req.shocks} | set(req.overrides)) - {base_key}):
        values = dict(base_drivers)
        for s in (x for x in req.shocks if x.scenario == code):
            if s.driver not in values:
                continue
            moved = values[s.driver] + s.value if s.method == "ADD" else values[s.driver] * s.value
            if s.floor is not None:
                moved = max(moved, s.floor)
            if s.cap is not None:
                moved = min(moved, s.cap)
            values[s.driver] = moved
        values.update({k: v for k, v in req.overrides.get(code, {}).items() if k in values})
        req.scenarios[code] = ScenarioDrivers(**{k: format(v, "f") for k, v in values.items()})
    active_key = req.active_scenario if req.active_scenario in req.scenarios else next(iter(req.scenarios))
    drv = req.scenarios[active_key]
    days = Decimal(req.days_in_year if req.days_in_year > 0 else 365)

    projection = []
    prev_rev = req.base_revenue
    prev_g = drv.rev_growth_y1
    prev_dep_ppe = req.base_depreciable_ppe
    prev_debt = req.base_total_debt
    prev_cash = req.base_cash
    prev_ar = req.base_ar
    prev_inv = req.base_inventory
    prev_ap = req.base_ap
    prev_re = req.base_retained_earnings

    for yr in range(1, max(1, req.horizon_years) + 1):
        g = drv.rev_growth_y1 if yr == 1 else max(req.terminal_growth, prev_g - drv.growth_fade)
        rev = prev_rev * (_ONE + g)
        cogs = rev * (_ONE - drv.gross_margin)
        gp = rev - cogs
        sm = rev * drv.sm_pct
        rd = rev * drv.rd_pct
        ga = rev * drv.ga_pct
        opex = sm + rd + ga
        ebitda = gp - opex
        da = prev_dep_ppe * req.depreciation_rate
        ebit = ebitda - da
        interest = prev_debt * drv.interest_rate
        pbt = ebit - interest
        tax = max(ZERO, pbt) * req.tax_rate
        ni = pbt - tax

        ar = rev * drv.dso / days
        inv = cogs * drv.dio / days
        ap = cogs * drv.dpo / days
        delta_wc = (ar - prev_ar) + (inv - prev_inv) - (ap - prev_ap)
        capex = rev * drv.capex_pct
        cfo = ni + da - delta_wc
        debt_repay = min(prev_debt, req.scheduled_debt_repayment)
        dividends = max(ZERO, ni) * req.payout_ratio
        closing_cash = prev_cash + cfo - capex - debt_repay - dividends
        closing_dep_ppe = prev_dep_ppe + capex - da
        closing_debt = prev_debt - debt_repay
        closing_re = prev_re + ni - dividends
        closing_eq = closing_re + req.base_share_capital
        total_assets = closing_cash + req.base_sti + ar + inv + closing_dep_ppe + req.base_land
        roe = ni / closing_eq if closing_eq > ZERO else None

        projection.append({
            "year_index": yr,
            "revenue_growth_pct": format(quantize(g * _HUNDRED, 2), "f"),
            "revenue": to_storage(rev), "cogs": to_storage(cogs), "gross_profit": to_storage(gp),
            "sm": to_storage(sm), "rd": to_storage(rd), "ga": to_storage(ga), "opex": to_storage(opex),
            "ebitda": to_storage(ebitda), "depreciation": to_storage(da), "ebit": to_storage(ebit),
            "interest": to_storage(interest), "pbt": to_storage(pbt), "tax": to_storage(tax), "net_income": to_storage(ni),
            "ar": to_storage(ar), "inventory": to_storage(inv), "ap": to_storage(ap), "capex": to_storage(capex),
            "cfo": to_storage(cfo), "free_cash_flow": to_storage(cfo - capex), "closing_cash": to_storage(closing_cash),
            "closing_debt": to_storage(closing_debt), "closing_equity": to_storage(closing_eq),
            "total_assets": to_storage(total_assets),
            "ebitda_margin_pct": format(quantize(ebitda / rev * _HUNDRED, 2), "f"),
            "roe_pct": format(quantize(roe * _HUNDRED, 2), "f") if roe is not None else None,
        })
        prev_rev, prev_g, prev_dep_ppe, prev_debt, prev_cash = rev, g, closing_dep_ppe, closing_debt, closing_cash
        prev_ar, prev_inv, prev_ap, prev_re = ar, inv, ap, closing_re

    def _y1_summary(s: ScenarioDrivers) -> dict:
        r1 = req.base_revenue * (_ONE + s.rev_growth_y1)
        gp1 = r1 * s.gross_margin
        opx1 = r1 * (s.sm_pct + s.rd_pct + s.ga_pct)
        ebitda1 = gp1 - opx1
        da1 = req.base_depreciable_ppe * req.depreciation_rate
        int1 = req.base_total_debt * s.interest_rate
        pbt1 = ebitda1 - da1 - int1
        ni1 = pbt1 - max(ZERO, pbt1) * req.tax_rate
        eps1 = ni1 / req.shares_outstanding if req.shares_outstanding and req.shares_outstanding > ZERO else None
        return {
            "revenue": to_storage(r1), "gross_profit": to_storage(gp1), "opex": to_storage(opx1),
            "ebitda": to_storage(ebitda1), "depreciation": to_storage(da1), "interest": to_storage(int1),
            "net_income": to_storage(ni1), "eps": format(quantize(eps1, 4), "f") if eps1 is not None else None,
            "ebitda_margin_pct": format(quantize(ebitda1 / r1 * _HUNDRED, 2), "f"),
        }

    scenario_y1 = {k: _y1_summary(v) for k, v in req.scenarios.items()}

    # Tornado ±10% on Year-1 Net Income for active scenario
    def _ni_calc(g=drv.rev_growth_y1, gm=drv.gross_margin, sm=drv.sm_pct, rd=drv.rd_pct, ga=drv.ga_pct, ir=drv.interest_rate) -> Decimal:
        r1 = req.base_revenue * (_ONE + g)
        ebitda1 = r1 * (gm - sm - rd - ga)
        da1 = req.base_depreciable_ppe * req.depreciation_rate
        int1 = req.base_total_debt * ir
        pbt1 = ebitda1 - da1 - int1
        return pbt1 - max(ZERO, pbt1) * req.tax_rate

    base_ni = _ni_calc()
    tornado_defs = [
        ("rev_growth_y1", "Revenue growth", lambda f: _ni_calc(g=drv.rev_growth_y1 * f)),
        ("gross_margin", "Gross margin", lambda f: _ni_calc(gm=drv.gross_margin * f)),
        ("sm_pct", "S&M %", lambda f: _ni_calc(sm=drv.sm_pct * f)),
        ("rd_pct", "R&D %", lambda f: _ni_calc(rd=drv.rd_pct * f)),
        ("ga_pct", "G&A %", lambda f: _ni_calc(ga=drv.ga_pct * f)),
        ("interest_rate", "Interest rate", lambda f: _ni_calc(ir=drv.interest_rate * f)),
    ]
    tornado = []
    for k, label, fn in (tornado_defs if req.tornado_shift_pct is not None else []):
        low_ni = fn(_ONE - req.tornado_shift_pct / _HUNDRED)
        high_ni = fn(_ONE + req.tornado_shift_pct / _HUNDRED)
        tornado.append({
            "driver": k, "label": label,
            "low_ni": to_storage(low_ni), "high_ni": to_storage(high_ni),
            "low_delta": to_storage(low_ni - base_ni), "high_delta": to_storage(high_ni - base_ni),
            "swing": to_storage(abs(high_ni - low_ni)),
        })
    tornado.sort(key=lambda r: Decimal(r["swing"]), reverse=True)

    # 2D Grid: Revenue Growth (0%..40% step 10%) vs Gross Margin (base_gm -4pp..+4pp step 2pp) on Year-1 EBITDA
    g_axis = [g / _HUNDRED for g in req.grid_growth_pct]
    gm_center = quantize(drv.gross_margin, 2)
    gm_axis = [gm_center + d / _HUNDRED for d in req.grid_margin_steps_pp]
    opex_pct = drv.sm_pct + drv.rd_pct + drv.ga_pct
    grid_2d = {
        "growth_axis_pct": [format(g * _HUNDRED, "f") for g in g_axis],
        "margin_axis_pct": [format(gm * _HUNDRED, "f") for gm in gm_axis],
        "rows": [[to_storage(req.base_revenue * (_ONE + g) * (gm - opex_pct)) for gm in gm_axis] for g in g_axis],
    }

    return {
        "valid": True,
        "active_scenario": active_key,
        "projection": projection,
        "scenario_y1_comparison": scenario_y1,
        "tornado_base_ni": to_storage(base_ni),
        "tornado": tornado,
        "grid_2d_ebitda": grid_2d,
    }
