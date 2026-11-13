"""Financial analysis scores: Altman Z variants, Piotroski F, Beneish M, quality of earnings and compound growth.

Coefficients, intercepts, zone cut-offs, labels and sources arrive with each request from the database; this module holds
only the formula behind each component key. An input the ledger cannot supply makes that component unavailable with the
exact requirement named, and a score with any unavailable component is reported incomplete, never computed with a default.
"""
from collections.abc import Callable
from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize
from ..statements import accumulated_results, signed
from .treasury import RangeData, Row, _context

router = APIRouter()
PLACES = 4
HUNDRED = Decimal(100)

RE_REQUIRED = "A retained earnings account: map the RETAINED_EARNINGS control account (Masters, Control accounts)"
PPE_REQUIRED = "Property, plant and equipment accounts: set up fixed asset classes naming their cost and accumulated depreciation accounts"
MVE_REQUIRED = "The market value of equity (share price × shares outstanding), which the ledger does not record"


class Missing(Exception):
    """An input a component needs is not available; the message names exactly what is needed."""

    def __init__(self, requirement: str):
        super().__init__(requirement)
        self.requirement = requirement


class ScoreModel(BaseModel):
    code: str
    family: str
    label: str
    method: str
    intercept: Amount = ZERO
    higher_is_better: bool | None = None
    years_required: int = 1
    applicability: str = ""
    source: str = ""
    sort_order: int = 0


class ScoreComponent(BaseModel):
    model_code: str
    component_key: str
    label: str
    formula: str = ""
    coefficient: Amount | None = None
    unit_code: str = "TIMES"
    sort_order: int = 0


class ScoreZone(BaseModel):
    model_code: str
    zone_code: str
    label: str
    lower_bound: Amount | None = None
    lower_inclusive: bool = True
    tone: str
    description: str = ""
    sort_order: int = 0


class ScoresRequest(BaseModel):
    models: list[ScoreModel]
    components: list[ScoreComponent]
    zones: list[ScoreZone] = []
    years: list[RangeData]  # newest first: years[0] is the current twelve months, years[1] the twelve months before
    history_start: str | None = None  # date of the first posted journal, None when nothing is posted
    retained_earnings_accounts: list[str] = []
    ppe_accounts: list[str] = []
    land_accounts: list[str] = []
    rd_accounts: list[str] = []
    share_price: Amount | None = None
    shares_outstanding: Amount | None = None
    convention: str = "strict"  # "strict" | "workbook"
    allow_closing_assets_fallback: bool = False
    primary_model: str | None = None


def _fmt(value: Decimal | None) -> str | None:
    return None if value is None else format(quantize(value, PLACES), "f")


class Year:
    """One twelve-month range, with the coverage checks that decide which of its figures can be used."""

    def __init__(self, data: RangeData, req: ScoresRequest):
        self.data = data
        self.start, self.end = data.start, data.end
        self.ctx = _context(data)
        self.history = req.history_start
        self.flows_ok = self.history is not None and self.history <= data.start
        self.closing_ok = self.history is not None and self.history <= data.end
        self.opening_ok = data.has_opening
        self.re_ids = set(req.retained_earnings_accounts)
        self.ppe_ids = set(req.ppe_accounts)
        self.land_ids = set(req.land_accounts)
        self.rd_ids = set(req.rd_accounts)
        self.share_price = req.share_price
        self.shares_outstanding = req.shares_outstanding
        self.convention = req.convention if req.convention in ("strict", "workbook") else "strict"
        self.allow_closing_assets_fallback = req.allow_closing_assets_fallback or (self.convention == "workbook")

    @property
    def span(self) -> str:
        return f"{self.start} to {self.end}"

    def _no_history(self) -> str:
        return "Posted journals: nothing is posted for this company yet"

    def flow(self, key: str) -> Decimal:
        if self.history is None:
            raise Missing(self._no_history())
        if not self.flows_ok:
            raise Missing(f"A full year of postings for {self.span}; the ledger starts on {self.history}")
        return self.ctx["flows"][key]

    def closing(self, key: str) -> Decimal:
        if self.history is None:
            raise Missing(self._no_history())
        if not self.closing_ok:
            raise Missing(f"Balances at {self.end}; the ledger starts on {self.history}")
        return self._position(self.data.closing, self.ctx["positions"], key)

    def opening(self, key: str) -> Decimal:
        if not self.opening_ok:
            before = (date.fromisoformat(self.start) - timedelta(days=1)).isoformat()
            raise Missing(f"Balances at {before}, the start of the year to {self.end}; nothing is posted before {self.start}")
        return self._position(self.data.opening, self.ctx["opening"], key)

    def _position(self, rows: list[Row], measures: dict[str, Decimal], key: str) -> Decimal:
        if key in measures:
            return measures[key]
        if key == "long_term_debt":
            return sum((signed(r) for r in rows if r.subtype == "LONG_TERM_DEBT"), ZERO)
        if key == "retained_earnings":
            if not self.re_ids:
                raise Missing(RE_REQUIRED)
            # The retained earnings account plus profit not yet closed into it.
            return sum((signed(r) for r in rows if r.account_id in self.re_ids), ZERO) + accumulated_results(rows)
        if key == "ppe":
            if not self.ppe_ids:
                raise Missing(PPE_REQUIRED)
            return sum((signed(r) for r in rows if r.account_id in self.ppe_ids), ZERO)
        if key == "depreciable_ppe":
            if not self.ppe_ids:
                raise Missing(PPE_REQUIRED)
            return sum((signed(r) for r in rows if r.account_id in self.ppe_ids and r.account_id not in self.land_ids), ZERO)
        raise KeyError(key)

    def piotroski_assets(self) -> tuple[Decimal, str]:
        if self.convention == "workbook":
            ta = _positive(self.closing("total_assets"), f"Total assets at {self.end}")
            return ta, f"Closing total assets at {self.end}"
        if self.opening_ok:
            ta0 = _positive(self.opening("total_assets"), f"Total assets at the start of {self.span}")
            return ta0, f"Opening total assets {self.span}"
        if self.allow_closing_assets_fallback:
            ta = _positive(self.closing("total_assets"), f"Closing total assets fallback {self.span}")
            return ta, f"Closing total assets fallback {self.span}"
        ta0 = _positive(self.opening("total_assets"), f"Total assets at the start of {self.span}")
        return ta0, f"Opening total assets {self.span}"

    def sga_flow(self) -> Decimal:
        if self.convention == "workbook" and self.rd_ids:
            self.flow("revenue")
            return sum((signed(r) for r in self.data.movements if r.statement == "PL" and r.section == "OPEX" and r.account_id not in self.rd_ids), ZERO)
        return self.flow("opex")

    def equity_issued(self) -> Decimal:
        self.flow("revenue")  # the same full-year coverage check as any flow
        if not self.re_ids:
            raise Missing(RE_REQUIRED)
        return sum(
            (signed(r) for r in self.data.movements if r.statement == "BS" and r.section == "EQUITY" and r.account_id not in self.re_ids), ZERO,
        )


def _prior(prior: Year | None) -> Year:
    if prior is None:
        raise Missing("A prior twelve-month period")
    return prior


def _div(numerator: Decimal, denominator: Decimal, what: str) -> Decimal:
    if denominator == ZERO:
        raise Missing(f"{what} is zero, so this ratio is undefined")
    return numerator / denominator


def _positive(value: Decimal, what: str) -> Decimal:
    if value <= ZERO:
        raise Missing(f"{what} is zero or negative, so this ratio has no meaning")
    return value


Inputs = list[tuple[str, Decimal]]
Formula = Callable[[Year, Year | None], tuple[Decimal, Inputs]]


# Altman. Every ratio uses year-end balances and the twelve months' flows.
def _assets(y: Year) -> Decimal:
    return _positive(y.closing("total_assets"), f"Total assets at {y.end}")


def x_working_capital(c: Year, p: Year | None):
    wc, ta = c.closing("working_capital"), _assets(c)
    return wc / ta, [("Working capital", wc), ("Total assets", ta)]


def x_retained(c: Year, p: Year | None):
    re, ta = c.closing("retained_earnings"), _assets(c)
    return re / ta, [("Retained earnings", re), ("Total assets", ta)]


def x_ebit(c: Year, p: Year | None):
    ebit, ta = c.flow("ebit"), _assets(c)
    return ebit / ta, [("EBIT", ebit), ("Total assets", ta)]


def x_book_equity(c: Year, p: Year | None):
    eq, tl = c.closing("total_equity"), c.closing("total_liabilities")
    return eq / _positive(tl, f"Total liabilities at {c.end}"), [("Book value of equity", eq), ("Total liabilities", tl)]


def x_market_equity(c: Year, p: Year | None):
    if c.share_price is not None and c.share_price > ZERO and c.shares_outstanding is not None and c.shares_outstanding > ZERO:
        mve = c.share_price * c.shares_outstanding
        tl = _positive(c.closing("total_liabilities"), f"Total liabilities at {c.end}")
        return mve / tl, [("Market value of equity", mve), ("Total liabilities", tl)]
    raise Missing(MVE_REQUIRED)


def x_sales(c: Year, p: Year | None):
    sales, ta = c.flow("revenue"), _assets(c)
    return sales / ta, [("Revenue", sales), ("Total assets", ta)]


# Piotroski. Strict mode uses opening total assets as in the paper; workbook convention uses closing total assets.
def _roa(y: Year) -> tuple[Decimal, Inputs]:
    ni = y.flow("net_income")
    ta, label = y.piotroski_assets()
    return ni / ta, [(f"Net income {y.span}", ni), (label, ta)]


def _cfo_scaled(y: Year) -> tuple[Decimal, Inputs]:
    cfo = y.flow("operating_cash_flow")
    ta, label = y.piotroski_assets()
    return cfo / ta, [(f"Operating cash flow {y.span}", cfo), (label, ta)]


def _lever(y: Year) -> tuple[Decimal, Inputs]:
    ltd = y.closing("long_term_debt")
    if y.convention == "workbook" or (not y.opening_ok and y.allow_closing_assets_fallback):
        ta, label = y.piotroski_assets()
        return ltd / ta, [(f"Long-term debt at {y.end}", ltd), (label, ta)]
    avg = _positive((y.opening("total_assets") + y.closing("total_assets")) / 2, f"Average total assets {y.span}")
    return ltd / avg, [(f"Long-term debt at {y.end}", ltd), (f"Average total assets {y.span}", avg)]


def _current_ratio(y: Year) -> tuple[Decimal, Inputs]:
    ca, cl = y.closing("current_assets"), y.closing("current_liabilities")
    return _div(ca, cl, f"Current liabilities at {y.end}"), [(f"Current assets at {y.end}", ca), (f"Current liabilities at {y.end}", cl)]


def _gross_margin(y: Year) -> tuple[Decimal, Inputs]:
    gp, sales = y.flow("gross_profit"), y.flow("revenue")
    return _div(gp, sales, f"Revenue {y.span}"), [(f"Gross profit {y.span}", gp), (f"Revenue {y.span}", sales)]


def _turnover(y: Year) -> tuple[Decimal, Inputs]:
    sales = y.flow("revenue")
    ta, label = y.piotroski_assets()
    return sales / ta, [(f"Revenue {y.span}", sales), (label, ta)]


def _change(fn: Callable[[Year], tuple[Decimal, Inputs]], c: Year, p: Year | None) -> tuple[Decimal, Inputs]:
    now, a = fn(c)
    before, b = fn(_prior(p))
    return now - before, a + b


Signal = Callable[[Year, Year | None], tuple[Decimal, bool, Inputs]]


def f_roa(c, p):
    v, i = _roa(c)
    return v, v > ZERO, i


def f_cfo(c, p):
    v, i = _cfo_scaled(c)
    return v, v > ZERO, i


def f_roa_change(c, p):
    v, i = _change(_roa, c, p)
    return v, v > ZERO, i


def f_accrual(c, p):
    cfo, a = _cfo_scaled(c)
    roa, b = _roa(c)
    v = cfo - roa
    return v, v > ZERO, a + b[:1]


def f_leverage(c, p):
    v, i = _change(_lever, c, p)
    return v, v < ZERO, i


def f_liquidity(c, p):
    v, i = _change(_current_ratio, c, p)
    return v, v > ZERO, i


def f_equity(c, p):
    issued = c.equity_issued()
    return issued, issued <= ZERO, [(f"Net credits to equity other than retained earnings {c.span}", issued)]


def f_margin(c, p):
    v, i = _change(_gross_margin, c, p)
    return v, v > ZERO, i


def f_turnover(c, p):
    v, i = _change(_turnover, c, p)
    return v, v > ZERO, i


# Beneish. Each index compares this year (t) with last year (t-1).
def _index(fn: Callable[[Year], tuple[Decimal, Inputs]], c: Year, p: Year | None, what: str, inverse: bool = False):
    now, a = fn(c)
    before, b = fn(_prior(p))
    if inverse:
        return _div(before, now, f"{what} for {c.span}"), b + a
    return _div(now, before, f"{what} for {_prior(p).span}"), a + b


def _receivables_to_sales(y: Year):
    rec, sales = y.closing("receivables"), y.flow("revenue")
    return _div(rec, sales, f"Revenue {y.span}"), [(f"Receivables at {y.end}", rec), (f"Revenue {y.span}", sales)]


def _asset_quality(y: Year):
    ca, ppe, ta = y.closing("current_assets"), y.closing("ppe"), _assets(y)
    return 1 - (ca + ppe) / ta, [(f"Current assets at {y.end}", ca), (f"Net PP&E at {y.end}", ppe), (f"Total assets at {y.end}", ta)]


def _sales(y: Year):
    sales = y.flow("revenue")
    return sales, [(f"Revenue {y.span}", sales)]


def _depreciation_rate(y: Year):
    dep = y.flow("depreciation")
    ppe = y.closing("depreciable_ppe") if (y.convention == "workbook" and y.land_ids) else y.closing("ppe")
    return _div(dep, dep + ppe, f"Depreciation plus net PP&E {y.span}"), [(f"Depreciation {y.span}", dep), (f"Net PP&E at {y.end}", ppe)]


def _sga_to_sales(y: Year):
    sga, sales = y.sga_flow(), y.flow("revenue")
    return _div(sga, sales, f"Revenue {y.span}"), [(f"SG&A (operating expenses) {y.span}", sga), (f"Revenue {y.span}", sales)]


def _leverage_total(y: Year):
    cl, ltd, ta = y.closing("current_liabilities"), y.closing("long_term_debt"), _assets(y)
    return (cl + ltd) / ta, [(f"Current liabilities at {y.end}", cl), (f"Long-term debt at {y.end}", ltd), (f"Total assets at {y.end}", ta)]


def b_dsri(c, p):
    return _index(_receivables_to_sales, c, p, "Receivables to revenue")


def b_gmi(c, p):
    return _index(_gross_margin, c, p, "Gross margin", inverse=True)


def b_aqi(c, p):
    if c.convention == "workbook":
        now, a = _asset_quality(c)
        before, b = _asset_quality(_prior(p))
        if now == ZERO and before == ZERO:
            return Decimal(1), a + b
        return _div(now, before, f"The share of assets other than current assets and PP&E for {_prior(p).span}"), a + b
    return _index(_asset_quality, c, p, "The share of assets other than current assets and PP&E")


def b_sgi(c, p):
    return _index(_sales, c, p, "Revenue")


def b_depi(c, p):
    return _index(_depreciation_rate, c, p, "The depreciation rate", inverse=True)


def b_sgai(c, p):
    return _index(_sga_to_sales, c, p, "SG&A to revenue")


def b_lvgi(c, p):
    return _index(_leverage_total, c, p, "Leverage")


def b_tata(c, p):
    ni, cfo, ta = c.flow("net_income"), c.flow("operating_cash_flow"), _assets(c)
    return (ni - cfo) / ta, [("Net income", ni), ("Operating cash flow", cfo), ("Total assets", ta)]


# Quality of earnings, for one year at a time.
def q_accruals(y: Year, p: Year | None = None):
    ni, cfo = y.flow("net_income"), y.flow("operating_cash_flow")
    avg = _positive((y.opening("total_assets") + y.closing("total_assets")) / 2, f"Average total assets {y.span}")
    return (ni - cfo) / avg, [("Net income", ni), ("Operating cash flow", cfo), ("Average total assets", avg)]


def q_cash_conversion(y: Year, p: Year | None = None):
    ni, cfo = y.flow("net_income"), y.flow("operating_cash_flow")
    return cfo / _positive(ni, f"Net income {y.span}"), [("Operating cash flow", cfo), ("Net income", ni)]


LINEAR: dict[str, Formula] = {
    "working_capital_to_assets": x_working_capital, "retained_earnings_to_assets": x_retained, "ebit_to_assets": x_ebit,
    "book_equity_to_liabilities": x_book_equity, "market_equity_to_liabilities": x_market_equity, "sales_to_assets": x_sales,
    "dsri": b_dsri, "gmi": b_gmi, "aqi": b_aqi, "sgi": b_sgi, "depi": b_depi, "sgai": b_sgai, "lvgi": b_lvgi, "tata": b_tata,
}
SIGNALS: dict[str, Signal] = {
    "roa_positive": f_roa, "cfo_positive": f_cfo, "roa_improved": f_roa_change, "accrual": f_accrual, "leverage_fell": f_leverage,
    "liquidity_improved": f_liquidity, "no_equity_issued": f_equity, "margin_improved": f_margin, "turnover_improved": f_turnover,
}
INDICATORS: dict[str, Formula] = {"accruals_ratio": q_accruals, "cash_conversion": q_cash_conversion}

# How the ledger supplies an input the published model defines differently; shown beside the component.
BASIS = {
    "retained_earnings_to_assets": "Retained earnings are the retained earnings account plus profit not yet closed into it.",
    "book_equity_to_liabilities": "Book equity is total equity on the balance sheet, including profit not yet closed.",
    "aqi": "Net PP&E is the balance of the cost and accumulated depreciation accounts named on fixed asset classes.",
    "depi": "Depreciation includes amortisation; net PP&E comes from the fixed asset class accounts.",
    "sgai": "SG&A is taken as operating expenses excluding depreciation: the chart of accounts has no separate SG&A line.",
    "lvgi": "Long-term debt is the balance of long-term debt accounts.",
    "tata": "Total accruals are measured as net income less operating cash flow (the cash-flow approach).",
    "leverage_fell": "Long-term debt is the balance of long-term debt accounts. A company with no debt in either year scores no point.",
    "no_equity_issued": "Measured as net credits to equity accounts other than retained earnings; a reserve credited there would count too.",
    "accruals_ratio": "Positive means profit exceeds operating cash flow.",
}


def _scaled(value: Decimal, unit: str) -> Decimal:
    return value * HUNDRED if unit == "PERCENT" else value


def _component(comp: ScoreComponent, raw: Decimal | None, inputs: Inputs, reason: str | None, **extra) -> dict:
    return {
        "key": comp.component_key, "label": comp.label, "formula": comp.formula, "unit_code": comp.unit_code,
        "coefficient": None if comp.coefficient is None else format(comp.coefficient, "f"),
        "value": None if raw is None else _fmt(_scaled(raw, comp.unit_code)),
        "inputs": [{"label": label, "value": _fmt(v)} for label, v in inputs],
        "status": "AVAILABLE" if reason is None else "NOT_AVAILABLE", "reason": reason, "basis": BASIS.get(comp.component_key),
        **extra,
    }


def _zone(zones: list[ScoreZone], value: Decimal) -> dict | None:
    chosen = None
    for z in sorted(zones, key=lambda z: (z.lower_bound is not None, z.lower_bound if z.lower_bound is not None else ZERO)):
        if z.lower_bound is None or value > z.lower_bound or (z.lower_inclusive and value == z.lower_bound):
            chosen = z
    return None if chosen is None else {"code": chosen.zone_code, "label": chosen.label, "tone": chosen.tone, "description": chosen.description}


def _linear(model: ScoreModel, comps: list[ScoreComponent], c: Year, p: Year | None) -> tuple[Decimal | None, list[dict]]:
    total, complete, rows = model.intercept, True, []
    for comp in comps:
        try:
            fn = LINEAR.get(comp.component_key)
            if fn is None:
                raise Missing(f"A formula for component {comp.component_key}: the engine has none")
            if comp.coefficient is None:
                raise Missing(f"A coefficient for {comp.label} (Masters, Analysis score components)")
            raw, inputs = fn(c, p)
            contribution = comp.coefficient * raw
            total += contribution
            rows.append(_component(comp, raw, inputs, None, contribution=_fmt(contribution)))
        except Missing as m:
            complete = False
            rows.append(_component(comp, None, [], m.requirement, contribution=None))
    return (total if complete else None), rows


def _signals(comps: list[ScoreComponent], c: Year, p: Year | None) -> tuple[int, int, list[dict]]:
    points = tested = 0
    rows = []
    for comp in comps:
        try:
            fn = SIGNALS.get(comp.component_key)
            if fn is None:
                raise Missing(f"A formula for signal {comp.component_key}: the engine has none")
            raw, passed, inputs = fn(c, p)
            tested += 1
            points += int(passed)
            rows.append(_component(comp, raw, inputs, None, point=int(passed)))
        except Missing as m:
            rows.append(_component(comp, None, [], m.requirement, point=None))
    return points, tested, rows


def _indicators(comps: list[ScoreComponent], c: Year, p: Year | None) -> list[dict]:
    rows = []
    for comp in comps:
        fn = INDICATORS.get(comp.component_key)
        try:
            if fn is None:
                raise Missing(f"A formula for {comp.component_key}: the engine has none")
            raw, inputs = fn(c)
            reason = None
        except Missing as m:
            raw, inputs, reason = None, [], m.requirement
        prior_value = prior_reason = None
        if fn is not None:
            try:
                prior_value = _fmt(_scaled(fn(_prior(p))[0], comp.unit_code))
            except Missing as m:
                prior_reason = m.requirement
        rows.append(_component(comp, raw, inputs, reason, prior_value=prior_value, prior_reason=prior_reason))
    return rows


def _growth(comps: list[ScoreComponent], years: list[Year]) -> list[dict]:
    covered: list[Year] = []
    for y in years:  # newest first; growth needs an unbroken run of full years back from the current one
        if not y.flows_ok:
            break
        covered.append(y)
    rows = []
    for comp in comps:
        try:
            if len(covered) < 2:
                raise Missing(
                    f"At least two full twelve-month periods of postings; the ledger covers {len(covered)}"
                    + ("" if years[0].history is None else f" (it starts on {years[0].history})")
                )
            if comp.component_key not in covered[0].ctx["flows"]:
                raise Missing(f"A measure named {comp.component_key}: the engine has none")
            first, last = covered[-1], covered[0]
            start, end = first.flow(comp.component_key), last.flow(comp.component_key)
            _positive(start, f"{comp.label.replace(' CAGR', '')} for {first.span}")
            _positive(end, f"{comp.label.replace(' CAGR', '')} for {last.span}")
            n = len(covered) - 1
            cagr = (end / start) ** (Decimal(1) / Decimal(n)) - 1
            inputs = [(y.span, y.flow(comp.component_key)) for y in reversed(covered)]
            rows.append(_component(comp, cagr, inputs, None, years=n))
        except Missing as m:
            rows.append(_component(comp, None, [], m.requirement, years=None))
    return rows


def _missing(rows: list[dict]) -> list[str]:
    seen: list[str] = []
    for r in rows:
        for reason in (r.get("reason"), r.get("prior_reason")):
            if reason and reason not in seen:
                seen.append(reason)
    return seen


@router.post("/v1/analysis/scores")
def scores(req: ScoresRequest) -> dict:
    years = [Year(d, req) for d in req.years]
    if not years:
        return {"scores": [], "years": [], "history_start": req.history_start}
    current, prior = years[0], (years[1] if len(years) > 1 else None)
    out = []
    for model in sorted(req.models, key=lambda m: m.sort_order):
        comps = sorted((c for c in req.components if c.model_code == model.code), key=lambda c: c.sort_order)
        zones = [z for z in req.zones if z.model_code == model.code]
        value: Decimal | None = None
        extra: dict = {}
        if model.method == "LINEAR":
            value, rows = _linear(model, comps, current, prior)
        elif model.method == "SIGNALS":
            points, tested, rows = _signals(comps, current, prior)
            value = Decimal(points) if tested == len(comps) else None
            extra = {"points": points, "tested": tested, "possible": len(comps)}
        elif model.method == "INDICATORS":
            rows = _indicators(comps, current, prior)
        elif model.method == "GROWTH":
            rows = _growth(comps, years)
        else:
            rows = [_component(c, None, [], f"A calculation method named {model.method}: the engine has none") for c in comps]
        complete = all(r["status"] == "AVAILABLE" for r in rows) and bool(rows)
        shown = None if value is None else quantize(value, PLACES)
        out.append({
            "code": model.code, "family": model.family, "label": model.label, "method": model.method,
            "intercept": format(model.intercept, "f"), "higher_is_better": model.higher_is_better, "years_required": model.years_required,
            "applicability": model.applicability, "source": model.source, "primary": model.code == req.primary_model,
            "status": "COMPLETE" if complete else "INCOMPLETE", "value": _fmt(shown),
            "zone": None if shown is None or not zones else _zone(zones, shown),
            "zones": [
                {"code": z.zone_code, "label": z.label, "lower_bound": None if z.lower_bound is None else format(z.lower_bound, "f"),
                 "lower_inclusive": z.lower_inclusive, "tone": z.tone, "description": z.description}
                for z in sorted(zones, key=lambda z: z.sort_order)
            ],
            "components": rows, "missing": _missing(rows), "convention": current.convention, **extra,
        })
    return {
        "scores": out, "history_start": req.history_start, "convention": current.convention,
        "years": [
            {"start": y.start, "end": y.end, "full_year_of_postings": y.flows_ok, "balances_available": y.closing_ok, "opening_available": y.opening_ok}
            for y in years
        ],
    }
