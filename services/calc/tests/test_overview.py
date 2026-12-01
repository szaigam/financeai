from app.plugins.overview import OverviewRequest, overview


SECTION = {"CASH": "CURRENT_ASSET", "INVENTORY": "CURRENT_ASSET", "PAYABLES": "CURRENT_LIABILITY"}


def row(code, subtype, side, debit="0", credit="0", tag="OPERATING"):
    statement = "PL" if subtype in ("REVENUE", "OPEX", "COGS", "FINANCE_COST") else "BS"
    return {"account_id": code, "code": code, "name": code, "statement": statement, "section": SECTION.get(subtype, subtype), "subtype": subtype,
            "normal_side": side, "debit": debit, "credit": credit, "cash_flow_tag": tag}


def period(label, revenue, opex, cash, payables="0"):
    movements = [row("4000", "REVENUE", "CREDIT", credit=revenue), row("6000", "OPEX", "DEBIT", debit=opex)]
    closing = [
        row("1000", "CASH", "DEBIT", debit=cash, tag="CASH"), row("2000", "PAYABLES", "CREDIT", credit=payables),
        row("4000", "REVENUE", "CREDIT", credit=revenue), row("6000", "OPEX", "DEBIT", debit=opex),
    ]
    return {"label": label, "start": f"{label}-01", "end": f"{label}-28", "movements": movements, "closing": closing}


def request(current=None, months=None, **extra):
    months = months or [period("2026-01", "100", "60", "1000"), period("2026-02", "120", "70", "1050"), period("2026-03", "150", "90", "1110"), period("2026-04", "200", "100", "1210")]
    return OverviewRequest(
        current=current or period("2026-04", "200", "100", "1210", payables="300"), previous=period("2026-03", "150", "90", "1110", payables="250"),
        months=months, quarter_starts=["2026-01-01", "2026-04-01"], year_starts=["2026-01-01"], **extra,
    )


def test_kpis_compare_with_the_previous_range():
    r = overview(request())
    assert r["kpis"]["revenue"] == {"value": "200.0000", "previous": "150.0000", "change_pct": "33.33"}
    assert r["kpis"]["net_income"]["value"] == "100.0000"
    assert r["margins"]["net_margin"] == {"value": "50.00", "previous": "40.00", "change_pp": "10.00"}


def test_reports_operating_expenses_and_debt_for_the_statement_summary():
    r = overview(request())
    assert r["current"]["operating_expenses"] == "100.0000"
    assert r["previous"]["operating_expenses"] == "90.0000"
    assert r["current"]["total_debt"] == "0.0000"


def test_compares_the_measures_asked_for_and_ratio_changes():
    r = overview(request(summary_measures=["revenue", "operating_expenses", "cash", "no_such_measure"]))
    assert r["summary"][0] == {"measure": "revenue", "current": "200.0000", "previous": "150.0000", "change": "50.0000", "change_pct": "33.33"}
    assert r["summary"][1]["change"] == "10.0000"
    assert r["summary"][2]["change"] == "100.0000"
    assert r["summary"][3]["current"] is None, "an unknown measure is reported as unavailable, not zero"
    assert r["ratios"]["net_margin"] == {"value": "50.00", "previous": "40.00", "change": "10.00"}
    assert r["ratios"]["current_ratio"]["value"] is not None


def test_quarters_add_up_flows_and_keep_closing_balances():
    q = overview(request())["trend"]["quarterly"]
    assert [x["label"] for x in q] == ["2026-01 to 2026-03", "2026-04"]
    assert q[0]["revenue"] == "370.0000", "flows are added"
    assert q[0]["cash"] == "1110.0000", "balances are taken at the quarter's last month"
    assert overview(request())["trend"]["yearly"][0]["revenue"] == "570.0000"


def test_runway_only_when_cash_is_falling():
    assert overview(request())["runway"]["status"] == "GENERATING"
    months = [period("2026-01", "0", "0", "1000"), period("2026-02", "0", "0", "900"), period("2026-03", "0", "0", "800"), period("2026-04", "0", "0", "700")]
    r = overview(request(current=months[-1], months=months))["runway"]
    assert r["status"] == "BURNING"
    assert r["months"] == "7.0", "700 of cash falling 100 a month"


def test_health_score_from_its_rules():
    rules = [
        {"key": "liquidity", "label": "Current ratio", "metric": "current_ratio", "good": "1.5", "weak": "1.0", "higher_is_better": True, "weight": "50"},
        {"key": "profit", "label": "Net margin", "metric": "net_margin", "good": "20", "weak": "0", "higher_is_better": True, "weight": "50"},
    ]
    bands = [{"label": "Healthy", "min_score": "70", "tone": "positive"}, {"label": "Watch", "min_score": "40", "tone": "warning"}, {"label": "At risk", "min_score": "0", "tone": "negative"}]
    h = overview(request(health_rules=rules, health_bands=bands))["health"]
    # Current ratio 1210 / 300 = 4.03, beyond good: 50. Net margin 50%, beyond good: 50. Score 100.
    assert h["score"] == "100"
    assert h["band"] == "Healthy"
    h = overview(request(current=period("2026-04", "200", "190", "330", payables="300"), health_rules=rules, health_bands=bands))["health"]
    # Current ratio 1.1: a fifth of the way from 1.0 to 1.5, so 10 points. Net margin 5%: a quarter of the way to 20, so 12.5.
    # 22.5 of 100, and the engine rounds halves up.
    assert h["score"] == "23"
    assert [c["score"] for c in h["components"]] == ["10.0", "12.5"]
    assert h["band"] == "At risk"


def test_no_score_when_most_parts_cannot_be_measured():
    rules = [
        {"key": "liquidity", "label": "Current ratio", "metric": "current_ratio", "good": "1.5", "weak": "1.0", "higher_is_better": True, "weight": "70"},
        {"key": "profit", "label": "Net margin", "metric": "net_margin", "good": "20", "weak": "0", "higher_is_better": True, "weight": "30"},
    ]
    only_profit = {"label": "2026-04", "start": "2026-04-01", "end": "2026-04-28", "movements": [row("4000", "REVENUE", "CREDIT", credit="100")], "closing": []}
    h = overview(request(current=only_profit, health_rules=rules))["health"]
    assert h["score"] is None, "30 of 100 measured is too little to score"
    assert h["reason"]


def test_24_executive_kpis():
    req = request()
    r = overview(req)
    kpis = r["kpis"]
    required_24 = [
        "gross_revenue", "sales_returns", "discounts", "net_revenue",
        "cogs", "gross_profit", "gross_profit_margin",
        "ebitda", "ebitda_margin", "ebit", "ebit_margin",
        "profit_before_tax", "income_tax", "net_income", "net_profit_margin",
        "total_assets", "total_liabilities", "total_equity",
        "cash", "operating_cash_flow", "working_capital",
        "net_debt", "current_ratio", "quick_ratio",
    ]
    for key in required_24:
        assert key in kpis, f"Missing required KPI: {key}"
        assert "value" in kpis[key]
        assert "previous" in kpis[key]
        assert "change_pct" in kpis[key]

    assert kpis["net_revenue"]["value"] == "200.0000"
    assert kpis["net_income"]["value"] == "100.0000"
    assert kpis["cash"]["value"] == "1210.0000"
    assert kpis["working_capital"]["value"] == "910.0000"


def test_balance_sheet_summary_and_validation():
    # Unbalanced scenario (mock dataset without equity accounts)
    r = overview(request())
    bs = r["balance_sheet_summary"]
    assert "assets" in bs
    assert "liabilities" in bs
    assert "equity" in bs
    assert "validation" in bs
    assert bs["validation"]["is_balanced"] is False
    assert bs["validation"]["difference"] == "810.0000"
    assert bs["assets"]["total_assets"] == "1210.0000"
    assert bs["liabilities"]["total_current_liabilities"] == "300.0000"

    # Balanced scenario: with 810 equity to balance 1210 assets = 300 liabilities + 100 net income + 810 equity
    balanced_period = period("2026-04", "200", "100", "1210", payables="300")
    balanced_period["closing"].append(row("3000", "EQUITY", "CREDIT", credit="810"))
    r_balanced = overview(request(current=balanced_period))
    bs_bal = r_balanced["balance_sheet_summary"]["validation"]
    assert bs_bal["is_balanced"] is True
    assert bs_bal["difference"] == "0.0000"


def test_profitability_waterfall_and_expense_analytics():
    r = overview(request())
    wf = r["profitability_waterfall"]
    steps = [s["step"] for s in wf]
    assert "Net Revenue" in steps
    assert "Gross Profit" in steps
    assert "EBITDA" in steps
    assert "Net Income" in steps

    exp = r["expense_analytics"]
    assert "composition" in exp
    assert "top_accounts" in exp
    assert exp["composition"]["operating_expenses"] == "100.0000"


def test_working_capital_details_and_ratios():
    r = overview(request())
    wc = r["working_capital_details"]
    assert wc["working_capital"] == "910.0000"
    assert wc["current_ratio"] == "4.0333"
    assert "quick_ratio" in wc
    assert "cash_ratio" in wc
    assert "net_debt" in wc
    assert "cash_conversion_cycle" in wc


def test_net_debt_subtracts_short_term_investments_and_allows_net_cash():
    p = period("2026-04", "200", "100", "600")
    p["closing"].extend([
        {**row("1270", "SHORT_TERM_INVESTMENT", "DEBIT", debit="900", tag="INVESTING"), "section": "CURRENT_ASSET"},
        {**row("2410", "SHORT_TERM_DEBT", "CREDIT", credit="89.25", tag="FINANCING"), "section": "CURRENT_LIABILITY", "is_debt": True},
        {**row("2500", "LONG_TERM_DEBT", "CREDIT", credit="900", tag="FINANCING"), "section": "NON_CURRENT_LIABILITY", "is_debt": True},
    ])
    r = overview(request(current=p))
    # 989.25 debt - 600 cash - 900 short-term investments = -510.75 (net cash position)
    assert r["kpis"]["net_debt"]["value"] == "-510.7500"
    assert r["working_capital_details"]["net_debt"] == "-510.7500"




RULES = [
    {"metric": "revenue", "title": "Revenue", "kind": "CHANGE", "rise_is_bad": False, "threshold_pct": "5", "calculation": "change"},
    {"metric": "opex", "title": "Operating expenses", "kind": "CHANGE", "rise_is_bad": True, "threshold_pct": "5", "calculation": "change"},
    {"metric": "operating_cash_flow", "title": "Operating cash flow", "kind": "NEGATIVE", "rise_is_bad": False, "threshold_pct": "0", "calculation": "cash"},
]


def test_observations_compare_the_same_ranges_as_the_cards():
    # Revenue 200 against 150 is +33.33%; operating expenses 100 against 90 is +11.11%, unfavourable.
    r = overview(request(rules=RULES))
    found = {o["metric"]: o for o in r["observations"]}
    assert found["revenue"]["title"] == "Revenue rose 33.33% in 2026-04 against 2026-03"
    assert found["revenue"]["severity"] == "positive"
    assert found["opex"]["change_pct"] == "11.11" and found["opex"]["severity"] == "warning"


def test_no_cash_flow_for_a_first_uploaded_position():
    current = period("2026-04", "200", "100", "1210", payables="300")
    current["opening_unknown"] = True
    r = overview(request(current=current, rules=RULES))
    assert r["current"]["operating_cash_flow"] is None and r["current"]["net_cash_flow"] is None
    assert not any(o["metric"] == "operating_cash_flow" for o in r["observations"]), "no finding on a figure that does not exist"


def test_annual_statements_group_years_from_every_month_and_give_no_monthly_runway():
    months = [period("2026-01", "100", "60", "1000"), period("2026-02", "120", "70", "1050"), period("2026-03", "150", "90", "1110"),
              {**period("2026-04", "200", "100", "1210"), "data_basis": "ANNUAL_LUMP_SUM"}]
    r = overview(request(months=months, months_shown=2))
    assert [m["label"] for m in r["trend"]["monthly"]] == ["2026-03", "2026-04"], "the monthly views show the latest months"
    assert r["trend"]["yearly"][0]["revenue"] == "570.0000", "years add up every month sent"
    assert r["runway"]["status"] == "ANNUAL_DATA" and r["runway"]["months"] is None


def test_expense_shares_are_worked_out_in_the_engine_and_withheld_without_a_positive_total():
    # Expenses 100 of operating expenses only: OPEX is 100% of the total and every other part 0.0%.
    e = overview(request())["expense_analytics"]
    assert e["composition_share_pct"]["operating_expenses"] == "100.0"
    assert e["composition_share_pct"]["cogs"] == "0.0"
    assert e["top_accounts"][0]["share_pct"] == "100.0"
    # Two expense accounts of 30 and 10: 75.0% and 25.0%, by hand.
    two = period("2026-04", "200", "30", "1210")
    two["movements"].append(row("6100", "OPEX", "DEBIT", debit="10"))
    two["closing"].append(row("6100", "OPEX", "DEBIT", debit="10"))
    shares = {a["code"]: a["share_pct"] for a in overview(request(current=two))["expense_analytics"]["top_accounts"]}
    assert shares == {"6000": "75.0", "6100": "25.0"}
    # No expenses at all: no share is given rather than a division by zero or a 0%.
    none = period("2026-04", "200", "0", "1210")
    e = overview(request(current=none))["expense_analytics"]
    assert e["composition_share_pct"]["operating_expenses"] is None
