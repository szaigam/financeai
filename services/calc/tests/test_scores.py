"""Analysis scores against hand-worked figures.

A small company over two years, built so every figure can be checked by hand.

Balances at 2023-12-31 (B0): cash 100, receivables 100, PP&E cost 500, accumulated depreciation -100, investment 50 -> assets 650.
  Payables 80, long-term debt 200 -> liabilities 280. Share capital 200, retained earnings 170 -> equity 370.
2024 (prior year): revenue 1,000, cost of sales 600, opex 200, depreciation 50, interest 20, tax 30.
  Gross profit 400, EBITDA 200, EBIT 150, net income 100.
  Receivables +50, payables +20, debt repaid 40. Operating cash flow = 100 + 50 - 50 + 20 = 120.
Balances at 2024-12-31 (B1): cash 180, receivables 150, PP&E 500 - 150, investment 50 -> assets 730.
  Payables 100, long-term debt 160 -> liabilities 260. Equity 200 + 170 + 100 unclosed profit = 470.
2025 (current year): revenue 1,200, cost of sales 660, opex 300, depreciation 60, interest 16, tax 34.
  Gross profit 540, EBITDA 240, EBIT 180, net income 130.
  Receivables +90, payables +10, debt repaid 60, shares issued 50, PP&E bought 100. Operating cash flow = 130 + 60 - 90 + 10 = 110.
Balances at 2025-12-31 (B2): cash 180, receivables 240, PP&E 600 - 210, investment 50 -> assets 860.
  Payables 110, long-term debt 100 -> liabilities 210. Equity 250 + 170 + 230 unclosed profit = 650.
"""
from decimal import Decimal

from app.plugins import scores as s


def row(account, subtype, statement, section, normal, debit="0", credit="0", tag="OPERATING", is_debt=False):
    return {
        "account_id": account, "code": account, "name": account, "subtype": subtype, "statement": statement, "section": section,
        "normal_side": normal, "is_debt": is_debt, "cash_flow_tag": tag, "debit": debit, "credit": credit,
    }


def cash(d="0", c="0"):
    return row("CASH", "CASH", "BS", "CURRENT_ASSET", "DEBIT", d, c, tag="CASH")


def rec(d="0", c="0"):
    return row("REC", "RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", d, c)


def ppe(d="0", c="0"):
    return row("PPE", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", d, c, tag="INVESTING")


def accdep(d="0", c="0"):
    return row("ACCDEP", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", d, c, tag="NON_CASH")


def invest(d="0", c="0"):
    return row("INVEST", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", d, c, tag="INVESTING")


def pay(d="0", c="0"):
    return row("PAY", "PAYABLES", "BS", "CURRENT_LIABILITY", "CREDIT", d, c)


def ltd(d="0", c="0"):
    return row("LTD", "LONG_TERM_DEBT", "BS", "NON_CURRENT_LIABILITY", "CREDIT", d, c, tag="FINANCING", is_debt=True)


def capital(d="0", c="0"):
    return row("CAPITAL", "EQUITY", "BS", "EQUITY", "CREDIT", d, c, tag="FINANCING")


def retained(d="0", c="0"):
    return row("RE", "EQUITY", "BS", "EQUITY", "CREDIT", d, c, tag="FINANCING")


def pl(revenue, cogs, opex, dep, interest, tax):
    return [
        row("REV", "REVENUE", "PL", "REVENUE", "CREDIT", credit=revenue),
        row("COGS", "COGS", "PL", "COGS", "DEBIT", debit=cogs),
        row("OPEX", "OPEX", "PL", "OPEX", "DEBIT", debit=opex),
        row("DEP", "DEPRECIATION", "PL", "DEPRECIATION", "DEBIT", debit=dep, tag="NON_CASH"),
        row("INT", "FINANCE_COST", "PL", "FINANCE_COST", "DEBIT", debit=interest),
        row("TAX", "TAX", "PL", "TAX", "DEBIT", debit=tax),
    ]


B0 = [cash("100"), rec("100"), ppe("500"), accdep(c="100"), invest("50"), pay(c="80"), ltd(c="200"), capital(c="200"), retained(c="170")]
PL_2024 = pl("1000", "600", "200", "50", "20", "30")
PL_2025 = pl("1200", "660", "300", "60", "16", "34")
PL_BOTH = pl("2200", "1260", "500", "110", "36", "64")
MOVE_2024 = PL_2024 + [cash("80"), rec("50"), accdep(c="50"), pay(c="20"), ltd(d="40")]
B1 = [cash("180"), rec("150"), ppe("500"), accdep(c="150"), invest("50"), pay(c="100"), ltd(c="160"), capital(c="200"), retained(c="170")] + PL_2024
MOVE_2025 = PL_2025 + [rec("90"), accdep(c="60"), pay(c="10"), ltd(d="60"), capital(c="50"), ppe("100"), cash("100", "100")]
B2 = [cash("180"), rec("240"), ppe("600"), accdep(c="210"), invest("50"), pay(c="110"), ltd(c="100"), capital(c="250"), retained(c="170")] + PL_BOTH

YEAR_2025 = {"start": "2025-01-01", "end": "2025-12-31", "movements": MOVE_2025, "closing": B2, "opening": B1, "has_opening": True}
YEAR_2024 = {"start": "2024-01-01", "end": "2024-12-31", "movements": MOVE_2024, "closing": B1, "opening": B0, "has_opening": True}


def model(code, family, method, intercept="0", order=1):
    return {"code": code, "family": family, "label": code, "method": method, "intercept": intercept, "sort_order": order}


def comp(model_code, key, coefficient=None, unit="TIMES", order=1):
    return {"model_code": model_code, "component_key": key, "label": key, "formula": key, "coefficient": coefficient, "unit_code": unit, "sort_order": order}


def zone(model_code, code, lower, inclusive=True, tone="warning"):
    return {"model_code": model_code, "zone_code": code, "label": code, "lower_bound": lower, "lower_inclusive": inclusive, "tone": tone}


MODELS = [
    model("ZP", "ALTMAN", "LINEAR", order=1), model("ZPP", "ALTMAN", "LINEAR", order=2), model("Z", "ALTMAN", "LINEAR", order=3),
    model("F", "PIOTROSKI", "SIGNALS", order=4), model("M", "BENEISH", "LINEAR", "-4.84", order=5),
    model("Q", "QUALITY", "INDICATORS", order=6), model("G", "GROWTH", "GROWTH", order=7),
]
X = ["working_capital_to_assets", "retained_earnings_to_assets", "ebit_to_assets", "book_equity_to_liabilities", "sales_to_assets"]
COMPONENTS = (
    [comp("ZP", k, c, order=i) for i, (k, c) in enumerate(zip(X, ["0.717", "0.847", "3.107", "0.420", "0.998"]))]
    + [comp("ZPP", k, c, order=i) for i, (k, c) in enumerate(zip(X[:4], ["6.56", "3.26", "6.72", "1.05"]))]
    + [comp("Z", k, c, order=i) for i, (k, c) in enumerate(zip(X[:3] + ["market_equity_to_liabilities", X[4]], ["1.2", "1.4", "3.3", "0.6", "0.999"]))]
    + [comp("F", k, unit=u, order=i) for i, (k, u) in enumerate([
        ("roa_positive", "PERCENT"), ("cfo_positive", "PERCENT"), ("roa_improved", "PERCENT"), ("accrual", "PERCENT"), ("leverage_fell", "PERCENT"),
        ("liquidity_improved", "TIMES"), ("no_equity_issued", "TIMES"), ("margin_improved", "PERCENT"), ("turnover_improved", "TIMES")])]
    + [comp("M", k, c, order=i) for i, (k, c) in enumerate(zip(
        ["dsri", "gmi", "aqi", "sgi", "depi", "sgai", "lvgi", "tata"], ["0.920", "0.528", "0.404", "0.892", "0.115", "-0.172", "-0.327", "4.679"]))]
    + [comp("Q", "accruals_ratio", unit="PERCENT", order=1), comp("Q", "cash_conversion", order=2)]
    + [comp("G", "revenue", unit="PERCENT", order=1), comp("G", "ebitda", unit="PERCENT", order=2), comp("G", "net_income", unit="PERCENT", order=3)]
)
ZONES = [
    zone("ZP", "DISTRESS", None, tone="negative"), zone("ZP", "GREY", "1.23"), zone("ZP", "SAFE", "2.90", False, "positive"),
    zone("ZPP", "DISTRESS", None, tone="negative"), zone("ZPP", "GREY", "1.10"), zone("ZPP", "SAFE", "2.60", False, "positive"),
    zone("F", "LOW", None, tone="negative"), zone("F", "MIDDLE", "2"), zone("F", "HIGH", "8", True, "positive"),
    zone("M", "UNLIKELY", None, tone="positive"), zone("M", "LIKELY", "-1.78", False, "negative"),
]


def run(**over):
    req = {
        "models": MODELS, "components": COMPONENTS, "zones": ZONES, "years": [YEAR_2025, YEAR_2024], "history_start": "2023-12-31",
        "retained_earnings_accounts": ["RE"], "ppe_accounts": ["PPE", "ACCDEP"], "primary_model": "ZPP", **over,
    }
    result = s.scores(s.ScoresRequest.model_validate(req))
    return {r["code"]: r for r in result["scores"]}, result


def part(score, key):
    return next(c for c in score["components"] if c["key"] == key)


def test_altman_z_double_prime_by_hand():
    # Working capital 420 - 110 = 310; retained earnings 170 + 230 = 400; EBIT 180; equity 650; liabilities 210; assets 860.
    # Z'' = 6.56 x 310/860 + 3.26 x 400/860 + 6.72 x 180/860 + 1.05 x 650/210
    #     = 2.364651 + 1.516279 + 1.406512 + 3.25 = 8.537442
    r, _ = run()
    z = r["ZPP"]
    assert z["value"] == "8.5374"
    assert z["status"] == "COMPLETE" and z["primary"] is True
    assert z["zone"]["code"] == "SAFE"
    assert part(z, "working_capital_to_assets")["value"] == "0.3605"
    assert part(z, "retained_earnings_to_assets")["value"] == "0.4651"
    assert part(z, "book_equity_to_liabilities")["contribution"] == "3.2500"
    assert z["missing"] == []


def test_altman_z_prime_by_hand():
    # Z' = (0.717 x 310 + 0.847 x 400 + 3.107 x 180 + 0.998 x 1,200) / 860 + 0.420 x 650/210
    #    = 2,317.93 / 860 + 1.3 = 2.695267 + 1.3 = 3.995267
    r, _ = run()
    assert r["ZP"]["value"] == "3.9953"
    assert r["ZP"]["zone"]["code"] == "SAFE"
    assert r["ZP"]["primary"] is False


def test_original_z_names_market_value_and_gives_no_score():
    r, _ = run()
    z = r["Z"]
    assert z["value"] is None and z["zone"] is None and z["status"] == "INCOMPLETE"
    x4 = part(z, "market_equity_to_liabilities")
    assert x4["status"] == "NOT_AVAILABLE" and "market value of equity" in x4["reason"]
    assert z["missing"] == [x4["reason"]]
    assert part(z, "ebit_to_assets")["value"] == "0.2093"  # the parts that can be measured still show


def test_retained_earnings_missing_makes_altman_incomplete():
    r, _ = run(retained_earnings_accounts=[])
    z = r["ZPP"]
    assert z["value"] is None and z["status"] == "INCOMPLETE"
    assert part(z, "retained_earnings_to_assets")["reason"] == s.RE_REQUIRED
    assert part(z, "working_capital_to_assets")["status"] == "AVAILABLE"


def test_piotroski_signals_by_hand():
    # 1 ROA 130/730 > 0                                      -> 1
    # 2 CFO 110/730 > 0                                      -> 1
    # 3 ROA 130/730 = 0.1781 against 100/650 = 0.1538        -> 1
    # 4 CFO/assets - ROA = (110 - 130)/730 < 0               -> 0
    # 5 LTD/avg assets 100/795 = 0.1258 against 160/690 = 0.2319, fell -> 1
    # 6 current ratio 420/110 = 3.8182 against 330/100 = 3.3 -> 1
    # 7 shares issued 50                                     -> 0
    # 8 gross margin 45% against 40%                         -> 1
    # 9 turnover 1,200/730 = 1.6438 against 1,000/650 = 1.5385 -> 1
    r, _ = run()
    f = r["F"]
    points = {c["key"]: c["point"] for c in f["components"]}
    assert points == {
        "roa_positive": 1, "cfo_positive": 1, "roa_improved": 1, "accrual": 0, "leverage_fell": 1, "liquidity_improved": 1,
        "no_equity_issued": 0, "margin_improved": 1, "turnover_improved": 1,
    }
    assert f["value"] == "7.0000" and f["points"] == 7 and f["tested"] == 9
    assert f["zone"]["code"] == "MIDDLE"
    assert part(f, "roa_positive")["value"] == "17.8082"  # percent
    assert part(f, "liquidity_improved")["value"] == "0.5182"
    assert part(f, "no_equity_issued")["value"] == "50.0000"


def test_beneish_indices_by_hand():
    # DSRI (240/1,200)/(150/1,000) = 1.333333   GMI 0.40/0.45 = 0.888889
    # AQI (50/860)/(50/730) = 0.848837          SGI 1.2
    # DEPI (50/400)/(60/450) = 0.9375           SGAI (300/1,200)/(200/1,000) = 1.25
    # LVGI (210/860)/(260/730) = 0.685599       TATA (130 - 110)/860 = 0.023256
    # M = -4.84 + 1.226667 + 0.469333 + 0.342930 + 1.0704 + 0.107813 - 0.215 - 0.224191 + 0.108814 = -1.953234
    r, _ = run()
    m = r["M"]
    values = {c["key"]: c["value"] for c in m["components"]}
    assert values == {
        "dsri": "1.3333", "gmi": "0.8889", "aqi": "0.8488", "sgi": "1.2000", "depi": "0.9375", "sgai": "1.2500", "lvgi": "0.6856", "tata": "0.0233",
    }
    assert m["value"] == "-1.9532"
    assert m["zone"]["code"] == "UNLIKELY"


def test_beneish_incomplete_without_ppe():
    r, _ = run(ppe_accounts=[])
    m = r["M"]
    assert m["value"] is None and m["status"] == "INCOMPLETE"
    assert part(m, "aqi")["reason"] == s.PPE_REQUIRED and part(m, "depi")["reason"] == s.PPE_REQUIRED
    assert m["missing"] == [s.PPE_REQUIRED]
    assert part(m, "sgi")["value"] == "1.2000"


def test_partial_prior_year_is_not_a_year():
    # The ledger starts mid-2024, so 2024 flows cover only part of the year: every two-year score is incomplete.
    r, result = run(history_start="2024-06-30", years=[YEAR_2025, {**YEAR_2024, "has_opening": False, "opening": []}])
    assert result["years"][1]["full_year_of_postings"] is False
    assert r["M"]["value"] is None
    assert any("2024-01-01 to 2024-12-31" in reason for reason in r["M"]["missing"])
    assert r["F"]["value"] is None and r["F"]["tested"] < 9
    assert r["ZPP"]["value"] == "8.5374"  # one-year scores are unaffected
    assert r["G"]["components"][0]["value"] is None


def test_nothing_posted():
    r, _ = run(history_start=None)
    assert all(score["value"] is None for score in r.values())
    assert "nothing is posted" in r["ZPP"]["missing"][0]


def test_quality_of_earnings_by_hand():
    # Accruals ratio (130 - 110) / ((730 + 860) / 2) = 20 / 795 = 2.5157%; prior (100 - 120) / 690 = -2.8986%.
    # Operating cash to net income 110 / 130 = 0.8462; prior 120 / 100 = 1.2.
    r, _ = run()
    q = r["Q"]
    assert part(q, "accruals_ratio")["value"] == "2.5157" and part(q, "accruals_ratio")["prior_value"] == "-2.8986"
    assert part(q, "cash_conversion")["value"] == "0.8462" and part(q, "cash_conversion")["prior_value"] == "1.2000"
    assert q["value"] is None and q["zone"] is None


def test_cash_conversion_needs_positive_profit():
    loss = pl("1200", "660", "600", "60", "16", "0")  # net loss -136
    r, _ = run(years=[{**YEAR_2025, "movements": loss}, YEAR_2024])
    assert "zero or negative" in part(r["Q"], "cash_conversion")["reason"]


def test_growth_by_hand():
    # Revenue 1,000 -> 1,200 over one year: 20%. EBITDA 200 -> 240: 20%. Net income 100 -> 130: 30%.
    r, _ = run()
    g = {c["key"]: c for c in r["G"]["components"]}
    assert g["revenue"]["value"] == "20.0000" and g["revenue"]["years"] == 1
    assert g["ebitda"]["value"] == "20.0000"
    assert g["net_income"]["value"] == "30.0000"


def test_growth_over_three_years_compounds():
    # Revenue 1,000 (2023) -> 1,200 (2025) over two years: sqrt(1.2) - 1 = 9.5445%.
    year_2023 = {"start": "2023-01-01", "end": "2023-12-31", "movements": PL_2024, "closing": B0, "opening": [], "has_opening": False}
    r, _ = run(history_start="2022-12-31", years=[{**YEAR_2025}, {**YEAR_2024, "movements": pl("1100", "600", "200", "50", "20", "30")}, year_2023])
    revenue = part(r["G"], "revenue")
    assert revenue["value"] == "9.5445" and revenue["years"] == 2
    assert [i["value"] for i in revenue["inputs"]] == ["1000.0000", "1100.0000", "1200.0000"]


def test_zone_boundaries_follow_inclusive_flags():
    zones = [s.ScoreZone.model_validate(z) for z in ZONES if z["model_code"] == "ZP"]
    assert s._zone(zones, Decimal("1.23"))["code"] == "GREY"
    assert s._zone(zones, Decimal("1.2299"))["code"] == "DISTRESS"
    assert s._zone(zones, Decimal("2.90"))["code"] == "GREY"
    assert s._zone(zones, Decimal("2.9001"))["code"] == "SAFE"


def test_unknown_component_is_not_available():
    r, _ = run(components=COMPONENTS + [comp("ZPP", "made_up", "1", order=9)])
    assert r["ZPP"]["value"] is None
    assert "engine has none" in part(r["ZPP"], "made_up")["reason"]
