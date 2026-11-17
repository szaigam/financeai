"""Engine-side figures that the API used to add up in TypeScript: measures for any range, account tags, FP&A base
drivers and AFN. Missing inputs must be named, never filled with zero, one or a percentage."""
from decimal import Decimal

from app.plugins import planning
from app.plugins.treasury import MeasuresRequest, RangeData, measures

D = Decimal


def row(code, name, statement, section, side, debit="0", credit="0", subtype="", tags=None, is_debt=False, tag="OPERATING"):
    return {"account_id": code, "code": code, "name": name, "statement": statement, "section": section, "normal_side": side,
            "debit": debit, "credit": credit, "subtype": subtype, "tags": tags or [], "is_debt": is_debt, "cash_flow_tag": tag}


MOVES = [
    row("4000", "Sales", "PL", "REVENUE", "CREDIT", credit="1000"),
    row("5000", "Cost of sales", "PL", "COGS", "DEBIT", debit="600"),
    row("6100", "Advertising", "PL", "OPEX", "DEBIT", debit="50", tags=["SALES_MARKETING"]),
    row("6200", "Lab costs", "PL", "OPEX", "DEBIT", debit="30", tags=["RESEARCH_DEVELOPMENT"]),
    row("6300", "Rent", "PL", "OPEX", "DEBIT", debit="20"),
    row("6900", "Depreciation", "PL", "DEPRECIATION", "DEBIT", debit="20", tag="NON_CASH"),
    row("7000", "Interest", "PL", "FINANCE_COST", "DEBIT", debit="10"),
    row("8000", "Income tax", "PL", "TAX", "DEBIT", debit="67.5"),
]
CLOSING = [
    row("1000", "Bank", "BS", "CURRENT_ASSET", "DEBIT", debit="200", subtype="CASH", tag="CASH"),
    row("1100", "Receivables", "BS", "CURRENT_ASSET", "DEBIT", debit="100", subtype="RECEIVABLES"),
    row("1200", "Stock", "BS", "CURRENT_ASSET", "DEBIT", debit="60", subtype="INVENTORY"),
    # Named "Land" but untagged: names decide nothing.
    row("1500", "Land and buildings", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="300", subtype="NON_CURRENT_ASSET"),
    row("1510", "Freehold plot", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="100", subtype="NON_CURRENT_ASSET", tags=["LAND"]),
    row("2000", "Payables", "BS", "CURRENT_LIABILITY", "CREDIT", credit="40", subtype="PAYABLES"),
    row("2500", "Term loan", "BS", "NON_CURRENT_LIABILITY", "CREDIT", credit="100", subtype="LONG_TERM_DEBT", is_debt=True, tag="FINANCING"),
    row("3000", "Ordinary shares", "BS", "EQUITY", "CREDIT", credit="150", subtype="EQUITY", tags=["SHARE_CAPITAL"]),
    row("3100", "Retained earnings", "BS", "EQUITY", "CREDIT", credit="470", subtype="EQUITY"),
]


def m():
    out = measures(MeasuresRequest(ranges=[RangeData(start="2025-01-01", end="2025-12-31", movements=MOVES, closing=CLOSING)]))
    return out["measures"][0]


def test_measures_take_land_capital_and_functions_from_tags_not_names():
    x = m()
    assert x["land"] == "100.0000"  # only the tagged account; "Land and buildings" is not tagged
    assert x["depreciable_non_current_assets"] == "300.0000"
    assert x["share_capital"] == "150.0000"
    assert (x["sales_marketing_expense"], x["research_development_expense"]) == ("50.0000", "30.0000")
    assert x["principal"] is None  # nothing recorded or scheduled: unknown, not zero


def assumptions(**over):
    a = {"revenue_growth_y1": "0.1", "growth_fade_pp": "0.01", "capex_pct_revenue": "0.05", "terminal_growth_rate": "0.02",
         "dividend_payout_ratio": "0.3", "scheduled_ltd_repayment": "10", "forecast_da_rate": None, "days_in_year": None}
    a.update(over)
    return a


def base(measures_=None, **over):
    return planning.base_drivers(planning.BaseDriversRequest(measures=measures_ or m(), assumptions=assumptions(**over), range_days=365))


def test_base_drivers_from_the_ledger_by_hand():
    out = base()
    assert out["valid"], out
    d, b = out["drivers"], out["base"]
    assert D(d["gross_margin"]) == D("0.4")  # (1000 - 600) / 1000
    assert (D(d["sm_pct"]), D(d["rd_pct"]), D(d["ga_pct"])) == (D("0.05"), D("0.03"), D("0.02"))
    assert D(d["dso"]) == D("36.5")  # 100 / 1000 x 365
    assert D(d["dio"]) == D("36.5")  # 60 / 600 x 365
    assert D(d["interest_rate"]) == D("0.1")  # 10 / 100
    assert D(b["tax_rate"]) == D("0.25")  # 67.5 / (1000-600-100-20-10)
    assert D(b["depreciation_rate"]) == D(20) / D(300)  # derived from depreciable assets when no rate is set
    assert (b["base_land"], b["base_share_capital"], b["base_retained_earnings"]) == ("100.0000", "150.0000", "470.0000")
    assert out["days_in_year"] == 365


def test_missing_assumptions_are_named_never_filled():
    out = base(growth_fade_pp=None, dividend_payout_ratio=None)
    assert not out["valid"] and set(out["missing_assumptions"]) == {"growth_fade_pp", "dividend_payout_ratio"}


def test_loss_year_gives_no_tax_rate():
    loss = dict(m(), profit_before_tax="-5.0000")
    out = base(loss)
    assert not out["valid"] and any("tax rate" in x for x in out["missing_assumptions"])


def test_zero_only_where_the_ledger_says_zero():
    no_debt = dict(m(), total_debt="0.0000", inventory="0.0000")
    out = base(no_debt, scheduled_ltd_repayment=None)
    assert out["valid"], out
    assert D(out["drivers"]["interest_rate"]) == 0 and D(out["drivers"]["dio"]) == 0 and D(out["base"]["scheduled_debt_repayment"]) == 0
    # Stock held but no cost of sales: inventory days cannot be worked out, so they are missing, not zero.
    no_cogs = dict(m(), cogs="0.0000")
    assert any("inventory days" in x for x in base(no_cogs)["missing_assumptions"])


def test_afn_grows_revenue_in_the_engine_and_needs_a_payout_ratio():
    req = dict(net_income="90", equity="620", total_assets="760", revenue_s0="1000", planned_growth="0.2")
    out = planning.afn_growth(planning.AFNGrowthRequest(**req, payout_ratio="0.3"))
    assert out.get("valid", True)
    try:
        planning.AFNGrowthRequest(**req)
        raise AssertionError("payout ratio must be supplied")
    except Exception as e:
        assert "payout_ratio" in str(e)
