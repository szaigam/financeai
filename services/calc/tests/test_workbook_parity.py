"""Workbook-parity tests covering generic financial intelligence formulas (Inputs..X03)."""
from decimal import Decimal

from app.plugins import anomalies, assurance, corporate, overview, planning, scores, treasury


def _row(account_id, subtype, statement, section, normal_side, debit="0", credit="0", tag="OPERATING", is_debt=False):
    return {
        "account_id": account_id, "code": account_id, "name": account_id,
        "subtype": subtype, "statement": statement, "section": section,
        "normal_side": normal_side, "debit": debit, "credit": credit,
        "cash_flow_tag": tag, "is_debt": is_debt,
    }


def _fy14_bs():
    return [
        _row("1010", "CASH", "BS", "CURRENT_ASSET", "DEBIT", debit="400000", tag="CASH"),
        _row("1020", "SHORT_TERM_INVESTMENT", "BS", "CURRENT_ASSET", "DEBIT", debit="900000"),
        _row("1100", "RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", debit="180000"),
        _row("1200", "INVENTORY", "BS", "CURRENT_ASSET", "DEBIT", debit="20000"),
        _row("1510", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="100000", tag="INVESTING"),  # Building
        _row("1520", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="15000", tag="INVESTING"),   # Land
        _row("1530", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="0", tag="INVESTING"),       # Machine
        _row("2000", "PAYABLES", "BS", "CURRENT_LIABILITY", "CREDIT", credit="30000"),
        _row("2100", "SHORT_TERM_DEBT", "BS", "CURRENT_LIABILITY", "CREDIT", credit="100000", tag="FINANCING", is_debt=True),
        _row("2500", "LONG_TERM_DEBT", "BS", "NON_CURRENT_LIABILITY", "CREDIT", credit="1000000", tag="FINANCING", is_debt=True),
        _row("3000", "EQUITY", "BS", "EQUITY", "CREDIT", credit="15000", tag="FINANCING"),   # Common shares
        _row("3100", "EQUITY", "BS", "EQUITY", "CREDIT", credit="308750", tag="FINANCING"),  # Opening RE before FY14 NI 161,250
    ]


def _fy14_pl():
    return [
        _row("4000", "REVENUE", "PL", "REVENUE", "CREDIT", credit="1100000"),
        _row("5000", "COGS", "PL", "COGS", "DEBIT", debit="600000"),
        _row("6100", "OPEX", "PL", "OPEX", "DEBIT", debit="100000"),  # S&M
        _row("6200", "OPEX", "PL", "OPEX", "DEBIT", debit="50000"),   # R&D
        _row("6300", "OPEX", "PL", "OPEX", "DEBIT", debit="75000"),   # G&A
        _row("6900", "DEPRECIATION", "PL", "DEPRECIATION", "DEBIT", debit="5000", tag="NON_CASH"),
        _row("7100", "FINANCE_COST", "PL", "FINANCE_COST", "DEBIT", debit="55000"),
        _row("8000", "TAX", "PL", "TAX", "DEBIT", debit="53750"),
    ]


def _fy15_bs():
    return [
        _row("1010", "CASH", "BS", "CURRENT_ASSET", "DEBIT", debit="600000", tag="CASH"),
        _row("1020", "SHORT_TERM_INVESTMENT", "BS", "CURRENT_ASSET", "DEBIT", debit="900000"),
        _row("1100", "RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", debit="230000"),
        _row("1200", "INVENTORY", "BS", "CURRENT_ASSET", "DEBIT", debit="45000"),
        _row("1510", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="95000", tag="INVESTING"),
        _row("1520", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="25000", tag="INVESTING"),
        _row("1530", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="50000", tag="INVESTING"),
        _row("2000", "PAYABLES", "BS", "CURRENT_LIABILITY", "CREDIT", credit="35000"),
        _row("2100", "SHORT_TERM_DEBT", "BS", "CURRENT_LIABILITY", "CREDIT", credit="89250", tag="FINANCING", is_debt=True),
        _row("2500", "LONG_TERM_DEBT", "BS", "NON_CURRENT_LIABILITY", "CREDIT", credit="900000", tag="FINANCING", is_debt=True),
        _row("3000", "EQUITY", "BS", "EQUITY", "CREDIT", credit="75000", tag="FINANCING"),
        _row("3100", "EQUITY", "BS", "EQUITY", "CREDIT", credit="470000", tag="FINANCING"),  # Accumulated RE before FY15 NI 375,750
    ]


def _fy15_pl():
    return [
        _row("4000", "REVENUE", "PL", "REVENUE", "CREDIT", credit="1520500"),
        _row("5000", "COGS", "PL", "COGS", "DEBIT", debit="700000"),
        _row("6100", "OPEX", "PL", "OPEX", "DEBIT", debit="120000"),
        _row("6200", "OPEX", "PL", "OPEX", "DEBIT", debit="60000"),
        _row("6300", "OPEX", "PL", "OPEX", "DEBIT", debit="85000"),
        _row("6900", "DEPRECIATION", "PL", "DEPRECIATION", "DEBIT", debit="5000", tag="NON_CASH"),
        _row("7100", "FINANCE_COST", "PL", "FINANCE_COST", "DEBIT", debit="49500"),
        _row("8000", "TAX", "PL", "TAX", "DEBIT", debit="125250"),
    ]


def _fy15_bs_delta_movements():
    return [
        _row("1010", "CASH", "BS", "CURRENT_ASSET", "DEBIT", debit="200000", tag="CASH"),
        _row("1100", "RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", debit="50000", tag="OPERATING"),
        _row("1200", "INVENTORY", "BS", "CURRENT_ASSET", "DEBIT", debit="25000", tag="OPERATING"),
        _row("1510", "NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="60000", tag="INVESTING"),
        _row("2000", "PAYABLES", "BS", "CURRENT_LIABILITY", "CREDIT", credit="5000", tag="OPERATING"),
        _row("2100", "SHORT_TERM_DEBT", "BS", "CURRENT_LIABILITY", "CREDIT", debit="10750", tag="FINANCING", is_debt=True),
        _row("2500", "LONG_TERM_DEBT", "BS", "NON_CURRENT_LIABILITY", "CREDIT", debit="100000", tag="FINANCING", is_debt=True),
        _row("3000", "EQUITY", "BS", "EQUITY", "CREDIT", credit="60000", tag="FINANCING"),
    ]


def test_overview_and_ratios_closing_vs_average_parity():
    ov = overview.overview(overview.OverviewRequest(
        current={"label": "FY2015", "start": "2015-01-01", "end": "2015-12-31", "days_in_year": 365, "data_basis": "ANNUAL_LUMP_SUM", "movements": _fy15_pl(), "closing": _fy15_bs() + _fy15_pl()},
        previous={"label": "FY2014", "start": "2014-01-01", "end": "2014-12-31", "days_in_year": 365, "data_basis": "ANNUAL_LUMP_SUM", "movements": _fy14_pl(), "closing": _fy14_bs() + _fy14_pl()},
        months=[{"label": "2015-12", "start": "2015-12-01", "end": "2015-12-31", "period_days": 365, "data_basis": "ANNUAL_LUMP_SUM", "movements": _fy15_pl(), "closing": _fy15_bs() + _fy15_pl()}],
    ))
    assert ov["ratios"]["liquid_ratio"]["value"] == "12.0724"
    assert ov["ratios"]["liabilities_to_assets"]["value"] == "0.5266"
    assert ov["trend"]["monthly"][0]["dso"] == "55.2100"
    assert ov["current"]["data_basis"] == "ANNUAL_LUMP_SUM"

    defs = [
        {"ratio_key": "receivables_turnover", "label": "AR Turnover", "numerator_key": "revenue", "denominator_key": "receivables", "use_average": True},
        {"ratio_key": "inventory_turnover", "label": "Inv Turnover", "numerator_key": "cogs", "denominator_key": "inventory", "use_average": True},
        {"ratio_key": "payables_turnover", "label": "AP Turnover", "numerator_key": "cogs", "denominator_key": "payables", "use_average": True},
        {"ratio_key": "debt_service_cover", "label": "DSCR", "numerator_key": "ebitda", "denominator_key": "debt_service"},
        {"ratio_key": "dso", "label": "DSO", "numerator_key": "receivables", "denominator_key": "revenue", "times_days": True, "use_average": True},
    ]
    base_req = {
        "definitions": defs,
        "current": {"label": "FY2015", "start": "2015-01-01", "end": "2015-12-31", "movements": _fy15_pl(), "closing": _fy15_bs() + _fy15_pl(), "opening": _fy14_bs() + _fy14_pl(), "has_opening": True, "extras": {"scheduled_principal_repayment": "100000"}},
        "comparative": {"label": "FY2014", "start": "2014-01-01", "end": "2014-12-31", "movements": _fy14_pl(), "closing": _fy14_bs() + _fy14_pl(), "has_opening": False},
        "share_price": "45",
        "shares_outstanding": "100000",
    }
    avg_res = treasury.ratios(treasury.RatiosRequest.model_validate({**base_req, "basis": "default"}))
    by_k_avg = {r["ratio_key"]: r for r in avg_res["ratios"]}
    assert by_k_avg["receivables_turnover"]["value"] == "7.4171"
    assert by_k_avg["debt_service_cover"]["value"] == "3.7157"
    assert by_k_avg["debt_service_cover"]["source_basis"] == "ASSUMED_POLICY"
    assert avg_res["valuation_multiples"]["pe_ratio"] == "11.9760"
    assert avg_res["valuation_multiples"]["ev_to_ebitda"] == "7.1814"

    cls_res = treasury.ratios(treasury.RatiosRequest.model_validate({**base_req, "basis": "closing"}))
    by_k_cls = {r["ratio_key"]: r for r in cls_res["ratios"]}
    assert by_k_cls["receivables_turnover"]["value"] == "6.6109"
    assert by_k_cls["inventory_turnover"]["value"] == "15.5556"
    assert by_k_cls["dso"]["value"] == "55.2121"


def test_treasury_surplus_f08_parity():
    res = treasury.surplus_analysis(treasury.SurplusAnalysisRequest(
        cogs="700000", opex="265000", interest_expense="49500", tax_expense="125250",
        cash="600000", short_term_investments="900000", total_debt="989250",
        days_in_year=365, min_cash_days="30", effective_interest_rate="0.05",
        sti_market_yield="0.04", tax_rate="0.25",
    ))
    assert res["status"] == "COMPLETE"
    assert res["minimum_operating_cash"] == "93678.0822"
    assert res["surplus_liquidity"] == "1406321.9178"
    assert res["deployable_surplus_for_debt"] == "989250.0000"
    assert res["after_tax_debt_prepay_saving"] == "37096.8750"
    assert res["after_tax_sti_investment_return"] == "29677.5000"
    assert res["recommendation"] == "PREPAY_DEBT"


def test_scores_workbook_convention_altman_piotroski_beneish():
    models = [
        {"code": "ALTMAN_Z", "family": "ALTMAN", "label": "Altman Z", "method": "LINEAR", "intercept": "0", "higher_is_better": True, "years_required": 1, "sort_order": 1},
        {"code": "PIOTROSKI_F", "family": "PIOTROSKI", "label": "Piotroski F", "method": "SIGNALS", "intercept": "0", "higher_is_better": True, "years_required": 2, "sort_order": 2},
        {"code": "BENEISH_M", "family": "BENEISH", "label": "Beneish M", "method": "LINEAR", "intercept": "-4.84", "higher_is_better": False, "years_required": 2, "sort_order": 3},
    ]
    comps = [
        {"model_code": "ALTMAN_Z", "component_key": "working_capital_to_assets", "label": "X1", "coefficient": "1.2", "unit_code": "RATIO", "sort_order": 1},
        {"model_code": "ALTMAN_Z", "component_key": "retained_earnings_to_assets", "label": "X2", "coefficient": "1.4", "unit_code": "RATIO", "sort_order": 2},
        {"model_code": "ALTMAN_Z", "component_key": "ebit_to_assets", "label": "X3", "coefficient": "3.3", "unit_code": "RATIO", "sort_order": 3},
        {"model_code": "ALTMAN_Z", "component_key": "market_equity_to_liabilities", "label": "X4", "coefficient": "0.6", "unit_code": "RATIO", "sort_order": 4},
        {"model_code": "ALTMAN_Z", "component_key": "sales_to_assets", "label": "X5", "coefficient": "1.0", "unit_code": "RATIO", "sort_order": 5},
        *[
            {"model_code": "PIOTROSKI_F", "component_key": k, "label": k, "unit_code": "RATIO", "sort_order": idx}
            for idx, k in enumerate(["roa_positive", "cfo_positive", "roa_improved", "accrual", "leverage_fell", "liquidity_improved", "no_equity_issued", "margin_improved", "turnover_improved"], 1)
        ],
        *[
            {"model_code": "BENEISH_M", "component_key": k, "label": k, "coefficient": c, "unit_code": "RATIO", "sort_order": idx}
            for idx, (k, c) in enumerate([("dsri", "0.920"), ("gmi", "0.528"), ("aqi", "0.404"), ("sgi", "0.892"), ("depi", "0.115"), ("sgai", "-0.172"), ("lvgi", "-0.327"), ("tata", "4.679")], 1)
        ],
    ]
    res = scores.scores(scores.ScoresRequest.model_validate({
        "models": models, "components": comps,
        "years": [
            {"label": "FY2015", "start": "2015-01-01", "end": "2015-12-31", "movements": _fy15_pl() + _fy15_bs_delta_movements(), "closing": _fy15_bs() + _fy15_pl(), "opening": _fy14_bs() + _fy14_pl(), "has_opening": True},
            {"label": "FY2014", "start": "2014-01-01", "end": "2014-12-31", "movements": _fy14_pl(), "closing": _fy14_bs() + _fy14_pl(), "has_opening": False},
        ],
        "history_start": "2014-01-01",
        "retained_earnings_accounts": ["3100"],
        "ppe_accounts": ["1510", "1520", "1530"],
        "land_accounts": ["1520"],
        "rd_accounts": ["6200"],
        "share_price": "45",
        "shares_outstanding": "100000",
        "convention": "workbook",
    }))
    by_code = {s["code"]: s for s in res["scores"]}
    assert by_code["ALTMAN_Z"]["value"] == "5.9791"
    assert by_code["PIOTROSKI_F"]["points"] == 7
    assert by_code["PIOTROSKI_F"]["tested"] == 9
    ben_parts = {c["key"]: c["value"] for c in by_code["BENEISH_M"]["components"]}
    assert ben_parts["aqi"] == "1.0000"
    assert ben_parts["depi"] == "1.4286"
    assert ben_parts["sgai"] == "0.8475"
    assert Decimal(by_code["BENEISH_M"]["value"]) < Decimal("-1.97")


def test_corporate_c02_c05_c06_parity():
    c02 = corporate.run_model(corporate.ModelRequest(engine="CAPITAL_STRUCTURE", assumptions={
        "total_debt": "989250", "book_equity": "920750", "market_equity": "4500000",
        "risk_free_rate": "4.5", "levered_beta": "1.2", "equity_risk_premium": "6", "tax_rate": "25",
    }))
    fig_c02 = {f["label"]: f["value"] for f in c02["summary"]}
    assert fig_c02["Unlevered beta (βU)"] == "1.0302"
    assert fig_c02["Optimal Debt / Capital"] == "30.00"

    c05 = corporate.run_model(corporate.ModelRequest(engine="DEBT_FINANCING", assumptions={
        "ebitda": "555500", "total_debt": "989250", "max_debt_ebitda": "3", "new_capital_needed": "500000",
        "new_debt_rate": "7", "equity_issue_price": "45", "existing_ebit": "657653.60",
        "return_on_new_capital": "20", "existing_interest": "49462.50", "existing_shares": "100000", "tax_rate": "25",
    }))
    fig_c05 = {f["label"]: f["value"] for f in c05["summary"]}
    assert fig_c05["Incremental debt headroom"] == "677250.00"
    assert fig_c05["Indifference EBIT"] == "399462.50"

    c06 = corporate.run_model(corporate.ModelRequest(engine="EVA", assumptions={
        "ebit": "550500", "tax_rate": "25", "total_debt": "989250", "book_equity": "920750",
        "cash": "600000", "short_term_investments": "900000", "wacc": "10.22830158947",
        "net_income": "375750", "total_assets": "1945000", "market_cap": "4500000",
    }))
    fig_c06 = {f["label"]: f["value"] for f in c06["summary"]}
    assert fig_c06["NOPAT"] == "412875.00"
    assert fig_c06["Invested capital"] == "410000.00"
    assert fig_c06["Market value added (MVA)"] == "3579250.00"


def test_planning_f03_f10_f05_f11_parity():
    f03 = planning.flexed_bridge(planning.FlexedBridgeRequest(lines=[
        {"key": "rev", "label": "Revenue", "prior_actual": "1100000", "actual": "1520500", "budget_growth": "0.30", "cost_behavior": "REVENUE"},
        {"key": "cogs", "label": "COGS", "prior_actual": "600000", "actual": "700000", "budget_growth": "0.25", "cost_behavior": "VARIABLE"},
        {"key": "sm", "label": "S&M", "prior_actual": "100000", "actual": "120000", "budget_growth": "0.15", "cost_behavior": "FIXED"},
        {"key": "rd", "label": "R&D", "prior_actual": "50000", "actual": "60000", "budget_growth": "0.15", "cost_behavior": "FIXED"},
        {"key": "ga", "label": "G&A", "prior_actual": "75000", "actual": "85000", "budget_growth": "0.10", "cost_behavior": "FIXED"},
    ]))
    assert f03["ebitda_bridge"]["budget_ebitda"] == "425000.0000"
    assert f03["ebitda_bridge"]["volume_variance"] == "43034.9650"
    assert f03["ebitda_bridge"]["check_vs_actual"] == "0.0000"

    f05 = planning.scenario_suite(planning.ScenarioSuiteRequest(
        base_revenue="1520500", base_depreciable_ppe="145000", base_land="25000", base_total_debt="989250",
        base_cash="600000", base_sti="900000", base_ar="230000", base_inventory="45000", base_ap="35000",
        base_retained_earnings="845750", base_share_capital="75000",
        terminal_growth="0.04", depreciation_rate="0.07", tax_rate="0.25", payout_ratio="0",
        scheduled_debt_repayment="100000", shares_outstanding="100000",
        tornado_shift_pct="10", grid_growth_pct=["0", "10", "20", "30", "40"], grid_margin_steps_pp=["-4", "-2", "0", "2", "4"],  # the workbook's F11 design
        scenarios={
            "BASE": {"rev_growth_y1": "0.20", "growth_fade": "0.03", "gross_margin": "0.54", "sm_pct": "0.079", "rd_pct": "0.039", "ga_pct": "0.056", "capex_pct": "0.03", "dso": "55", "dio": "23", "dpo": "18", "interest_rate": "0.05"},
            "BEST": {"rev_growth_y1": "0.28", "growth_fade": "0.03", "gross_margin": "0.56", "sm_pct": "0.075", "rd_pct": "0.039", "ga_pct": "0.052", "capex_pct": "0.035", "dso": "50", "dio": "20", "dpo": "20", "interest_rate": "0.045"},
        },
    ))
    assert f05["projection"][0]["revenue"] == "1824600.0000"
    assert f05["projection"][0]["ebitda"] == "667803.6000"
    assert f05["scenario_y1_comparison"]["BASE"]["net_income"] == "456143.3250"
    assert f05["tornado"][0]["driver"] == "gross_margin"

    f10 = planning.afn_growth(planning.AFNGrowthRequest(
        net_income="375750", equity="920750", total_assets="1945000", short_term_investments="900000",
        payables="35000", revenue_s0="1520500", revenue_s1="1824600",
        net_margin_s1=str(Decimal(f05["projection"][0]["net_income"]) / Decimal(f05["projection"][0]["revenue"])),
        payout_ratio="0", planned_growth="0.20", target_horizon_revenue="3500000",
        forecast_horizon_revenue=f05["projection"][4]["revenue"],
    ))
    assert f10["sgr_pct"] == "68.94"
    assert f10["igr_pct"] == "23.94"
    assert f10["afn"] == "-254143.3250"


def test_assurance_r07_r08_and_anomalies_r09_parity():
    r08 = assurance.schedule_iii(assurance.ScheduleIIIRequest(
        current={"label": "FY2015", "current_assets": "1775000", "current_liabilities": "124250", "total_debt": "989250", "total_equity": "920750", "total_assets": "1945000", "revenue": "1520500", "cogs": "700000", "net_income": "375750", "depreciation": "5000", "interest_expense": "49500", "ebit": "550500", "inventory": "45000", "receivables": "230000", "payables": "35000", "short_term_investments": "900000", "principal_repaid": "110750"},
        comparative={"label": "FY2014", "current_assets": "1500000", "current_liabilities": "130000", "total_debt": "1100000", "total_equity": "485000", "total_assets": "1615000", "revenue": "1100000", "cogs": "600000", "net_income": "161250", "depreciation": "5000", "interest_expense": "55000", "ebit": "270000", "inventory": "20000", "receivables": "180000", "payables": "30000", "short_term_investments": "900000", "principal_repaid": "100000"},
    ))
    by_k = {r["key"]: r for r in r08["ratios"]}
    assert by_k["dscr"]["current"] == "2.6849"
    assert by_k["payables_turnover"]["current"] == "22.3077"
    assert by_k["roe"]["current"] == "0.5346"
    assert r08["explain_count"] == 6

    r07 = assurance.audit_materiality(assurance.AuditMaterialityRequest(
        profit_before_tax="501000", net_income="375750", tax_expense="125250",  # 25%, as R09
        materiality_pct="0.05", pm_pct="0.75", trivial_pct="0.05",
        current_ppe="45000", prior_ppe="0",  # additions 45,000 + depreciation 5,000 = 50,000
        prior_depreciation="5000", current_depreciation="5000", depreciation_rate="0.10",
        ar_prior="180000", ar_balance="230000", ar_ecl_provision="0", suggested_ecl_amount="10005",
        share_capital_change="60000", shares_prior="100000", shares_current="100000",
        interest_expense="49500", current_debt="989250", prior_debt="1100000", facility_rates=["5"],  # average 1,044,625
        sti_balance="900000", sti_income="0", sti_yield="0.04",
    ))
    assert r07["overall_materiality"] == "25050.0000"
    assert r07["performance_materiality"] == "18787.5000"
    assert r07["adjusted_net_income"] == "364496.2500"
    assert r07["aggregate_vs_materiality"] == "Within"

    r09 = anomalies.statement_movements(anomalies.StatementMovementsRequest(
        lines=[
            {"key": "revenue", "label": "Revenue", "statement": "PL", "prior": "1100000", "current": "1520500"},
            {"key": "cogs", "label": "COGS", "statement": "PL", "prior": "600000", "current": "700000"},
            {"key": "ap", "label": "Accounts payable", "statement": "BS", "prior": "30000", "current": "35000"},
        ],
        amount_threshold="18787.50", pct_threshold="0.25", consistency_tolerance="0.0025",  # the workbook's R09 thresholds
        interest_expense="49500", opening_debt="1100000",
        closing_debt="989250", stated_interest_rate="0.05", tax_expense="125250",
        profit_before_tax="501000", statutory_tax_rate="0.25",
    ))
    assert r09["flagged_count"] == 1
    assert r09["movements"][0]["status"] == "Investigate"
    assert r09["consistency_checks"][0]["status"] == "Investigate"
    assert r09["consistency_checks"][1]["status"] == "OK"


def test_audit_materiality_assumes_no_depreciation_rate_or_benchmark():
    req = dict(profit_before_tax="501000", net_income="375750", tax_expense="125250", materiality_pct="0.05", pm_pct="0.75", trivial_pct="0.05",
               current_ppe="45000", prior_ppe="0", prior_depreciation="5000", current_depreciation="5000")
    out = assurance.audit_materiality(assurance.AuditMaterialityRequest(**req))
    fa = next(f for f in out["findings"] if f["code"] == "AF-FA")
    # Without a depreciation rate the finding is raised for review but not sized on an assumed 10%.
    assert fa["impact"] == "0.0000" and fa["status"] == "Review" and "depreciation rate" in fa["description"]
    assert out["effective_tax_rate"] == "25.00"
    try:
        assurance.AuditMaterialityRequest(**{k: v for k, v in req.items() if k != "materiality_pct"})
        raise AssertionError("materiality must be supplied")
    except Exception as e:  # pydantic validation error
        assert "materiality_pct" in str(e)


def test_scenarios_are_built_from_configured_rules_and_user_values():
    base = {"rev_growth_y1": "0.20", "growth_fade": "0.03", "gross_margin": "0.94", "sm_pct": "0.079", "rd_pct": "0.039", "ga_pct": "0.05",
            "capex_pct": "0.03", "dso": "55", "dio": "23", "dpo": "18", "interest_rate": "0.05"}
    req = dict(base_revenue="1000", base_depreciable_ppe="100", base_total_debt="0", base_cash="100", base_ar="50", base_inventory="10", base_ap="10",
               base_retained_earnings="100", base_share_capital="10", terminal_growth="0.02", depreciation_rate="0.1", tax_rate="0.25",
               tornado_shift_pct="10", grid_growth_pct=["0"], grid_margin_steps_pp=["0"], scenarios={"BASE": base})
    shocks = [{"scenario": "BEST", "driver": "gross_margin", "method": "ADD", "value": "0.02", "cap": "0.95"},
              {"scenario": "BEST", "driver": "ga_pct", "method": "MULTIPLY", "value": "0.9"},
              {"scenario": "WORST", "driver": "rev_growth_y1", "method": "ADD", "value": "-0.05"}]
    out = planning.scenario_suite(planning.ScenarioSuiteRequest(**req, shocks=shocks, overrides={"WORST": {"dso": "70"}}, active_scenario="BEST"))
    assert set(out["scenario_y1_comparison"]) == {"BASE", "BEST", "WORST"}
    # BEST revenue Y1 is unchanged (growth not shocked); its margin is capped at 95%, not 96%.
    best = planning.scenario_suite(planning.ScenarioSuiteRequest(**req, shocks=shocks, active_scenario="BEST"))
    assert best["projection"][0]["revenue"] == "1200.0000"
    worst = planning.scenario_suite(planning.ScenarioSuiteRequest(**req, shocks=shocks, active_scenario="WORST"))
    assert worst["projection"][0]["revenue"] == "1150.0000"  # 20% - 5 points
    # With no rules and no user values there is only the base case: nothing is invented.
    assert set(planning.scenario_suite(planning.ScenarioSuiteRequest(**req))["scenario_y1_comparison"]) == {"BASE"}
