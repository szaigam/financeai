"""Ledger-level analysis for the accounting pages, from posted balances alone.

A company whose figures come from uploaded statements has balances but no invoices, bills, bank lines or asset
register. Each section here is what the general ledger can say on its own (the reference workbook's sheets A06, A08,
A10-A14): balances for both years, the metrics they support, and a roll-forward whose balancing item is labelled as
derived. Anything that needs transaction-level records is listed as missing, never estimated.
"""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, quantize, to_storage
from ..statements import signed
from .treasury import RangeData, _context

router = APIRouter()
HUNDRED = Decimal(100)


class SectionsRequest(BaseModel):
    current: RangeData
    comparative: RangeData
    # The range before the comparative one (a year earlier again), so the comparative column's growth rates and
    # leverage can be worked out too; without it they show as not available.
    earlier: RangeData | None = None
    days_in_year: int | None = None


def _div(a: Decimal | None, b: Decimal | None, mult: Decimal = Decimal(1)) -> Decimal | None:
    if a is None or b is None or b == ZERO:
        return None
    return a / b * mult


def _yearly(ctx: dict, flow: Decimal | None) -> Decimal | None:
    """A range's flow on a yearly footing (twelve over the months covered), for turnover against a balance."""
    return None if flow is None else flow * Decimal(12) / Decimal(ctx.get("months") or 12)


def _growth(now: Decimal | None, before: Decimal | None) -> Decimal | None:
    if now is None or before is None or before <= ZERO:
        return None
    return (now - before) / before * HUNDRED


def _fmt(v: Decimal | None, unit: str) -> str | None:
    if v is None:
        return None
    return to_storage(v) if unit == "CURRENCY" else format(quantize(v, 2), "f")


def _row(key: str, label: str, unit: str, cur: Decimal | None, cmp: Decimal | None, formula: str, source: str = "DERIVED", note: str | None = None) -> dict:
    # The change is the difference of the two figures as shown (rounded to the row's precision), so it matches them.
    change = None
    if cur is not None and cmp is not None:
        change = to_storage(cur - cmp) if unit == "CURRENCY" else format(quantize(cur, 2) - quantize(cmp, 2), "f")
    return {"key": key, "label": label, "unit": unit, "current": _fmt(cur, unit), "comparative": _fmt(cmp, unit), "change": change,
            "formula": formula, "source": source, "note": note}


def _roll(label: str, amount: Decimal | None, source: str, note: str | None = None, opening: Decimal | None = None, closing: Decimal | None = None) -> dict:
    return {"label": label, "amount": None if amount is None else to_storage(amount), "source": source, "note": note,
            "opening": None if opening is None else to_storage(opening), "closing": None if closing is None else to_storage(closing)}


def _avg(ctx: dict, key: str) -> Decimal | None:
    return None if ctx["opening"] is None else (ctx["opening"][key] + ctx["positions"][key]) / 2


def _base(ctx: dict, key: str) -> Decimal | None:
    """The balance a turnover divides by: the average of opening and closing, as the ratio report uses, or the closing
    balance when the range has no opening."""
    return _avg(ctx, key) if ctx["opening"] is not None else ctx["positions"][key]


def _accounts(rows, subtypes: tuple[str, ...]) -> dict[str, tuple[str, Decimal]]:
    out: dict[str, tuple[str, Decimal]] = {}
    for r in rows:
        if r.subtype in subtypes:
            name, total = out.get(r.code, (r.name, ZERO))
            out[r.code] = (name, total + signed(r))
    return out


def _payables(c: dict, p: dict) -> dict:
    cf, cs, pf, ps = c["flows"], c["positions"], p["flows"], p["positions"]
    rows = [
        _row("payables", "Accounts payable", "CURRENCY", cs["payables"], ps["payables"], "Closing balance of payables accounts", "ACTUAL"),
        _row("cogs", "Cost of goods sold", "CURRENCY", cf["cogs"], pf["cogs"], "Cost of sales for the range", "ACTUAL"),
        _row("dpo", "Days payable outstanding (DPO)", "DAYS", _div(cs["payables"], cf["cogs"], Decimal(c["days"])), _div(ps["payables"], pf["cogs"], Decimal(p["days"])), "Accounts payable ÷ cost of goods sold × days in the range"),
        _row("ap_turnover", "Payables turnover", "TIMES", _div(_yearly(c, cf["cogs"]), _base(c, "payables")), _div(_yearly(p, pf["cogs"]), _base(p, "payables")), "Cost of goods sold (annualised) ÷ average accounts payable"),
        _row("ap_share_cl", "Payables as % of current liabilities", "PERCENT", _div(cs["payables"], cs["current_liabilities"], HUNDRED), _div(ps["payables"], ps["current_liabilities"], HUNDRED), "Accounts payable ÷ current liabilities × 100"),
        _row("ap_share_tl", "Payables as % of total liabilities", "PERCENT", _div(cs["payables"], cs["total_liabilities"], HUNDRED), _div(ps["payables"], ps["total_liabilities"], HUNDRED), "Accounts payable ÷ total liabilities × 100"),
        _row("ap_average", "Average accounts payable", "CURRENCY", _avg(c, "payables"), _avg(p, "payables"), "(Opening + closing payables) ÷ 2"),
    ]
    roll = None
    if c["opening"] is not None:
        opening, closing, purchases = c["opening"]["payables"], cs["payables"], cf["purchases"]
        roll = {"title": "Payables roll-forward", "rows": [
            _roll("Opening accounts payable", opening, "ACTUAL"),
            _roll("Add: purchases", purchases, "DERIVED", "Cost of goods sold plus the change in inventory"),
            _roll("Less: payments to suppliers", -(opening + purchases - closing), "DERIVED", "Balancing figure: opening plus purchases less closing"),
            _roll("Closing accounts payable", closing, "ACTUAL"),
        ]}
    return {"key": "payables", "title": "Payables from the general ledger", "rows": rows, "roll_forward": roll,
            "missing": ["Supplier balances, ageing buckets and concentration need bills recorded in Accounts Payable."]}


def _receivables(c: dict, p: dict, e: dict | None = None) -> dict:
    cf, cs, pf, ps = c["flows"], c["positions"], p["flows"], p["positions"]
    ef, es = (e["flows"], e["positions"]) if e else (None, None)
    collections = None if c["opening"] is None else c["opening"]["receivables"] + cf["revenue"] - cs["receivables"]
    prior_collections = None if p["opening"] is None else p["opening"]["receivables"] + pf["revenue"] - ps["receivables"]
    rows = [
        _row("receivables", "Accounts receivable", "CURRENCY", cs["receivables"], ps["receivables"], "Closing balance of receivables accounts", "ACTUAL"),
        _row("revenue", "Revenue", "CURRENCY", cf["revenue"], pf["revenue"], "Revenue for the range", "ACTUAL"),
        _row("dso", "Days sales outstanding (DSO)", "DAYS", _div(cs["receivables"], cf["revenue"], Decimal(c["days"])), _div(ps["receivables"], pf["revenue"], Decimal(p["days"])), "Accounts receivable ÷ revenue × days in the range"),
        _row("ar_turnover", "Receivables turnover", "TIMES", _div(_yearly(c, cf["revenue"]), _base(c, "receivables")), _div(_yearly(p, pf["revenue"]), _base(p, "receivables")), "Revenue (annualised) ÷ average accounts receivable"),
        _row("ar_share_ca", "Receivables as % of current assets", "PERCENT", _div(cs["receivables"], cs["current_assets"], HUNDRED), _div(ps["receivables"], ps["current_assets"], HUNDRED), "Accounts receivable ÷ current assets × 100"),
        _row("ar_share_rev", "Receivables as % of revenue", "PERCENT", _div(cs["receivables"], cf["revenue"], HUNDRED), _div(ps["receivables"], pf["revenue"], HUNDRED), "Accounts receivable ÷ revenue × 100"),
        _row("collection_rate", "Collection rate", "PERCENT", None if collections is None else _div(collections, c["opening"]["receivables"] + cf["revenue"], HUNDRED),
             None if prior_collections is None else _div(prior_collections, p["opening"]["receivables"] + pf["revenue"], HUNDRED),
             "Collections ÷ (opening receivables + revenue) × 100, treating all revenue as credit sales"),
        _row("ar_growth", "Receivables growth", "PERCENT", _growth(cs["receivables"], ps["receivables"]), _growth(ps["receivables"], es["receivables"]) if es else None, "Change in receivables ÷ prior receivables × 100"),
        _row("revenue_growth", "Revenue growth", "PERCENT", _growth(cf["revenue"], pf["revenue"]), _growth(pf["revenue"], ef["revenue"]) if ef else None, "Change in revenue ÷ prior revenue × 100"),
    ]
    roll = None
    if c["opening"] is not None:
        opening = c["opening"]["receivables"]
        roll = {"title": "Receivables roll-forward", "rows": [
            _roll("Opening accounts receivable", opening, "ACTUAL"),
            _roll("Add: sales", cf["revenue"], "ACTUAL", "All revenue treated as credit sales; cash sales are not recorded separately"),
            _roll("Less: cash collections", -collections, "DERIVED", "Balancing figure: opening plus sales less closing"),
            _roll("Closing accounts receivable", cs["receivables"], "ACTUAL"),
        ]}
    return {"key": "receivables", "title": "Receivables from the general ledger", "rows": rows, "roll_forward": roll,
            "missing": ["Customer balances, ageing buckets, concentration and expected credit loss need invoices recorded in Accounts Receivable."]}


def _inventory(c: dict, p: dict) -> dict:
    cf, cs, pf, ps = c["flows"], c["positions"], p["flows"], p["positions"]
    rows = [
        _row("inventory", "Inventory", "CURRENCY", cs["inventory"], ps["inventory"], "Closing balance of inventory accounts", "ACTUAL"),
        _row("dio", "Days inventory outstanding (DIO)", "DAYS", _div(cs["inventory"], cf["cogs"], Decimal(c["days"])), _div(ps["inventory"], pf["cogs"], Decimal(p["days"])), "Inventory ÷ cost of goods sold × days in the range"),
        _row("inv_turnover", "Inventory turnover", "TIMES", _div(_yearly(c, cf["cogs"]), _base(c, "inventory")), _div(_yearly(p, pf["cogs"]), _base(p, "inventory")), "Cost of goods sold (annualised) ÷ average inventory"),
        _row("inv_share_ca", "Inventory as % of current assets", "PERCENT", _div(cs["inventory"], cs["current_assets"], HUNDRED), _div(ps["inventory"], ps["current_assets"], HUNDRED), "Inventory ÷ current assets × 100"),
        _row("gross_margin", "Gross margin", "PERCENT", _div(cf["gross_profit"], cf["revenue"], HUNDRED), _div(pf["gross_profit"], pf["revenue"], HUNDRED), "Gross profit ÷ revenue × 100"),
        _row("markup", "Mark-up on cost", "PERCENT", _div(cf["gross_profit"], cf["cogs"], HUNDRED), _div(pf["gross_profit"], pf["cogs"], HUNDRED), "Gross profit ÷ cost of goods sold × 100"),
        _row("cogs_per_revenue", "Cost of goods sold per unit of revenue", "TIMES", _div(cf["cogs"], cf["revenue"]), _div(pf["cogs"], pf["revenue"]), "Cost of goods sold ÷ revenue"),
        _row("gmroi", "Gross margin return on inventory (GMROI)", "TIMES", _div(_yearly(c, cf["gross_profit"]), _base(c, "inventory")),
             _div(_yearly(p, pf["gross_profit"]), _base(p, "inventory")), "Gross profit (annualised) ÷ average inventory (closing where no opening)"),
    ]
    roll = None
    if c["opening"] is not None:
        roll = {"title": "Inventory roll-forward", "rows": [
            _roll("Opening inventory", c["opening"]["inventory"], "ACTUAL"),
            _roll("Add: purchases", cf["purchases"], "DERIVED", "Balancing figure: cost of goods sold plus the change in inventory"),
            _roll("Less: cost of goods sold", -cf["cogs"], "ACTUAL"),
            _roll("Closing inventory", cs["inventory"], "ACTUAL"),
        ]}
    return {"key": "inventory", "title": "Inventory from the general ledger", "rows": rows, "roll_forward": roll,
            "missing": ["Item quantities, costing layers, stock ageing and reorder planning need items and stock movements recorded in Inventory."]}


def _fixed_assets(c: dict, p: dict, cur: RangeData, cmp_: RangeData) -> dict:
    cf, cs, pf, ps = c["flows"], c["positions"], p["flows"], p["positions"]
    capex = None if c["opening"] is None else cs["non_current_assets"] - c["opening"]["non_current_assets"] + cf["depreciation"]
    prior_capex = None if p["opening"] is None else ps["non_current_assets"] - p["opening"]["non_current_assets"] + pf["depreciation"]
    rows = [
        _row("net_fixed_assets", "Net non-current assets", "CURRENCY", cs["non_current_assets"], ps["non_current_assets"], "Closing balance of non-current asset accounts, net of depreciation", "ACTUAL"),
        _row("fa_turnover", "Fixed asset turnover", "TIMES", _div(_yearly(c, cf["revenue"]), cs["non_current_assets"]), _div(_yearly(p, pf["revenue"]), ps["non_current_assets"]), "Revenue (annualised) ÷ net non-current assets"),
        _row("depreciation", "Depreciation and amortisation", "CURRENCY", cf["depreciation"], pf["depreciation"], "Depreciation charged in the range", "ACTUAL"),
        _row("dep_rate", "Depreciation as % of opening net assets", "PERCENT", None if c["opening"] is None else _div(cf["depreciation"], c["opening"]["non_current_assets"], HUNDRED),
             None if p["opening"] is None else _div(pf["depreciation"], p["opening"]["non_current_assets"], HUNDRED), "Depreciation ÷ opening net non-current assets × 100"),
        _row("capex", "Capital expenditure", "CURRENCY", capex, prior_capex, "Change in net non-current assets plus depreciation (disposals not separately recorded)"),
        _row("capex_to_dep", "Capital expenditure ÷ depreciation", "TIMES", _div(capex, cf["depreciation"]), _div(prior_capex, pf["depreciation"]), "Capital expenditure ÷ depreciation"),
    ]
    opening = _accounts(cur.opening, ("NON_CURRENT_ASSET",)) if c["opening"] is not None else {}
    closing = _accounts(cur.closing, ("NON_CURRENT_ASSET",))
    roll = None
    if c["opening"] is not None:
        codes = sorted(set(opening) | set(closing))
        def bal(book: dict, k: str) -> Decimal:
            return book.get(k, ("", ZERO))[1]
        roll = {"title": "Change in net book value by asset account", "rows": [
            _roll((closing.get(k) or opening.get(k))[0], bal(closing, k) - bal(opening, k), "ACTUAL", None, bal(opening, k), bal(closing, k)) for k in codes
        ]}
    return {"key": "fixed_assets", "title": "Fixed assets from the general ledger", "rows": rows, "roll_forward": roll,
            "missing": ["Cost, accumulated depreciation, useful lives and a depreciation schedule per asset need the assets recorded in the Fixed Asset register."]}


def _expenses(c: dict, p: dict, cur: RangeData, cmp_: RangeData, e: dict | None = None) -> dict:
    cf, pf = c["flows"], p["flows"]
    ef = e["flows"] if e else None
    kinds = ("COGS", "OPEX", "DEPRECIATION", "FINANCE_COST", "TAX")
    now, before = _accounts(cur.movements, kinds), _accounts(cmp_.movements, kinds)
    rows = []
    for code in sorted(set(now) | set(before)):
        name = (now.get(code) or before.get(code))[0]
        a, b = now.get(code, (name, ZERO))[1], before.get(code, (name, ZERO))[1]
        rows.append(_row(f"exp_{code}", name, "CURRENCY", a, b, "Posted to this account in the range", "ACTUAL"))
    total_now = sum((v for _, v in now.values()), ZERO)
    total_before = sum((v for _, v in before.values()), ZERO)
    rows.append(_row("total_expenses", "Total expenses", "CURRENCY", total_now, total_before, "Sum of the lines above", "DERIVED"))
    for code in sorted(set(now) | set(before)):
        name = (now.get(code) or before.get(code))[0]
        rows.append(_row(f"pct_{code}", f"{name} as % of revenue", "PERCENT", _div(now.get(code, (name, ZERO))[1], cf["revenue"], HUNDRED), _div(before.get(code, (name, ZERO))[1], pf["revenue"], HUNDRED), "Expense ÷ revenue × 100"))
    def drivers(a: dict, b: dict | None):
        if b is None:
            return None, None, None, None, None, None, None
        rg, og, eg, ng = _growth(a["revenue"], b["revenue"]), _growth(a["opex"], b["opex"]), _growth(a["ebit"], b["ebit"]), _growth(a["net_income"], b["net_income"])
        dol_, dfl_ = _div(eg, rg), _div(ng, eg)
        return rg, og, eg, dol_, dfl_, None if dol_ is None or dfl_ is None else dol_ * dfl_, _div(a["opex"] - b["opex"], a["revenue"] - b["revenue"], HUNDRED)
    rev_g, opex_g, ebit_g, dol, dfl, dcl, inc = drivers(cf, pf)
    p_rev_g, p_opex_g, p_ebit_g, p_dol, p_dfl, p_dcl, p_inc = drivers(pf, ef)
    rows += [
        _row("revenue_growth", "Revenue growth", "PERCENT", rev_g, p_rev_g, "Change in revenue ÷ prior revenue × 100"),
        _row("opex_growth", "Operating expense growth", "PERCENT", opex_g, p_opex_g, "Change in operating expenses ÷ prior × 100"),
        _row("ebit_growth", "EBIT growth", "PERCENT", ebit_g, p_ebit_g, "Change in EBIT ÷ prior EBIT × 100"),
        _row("dol", "Degree of operating leverage", "TIMES", dol, p_dol, "EBIT growth ÷ revenue growth"),
        _row("dfl", "Degree of financial leverage", "TIMES", dfl, p_dfl, "Net income growth ÷ EBIT growth"),
        _row("dcl", "Degree of combined leverage", "TIMES", dcl, p_dcl, "Operating leverage × financial leverage"),
        _row("incremental_opex", "Incremental operating expense ratio", "PERCENT", inc, p_inc, "Change in operating expenses ÷ change in revenue × 100"),
    ]
    return {"key": "expenses", "title": "Expenses from the general ledger", "rows": rows, "roll_forward": None,
            "missing": ["Expense claims, approvals and spend by supplier or department need expenses recorded in Expenses."]}


def _tax(c: dict, p: dict) -> dict:
    cf, pf = c["flows"], p["flows"]
    etr_c = _div(cf["tax"], cf["profit_before_tax"], HUNDRED) if cf["profit_before_tax"] > ZERO else None
    etr_p = _div(pf["tax"], pf["profit_before_tax"], HUNDRED) if pf["profit_before_tax"] > ZERO else None
    rows = [
        _row("pbt", "Profit before tax", "CURRENCY", cf["profit_before_tax"], pf["profit_before_tax"], "Profit before tax for the range", "ACTUAL"),
        _row("tax", "Tax expense per the income statement", "CURRENCY", cf["tax"], pf["tax"], "Posted to tax accounts", "ACTUAL"),
        _row("etr", "Effective tax rate", "PERCENT", etr_c, etr_p, "Tax expense ÷ profit before tax × 100 (none where profit before tax is not positive)"),
        _row("tax_burden", "Tax burden (net income ÷ profit before tax)", "TIMES", _div(cf["net_income"], cf["profit_before_tax"]), _div(pf["net_income"], pf["profit_before_tax"]), "Net income ÷ profit before tax"),
        _row("tax_pct_revenue", "Tax as % of revenue", "PERCENT", _div(cf["tax"], cf["revenue"], HUNDRED), _div(pf["tax"], pf["revenue"], HUNDRED), "Tax expense ÷ revenue × 100"),
        _row("interest", "Finance costs", "CURRENCY", cf["finance_cost"], pf["finance_cost"], "Posted to finance cost accounts", "ACTUAL"),
        _row("tax_shield", "Interest tax shield", "CURRENCY", None if etr_c is None else cf["finance_cost"] * etr_c / HUNDRED, None if etr_p is None else pf["finance_cost"] * etr_p / HUNDRED, "Finance costs × effective tax rate"),
    ]
    return {"key": "tax", "title": "Tax from the general ledger", "rows": rows, "roll_forward": None,
            "missing": ["The statutory rate, permanent and timing differences, and the split between current and deferred tax need tax codes and a computation in Tax Management."]}


def _cash(c: dict, p: dict) -> dict:
    cf, cs, pf, ps = c["flows"], c["positions"], p["flows"], p["positions"]
    def flow(ctx: dict, key: str) -> Decimal | None:
        return None if key in ctx["unavailable"] else ctx["flows"][key]
    rows = [
        _row("cash", "Cash and cash equivalents", "CURRENCY", cs["cash"], ps["cash"], "Closing balance of cash accounts", "ACTUAL"),
        _row("sti", "Short-term investments", "CURRENCY", cs["short_term_investments"], ps["short_term_investments"], "Closing balance of short-term investment accounts", "ACTUAL"),
        _row("cash_ratio", "Cash ratio", "TIMES", _div(cs["cash"], cs["current_liabilities"]), _div(ps["cash"], ps["current_liabilities"]), "Cash ÷ current liabilities"),
        _row("liquid_ratio", "Cash and short-term investments ratio", "TIMES", _div(cs["liquid_assets"], cs["current_liabilities"]), _div(ps["liquid_assets"], ps["current_liabilities"]), "(Cash + short-term investments) ÷ current liabilities"),
        _row("ocf", "Operating cash flow", "CURRENCY", flow(c, "operating_cash_flow"), flow(p, "operating_cash_flow"), "Derived from the ledger by the indirect method"),
        _row("fcf", "Free cash flow", "CURRENCY", flow(c, "free_cash_flow"), flow(p, "free_cash_flow"), "Operating cash flow plus investing cash flow"),
        _row("cash_change", "Change in cash", "CURRENCY", None if c["opening"] is None else cs["cash"] - c["opening"]["cash"], None if p["opening"] is None else ps["cash"] - p["opening"]["cash"], "Closing cash less opening cash"),
    ]
    return {"key": "cash", "title": "Cash from the general ledger", "rows": rows, "roll_forward": None,
            "missing": ["A bank reconciliation needs bank accounts and statement lines recorded in Banking & Reconciliation."]}


@router.post("/v1/analysis/ledger-sections")
def ledger_sections(req: SectionsRequest) -> dict:
    c, p = _context(req.current, req.days_in_year), _context(req.comparative, req.days_in_year)
    e = _context(req.earlier, req.days_in_year) if req.earlier else None
    return {"sections": {s["key"]: s for s in (
        _payables(c, p), _receivables(c, p, e), _inventory(c, p), _fixed_assets(c, p, req.current, req.comparative),
        _expenses(c, p, req.current, req.comparative, e), _tax(c, p), _cash(c, p),
    )}}
