"""Figures below were worked by hand or from the textbook closed form, independently of the code."""
from decimal import Decimal

from app.plugins.corporate import ModelRequest, irr, mirr, npv, payback, run_model, xirr

D = Decimal


def run(engine, **assumptions):
    return run_model(ModelRequest(engine=engine, assumptions=assumptions))


def value(out, label):
    return next(f["value"] for f in out["summary"] if f["label"] == label)


def test_npv_matches_hand_figure():
    # -1000 + 500/1.1 + 500/1.21 + 500/1.331 = 243.4259...
    assert round(npv(D("0.1"), [D(-1000), D(500), D(500), D(500)]), 4) == D("243.4260")


def test_irr_solves_a_known_case():
    # -1000, then 1100 a year later, is exactly 10%.
    assert round(irr([D(-1000), D(1100)]), 8) == D("0.10000000")
    # Annuity of 500 for 3 years on 1000 has an IRR of 23.3752%.
    assert round(irr([D(-1000), D(500), D(500), D(500)]) * 100, 3) == D("23.375")


def test_irr_reports_no_solution_rather_than_guessing():
    assert irr([D(100), D(100)]) is None
    assert irr([D(-100), D(-100)]) is None


def test_mirr_matches_the_closed_form():
    # FV of inflows at 10%: 500*1.21 + 500*1.1 + 500 = 1655, so (1 + MIRR)^3 = 1.655.
    assert round((1 + mirr([D(-1000), D(500), D(500), D(500)], D("0.1"), D("0.1"))) ** 3, 8) == D("1.65500000")


def test_xirr_over_exactly_one_year():
    from datetime import date
    assert round(xirr([D(-1000), D(1100)], [date(2025, 1, 1), date(2026, 1, 1)]), 6) == D("0.100000")


def test_payback_interpolates_and_reports_never():
    assert payback([D(-1000), D(400), D(400), D(400)]) == D("2.5")
    assert payback([D(-1000), D(100)]) is None


def test_capital_budget_flags_multiple_sign_changes():
    out = run("CAPITAL_BUDGET", cash_flows="-100,300,-250", discount_rate="10")
    assert out["valid"]
    assert any("more than one IRR" in w for w in out["warnings"])


def test_capital_budget_with_eva():
    out = run("CAPITAL_BUDGET", cash_flows="-1000,1100", discount_rate="10", nopat="150", invested_capital="1000", wacc="10")
    assert value(out, "Return on invested capital") == "15.00"
    assert value(out, "Economic value added") == "50.00"


def test_capm_and_wacc():
    # Ke = 4 + 1.2*5 = 10%. Kd after tax = 6*(1-0.25) = 4.5%. 60/40 = 6 + 1.8 = 7.8%.
    out = run("WACC", risk_free_rate="4", beta="1.2", equity_risk_premium="5", pre_tax_cost_of_debt="6", tax_rate="25", equity_value="600", debt_value="400")
    assert value(out, "Cost of equity (CAPM)") == "10.00"
    assert value(out, "WACC") == "7.80"


def test_dcf_perpetuity_by_hand():
    # FCF 100 for 2 years, 10% WACC, 0% growth. PV = 90.9091 + 82.6446 = 173.5537. TV = 100/0.1 = 1000, PV = 826.4463. EV = 1000.
    out = run("DCF", free_cash_flows="100,100", wacc="10", terminal_method="PERPETUITY", terminal_growth="0", net_debt="200", sensitivity_wacc_step="1", sensitivity_growth_step="0.5", shares_outstanding="10")
    assert value(out, "Enterprise value") == "1000.00"
    assert value(out, "Equity value") == "800.00"
    assert value(out, "Value per share") == "80.00"
    assert len(out["tables"][1]["rows"]) == 5


def test_dcf_exit_multiple_by_hand():
    # TV = 50*10 = 500, PV at 10% over 1 year = 454.5455. FCF PV = 90.9091. EV = 545.4545.
    out = run("DCF", free_cash_flows="100", wacc="10", terminal_method="EXIT_MULTIPLE", terminal_metric="50", exit_multiple="10")
    assert value(out, "Enterprise value") == "545.45"


def test_dcf_refuses_growth_at_or_above_wacc():
    out = run("DCF", free_cash_flows="100", wacc="5", terminal_method="PERPETUITY", terminal_growth="5")
    assert out["valid"] is False
    assert "WACC must exceed" in out["message"]


PEERS = [
    {"name": "A", "enterprise_value": "1000", "equity_value": "800", "revenue": "500", "ebitda": "100", "ebit": "80", "net_income": "40"},
    {"name": "B", "enterprise_value": "1200", "equity_value": "1000", "revenue": "400", "ebitda": "100", "ebit": "100", "net_income": "50"},
    {"name": "C", "enterprise_value": "900", "equity_value": "700", "revenue": "300", "ebitda": "60", "ebit": "-5", "net_income": "-10"},
    {"name": "D", "enterprise_value": "1500", "equity_value": "1300", "revenue": "500", "ebitda": "150", "net_income": "65"},
]


def test_peer_quartiles_interpolate_like_a_spreadsheet():
    # EV/EBITDA 10, 12, 15, 10 sorted 10, 10, 12, 15: Q1 at rank 0.75 = 10, median at 1.5 = 11, Q3 at 2.25 = 12 + 3 x 0.25 = 12.75.
    out = run("PEERS", peers=PEERS, target_revenue="200", target_ebitda="40", net_debt="50")
    stats = {s["code"]: s for s in out["detail"]["stats"]}
    assert [stats["ev_ebitda"][k] for k in ("min", "q1", "median", "q3", "max")] == ["10.00", "10.00", "11.00", "12.75", "15.00"]
    # A loss-making peer gives no EV/EBIT or P/E; C and D lack them, so only A and B count.
    assert stats["ev_ebit"]["count"] == 2 and stats["ev_ebit"]["median"] == "12.25"
    assert stats["pe"]["count"] == 3


def test_peer_implied_value_by_hand():
    # Revenue 200: 2.75x / 3x / 3x = 550 / 600 / 600. EBITDA 40: 10x / 11x / 12.75x = 400 / 440 / 510.
    # Average 475 / 520 / 555; less net debt 50 gives equity 425 / 470 / 505.
    out = run("PEERS", peers=PEERS, target_revenue="200", target_ebitda="40", net_debt="50", target_enterprise_value="480")
    d = out["detail"]
    assert d["enterprise_value"] == {"low": "475.00", "mid": "520.00", "high": "555.00"}
    assert d["equity_value"]["mid"] == "470.00"
    assert out["range"] == {"low": "425.00", "high": "505.00"}
    # The target at 480 is 2.4x revenue (20% below the 3.0x median) and 12x EBITDA (9.09% above 11x).
    comparison = {c["code"]: c for c in d["comparison"]}
    assert (comparison["ev_revenue"]["target"], comparison["ev_revenue"]["vs_median"]) == ("2.40", "-20.00")
    assert comparison["ev_ebitda"]["vs_median"] == "9.09"
    assert comparison["pe"]["target"] is None


def test_every_valuation_reports_the_same_four_figures():
    dcf = run("DCF", free_cash_flows="100,100", wacc="10", terminal_method="PERPETUITY", terminal_growth="0", net_debt="200")
    assert dcf["valuation"]["enterprise_value"] == "1000.00" and dcf["valuation"]["equity_value"] == "800.00" and dcf["valuation"]["bridge"] == "200.00"
    peers = run("PEERS", peers=PEERS, target_revenue="200", target_ebitda="40", net_debt="50")
    assert peers["valuation"] == {"enterprise_value": "520.00", "equity_value": "470.00", "low": "425.00", "high": "505.00", "bridge": "50.00"}


def test_blend_weights_by_hand():
    from app.plugins.corporate import BlendMethod, BlendRequest, blend
    methods = [
        BlendMethod(key="dcf", enterprise_value=D(500), equity_value=D(380), low=D(350), high=D(400), bridge=D(120), weight=D(60)),
        BlendMethod(key="comps", enterprise_value=D(470), equity_value=D(350), low=D(330), high=D(370), bridge=D(120), weight=D(40)),
    ]
    out = blend(BlendRequest(methods=methods, offer=D(520), metrics={"ebitda": D(40), "revenue": D(0)}, shares=D(10)))
    assert out["implied_multiples"] == {"ebitda": "12.20"}  # 488 / 40; no revenue given
    assert out["per_share"] == "36.80"  # equity 368 over 10 shares
    # EV 0.6 x 500 + 0.4 x 470 = 488. Range 0.6 x 470 + 0.4 x 450 = 462 to 0.6 x 520 + 0.4 x 490 = 508. The offer of 520 is above it.
    assert out["blended"] == {"enterprise_value": "488.00", "equity_value": "368.00", "low": "462.00", "high": "508.00", "bridge": "120.00"}  # 488 - 368
    assert [m["weighted_enterprise_value"] for m in out["methods"]] == ["300.00", "188.00"]
    assert out["offer"]["position"] == "ABOVE" and out["offer"]["premium"] == "6.56"
    methods[1].weight = D(30)
    assert blend(BlendRequest(methods=methods))["valid"] is False
    for m in methods:
        m.weight = None
    assert blend(BlendRequest(methods=methods))["blended"]["enterprise_value"] == "485.00"


def test_peers_need_figures_for_the_target():
    assert run("PEERS", peers=PEERS, net_debt="50")["valid"] is False
    assert run("PEERS", peers=[{"name": "X", "enterprise_value": "100"}], target_ebitda="10")["valid"] is False


def lbo(**over):
    body = {"entry_ebitda": "100", "entry_multiple": "8", "tranches": [{"name": "Senior", "multiple": "4", "rate": "10"}], "ebitda_growth": "10",
            "exit_multiple": "8", "holding_years": "2", **over}
    return run("LBO", **body)


def test_lbo_by_hand():
    # Entry 100*8 = 800, debt 400, equity 400. No tax or reinvestment, full sweep.
    # Year 1 EBITDA 110, interest 40, free cash 70 repaid, debt 330. Year 2 EBITDA 121, interest 33, free cash 88, debt 242.
    # Exit 121*8 = 968, equity 726. MOIC 1.815, IRR sqrt(1.815) - 1 = 34.72%.
    out = lbo()
    assert value(out, "Sponsor equity") == "400.00"
    assert value(out, "Exit equity") == "726.00"
    assert value(out, "Money multiple") == "1.82"
    assert value(out, "Sponsor IRR") == "34.72"
    assert [y["closing_debt"] for y in out["detail"]["years"]] == ["330.00", "242.00"]
    uses = dict(out["tables"][0]["rows"])
    assert uses["Total uses"] == uses["Total sources"]
    # The bridge explains every unit of gain: (121 - 100) x 8 = 168 from growth, 400 - 242 = 158 from paydown, 326 in all.
    assert [b["value"] for b in out["detail"]["bridge"]] == ["168.00", "0.00", "158.00", "0.00", "0.00"]
    assert out["detail"]["gain"] == "326.00"
    # Nothing is distributed, so payback is the exit itself: -400 + 726 in year 2 gives 1 + 400 / 726 = 1.55 years.
    assert value(out, "Payback") == "1.55"


def test_lbo_with_tax_reinvestment_and_amortisation_by_hand():
    # Price 1000, fees 20, uses 1020. Senior 400 at 8% amortising 40 a year, junior 100 at 12%. Equity 520.
    # Year 1: EBIT 80, interest 44, tax 9, capex 10, free cash 37 against 40 due, so cash -3. Year 2: interest 40.8, tax 9.8, free cash 39.4, cash -3.6.
    # Exit 1000 less net debt 423.6 = 576.4. MOIC 1.1085, IRR 5.28%.
    out = lbo(entry_multiple="10", fees_rate="2", ebitda_growth="0", da_rate="20", capex_rate="10", nwc_rate="50", tax_rate="25", cash_sweep="50", exit_multiple="10",
              tranches=[{"name": "Senior", "multiple": "4", "rate": "8", "amortisation": "10"}, {"name": "Junior", "multiple": "1", "rate": "12"}])
    years = out["detail"]["years"]
    assert [y["tax"] for y in years] == ["9.00", "9.80"]
    assert [y["levered_fcf"] for y in years] == ["37.00", "39.40"]
    assert [y["cash"] for y in years] == ["-3.00", "-3.60"]
    assert value(out, "Exit equity") == "576.40"
    assert value(out, "Sponsor IRR") == "5.28"
    assert any("revolver" in w for w in out["warnings"])
    assert sum(Decimal(b["value"]) for b in out["detail"]["bridge"]) == Decimal("56.40")


def test_lbo_carries_tax_losses_forward():
    # Year 1 EBITDA 50 against interest 60 loses 10. Year 2 EBITDA 100, profit 40, less the 10 carried, taxed at 25% = 7.50.
    out = lbo(tranches=[{"name": "Senior", "multiple": "6", "rate": "10"}], ebitda_growth="-50,100", tax_rate="25", cash_sweep="0")
    assert [y["tax"] for y in out["detail"]["years"]] == ["0.00", "7.50"]


def test_lbo_scenarios_and_sensitivity_centre_on_the_base():
    out = lbo(scenarios=[{"name": "Upside", "ebitda_growth": "10", "exit_multiple": "8"}])
    scenarios = out["detail"]["scenarios"]
    assert scenarios[1]["irr"] == scenarios[0]["irr"] == "34.72"
    grid = out["detail"]["sensitivity"]
    assert grid["irr"][2][2] == "34.72" and grid["exit_multiples"][2] == "8.00"


def test_lbo_refuses_debt_above_uses_and_mismatched_growth():
    assert lbo(entry_multiple="4", tranches=[{"name": "Senior", "multiple": "5", "rate": "10"}])["valid"] is False
    assert lbo(ebitda_growth="1,2,3")["valid"] is False
    assert lbo(distribution_rate="120")["valid"] is False
    assert lbo(entry_revenue="1000", revenue_growth="1,2,3")["valid"] is False


def test_lbo_pik_accrues_to_principal_and_is_deductible():
    # Senior 300 at 10% cash, mezzanine 100 at 10% PIK, no sweep, tax 25%. Equity 400.
    # Year 1: EBITDA 110, cash interest 30, PIK 10, tax (110 - 30 - 10) x 25% = 17.50, free cash 110 - 30 - 17.50 = 62.50. Mezzanine 110.
    # Year 2: EBITDA 121, cash interest 30, PIK 11, tax (121 - 41) x 25% = 20, free cash 71, cash 133.50. Mezzanine 121.
    # Exit 968 less net debt 300 + 121 - 133.50 = 287.50 gives 680.50. MOIC 1.70125, IRR sqrt(1.70125) - 1 = 30.43%.
    out = lbo(tranches=[{"name": "Senior", "multiple": "3", "rate": "10"}, {"name": "Mezzanine", "multiple": "1", "rate": "0", "pik_rate": "10"}], tax_rate="25", cash_sweep="0")
    years = out["detail"]["years"]
    assert [y["pik"] for y in years] == ["10.00", "11.00"]
    assert [y["tax"] for y in years] == ["17.50", "20.00"]
    assert [y["tranches"][1]["closing"] for y in years] == ["110.00", "121.00"]
    assert [y["levered_fcf"] for y in years] == ["62.50", "71.00"]
    assert value(out, "Exit equity") == "680.50"
    assert value(out, "Sponsor IRR") == "30.43"
    assert any("PIK" in w for w in out["warnings"])


def test_lbo_revolver_holds_the_minimum_cash_and_is_repaid_first():
    # Price 800, minimum cash 20 funded at close, uses 820. Senior 400 at 10% amortising 100 a year. Equity 420.
    # Revolver 50 at 8%, 2% fee on the undrawn amount.
    # Year 1: EBITDA 100, interest 40 + fee 50 x 2% = 1, free cash 59. Cash 20 + 59 - 100 = -21, so 41 is drawn to restore 20.
    # Year 2: EBITDA 150, interest 30 + 41 x 8% = 3.28 + fee 9 x 2% = 0.18, so 33.46; free cash 116.54. Cash 20 + 116.54 - 100 = 36.54,
    # of which 16.54 above the minimum repays the revolver to 24.46. Nothing is left to sweep.
    # Exit 150 x 8 = 1200 less net debt 200 + 24.46 - 20 = 204.46 gives 995.54. IRR sqrt(995.54 / 420) - 1 = 53.96%.
    out = lbo(entry_multiple="8", ebitda_growth="0,50", minimum_cash="20", revolver_size="50", revolver_rate="8", revolver_fee="2",
              tranches=[{"name": "Senior", "multiple": "4", "rate": "10", "amortisation": "25"}])
    years = out["detail"]["years"]
    assert value(out, "Sponsor equity") == "420.00"
    assert [y["cash_interest"] for y in years] == ["41.00", "33.46"]
    assert [(y["revolver"]["drawn"], y["revolver"]["repaid"], y["revolver"]["closing"]) for y in years] == [("41.00", "0.00", "41.00"), ("0.00", "16.54", "24.46")]
    assert [y["cash"] for y in years] == ["20.00", "20.00"]
    assert value(out, "Exit equity") == "995.54"
    assert value(out, "Sponsor IRR") == "53.96"
    assert value(out, "Peak revolver drawn") == "41.00"
    assert not any("more funding" in w for w in out["warnings"])
    # Bridge: growth 50 x 8 = 400, entry net debt 380 less 204.46 = 175.54; 575.54 = 995.54 - 420.
    assert [b["value"] for b in out["detail"]["bridge"]] == ["400.00", "0.00", "175.54", "0.00", "0.00"]
    # With no growth, year 2 cash is 20 + 66.54 - 100 = -13.46; restoring 20 needs 33.46 but only 9 is undrawn, so funding runs short.
    assert any("more funding" in w for w in lbo(ebitda_growth="0", minimum_cash="20", revolver_size="50", revolver_rate="8", revolver_fee="2",
                                                 tranches=[{"name": "Senior", "multiple": "4", "rate": "10", "amortisation": "25"}])["warnings"])


def test_lbo_distributions_cash_on_cash_payback_and_solved_irr():
    # Price 500, senior 200 at 10%, equity 300, no sweep, half of cash above the minimum paid out each year.
    # Year 1: free cash 80, distribution 40, cash 40. Year 2: cash 40 + 80 = 120, distribution 60, cash 60.
    # Exit 500 less net debt 200 - 60 = 140 gives 360. Flows -300, 40, 420: 420v^2 + 40v - 300 = 0 gives IRR 25.18%.
    # MOIC (360 + 100) / 300 = 1.53. Cash-on-cash 40 / 300 = 13.33% and 60 / 300 = 20%. Payback 1 + 260 / 420 = 1.62 years.
    out = lbo(entry_multiple="5", exit_multiple="5", ebitda_growth="0", cash_sweep="0", distribution_rate="50", tranches=[{"name": "Senior", "multiple": "2", "rate": "10"}])
    d = out["detail"]
    assert [y["distribution"] for y in d["years"]] == ["40.00", "60.00"]
    assert [y["cash_on_cash"] for y in d["years"]] == ["13.33", "20.00"]
    assert d["equity_flows"] == ["-300.00", "40.00", "420.00"]
    assert value(out, "Sponsor IRR") == "25.18"
    assert value(out, "Money multiple") == "1.53"
    assert value(out, "Payback") == "1.62"
    # Bridge: deleveraging 200 - 140 = 60, distributions 100; 160 = 360 - 300 + 100.
    assert [b["value"] for b in d["bridge"]] == ["0.00", "0.00", "60.00", "100.00", "0.00"]
    assert d["gain"] == "160.00"


def test_lbo_covenants_report_headroom_and_breaches():
    # Base case: net debt / EBITDA 330 / 110 = 3.00x then 242 / 121 = 2.00x; cover 110 / 40 = 2.75x then 121 / 33 = 3.67x.
    # Against 2.5x maximum: headroom 1 - 3 / 2.5 = -20% (breach), 1 - 2 / 2.5 = 20%. Against 3x minimum: 1 - 3 / 2.75 = -9.09% (breach), 1 - 3 / 3.6667 = 18.18%.
    out = lbo(max_net_leverage="2.5", min_interest_cover="3")
    c = out["detail"]["covenants"]["years"]
    assert [(y["net_leverage"], y["leverage_headroom"], y["leverage_breach"]) for y in c] == [("3.00", "-20.00", True), ("2.00", "20.00", False)]
    assert [(y["interest_cover"], y["cover_headroom"], y["cover_breach"]) for y in c] == [("2.75", "-9.09", True), ("3.67", "18.18", False)]
    assert any("net leverage covenant is breached in year 1" in w for w in out["warnings"])


def test_lbo_entry_exit_and_leverage_year_grids():
    out = lbo()
    d = out["detail"]
    assert d["entry_exit"]["irr"][2][2] == "34.72"
    # Entry 7x: equity 700 - 400 = 300, exit equity still 726. IRR sqrt(2.42) - 1 = 55.56%.
    assert d["entry_exit"]["entry_multiples"][1] == "7.00" and d["entry_exit"]["irr"][1][2] == "55.56"
    g = d["leverage_years"]
    assert g["exit_years"] == [1, 2, 3, 4, 5] and g["leverages"][2] == "4.00"
    assert g["irr"][g["base_row"]][g["base_column"]] == "34.72"
    # 4x out after one year: debt 330, exit 880, equity 550 on 400 = 37.5%.
    assert g["irr"][2][0] == "37.50"
    # 3x out after one year: debt 300, equity 500; interest 30, free cash 80, debt 220; 880 - 220 = 660 on 500 = 32%.
    assert g["irr"][0][0] == "32.00"


def test_lbo_revenue_is_optional_and_descriptive():
    # Revenue 1000 growing 5%: 1050 in year 1 against EBITDA 110, a 10.48% margin. Entry EV / revenue 800 / 1000 = 0.80x.
    out = lbo(entry_revenue="1000", revenue_growth="5")
    d = out["detail"]
    assert d["entry"]["ev_revenue"] == "0.80"
    assert (d["years"][0]["revenue"], d["years"][0]["ebitda_margin"]) == ("1050.00", "10.48")
    assert value(out, "Sponsor IRR") == "34.72"
    assert lbo()["detail"]["years"][0]["revenue"] is None


def test_merger_accretion_by_hand():
    # 100 of income on 100 shares, EPS 1.00. Buys 40 of income for 400, half stock at 10 (20 shares), half debt 200 at 5% post 25% tax = 7.5.
    # Combined 100 + 40 - 7.5 = 132.5 on 120 shares = 1.1042, accretion 10.42%.
    out = run("MERGER", acquirer_net_income="100", acquirer_shares="100", target_net_income="40", offer_value="400", stock_share="50", acquirer_share_price="10", cost_of_debt="5", tax_rate="25")
    assert value(out, "Earnings per share after") == "1.1042"
    assert value(out, "Accretion or dilution") == "10.42"


def test_sum_of_the_parts():
    out = run("SOTP", segments=[{"name": "A", "metric": "10", "multiple": "5"}, {"name": "B", "metric": "20", "multiple": "3"}], net_debt="10", shares_outstanding="10")
    assert value(out, "Enterprise value") == "110.00"
    assert value(out, "Value per share") == "10.00"


def test_equity_dividend_discount():
    # 2 / (0.10 - 0.05) = 40.
    assert value(run("EQUITY", next_dividend="2", dividend_growth="5", cost_of_equity="10"), "Dividend discount value per share") == "40.00"


def test_portfolio_statistics_by_hand():
    # A portfolio that is exactly twice the benchmark has beta 2 and alpha 0 at a zero risk-free rate.
    out = run("PORTFOLIO", portfolio_returns="2,4,6,8", benchmark_returns="1,2,3,4")
    assert value(out, "Beta") == "2.0000"
    assert value(out, "Jensen's alpha") == "0.0000"
    assert value(out, "Mean return") == "5.0000"
    # Sample deviation of 2,4,6,8 is 2.5820; Sharpe 5/2.5820 = 1.9365; Treynor 5/2 = 2.5.
    assert value(out, "Sharpe ratio") == "1.9365"
    assert value(out, "Treynor ratio") == "2.5000"


def test_portfolio_with_a_flat_benchmark_has_no_beta():
    out = run("PORTFOLIO", portfolio_returns="1,2,3", benchmark_returns="1,1,1")
    assert value(out, "Beta") is None
    assert value(out, "Treynor ratio") is None


def test_three_statement_projection_balances():
    out = run(
        "PROJECTION", years="5", base_revenue="1000", revenue_growth="10", cost_of_sales_rate="60", operating_cost_rate="20", tax_rate="25", capex_rate="5", depreciation_rate="10",
        interest_rate="6", dividend_payout="30", receivable_days="45", inventory_days="30", payable_days="40", opening_cash="100", opening_fixed_assets="500", opening_debt="200",
        annual_debt_repayment="20", opening_receivables="120", opening_inventory="50", opening_payables="60",
    )
    assert value(out, "Balance check") == "Balanced"
    assert all(row[-1] in ("0.00", "-0.00") for row in out["tables"][1]["rows"])
    # Receipts less every payment equals the change in cash: the direct view reconciles to the indirect one.
    d = out["detail"]
    assert D(d["totals"]["net"]) == D(d["years"][-1]["closing_cash"]) - D(d["base"]["cash"])
    assert D(d["totals"]["operating"]) + D(d["totals"]["investing"]) + D(d["totals"]["financing"]) == D(d["totals"]["net"])


def test_projection_by_hand():
    # Revenue 1000 grows 10% to 1100. Cost of sales 60% = 660, operating costs 20% = 220, EBITDA 220. Depreciation 10% of 500 = 50,
    # interest 6% of 200 = 12, profit before tax 158, tax 25% = 39.50, net income 118.50; EPS over 100 shares 1.185.
    out = run("PROJECTION", years="1", base_revenue="1000", revenue_growth="10", cost_of_sales_rate="60", operating_cost_rate="20", tax_rate="25", capex_rate="0",
              depreciation_rate="10", interest_rate="6", receivable_days="0", inventory_days="0", payable_days="0", opening_cash="100", opening_fixed_assets="500",
              opening_debt="200", opening_receivables="0", opening_inventory="0", opening_payables="0", shares_outstanding="100", first_year="2026")
    y = out["detail"]["years"][0]
    assert (y["label"], y["ebitda"], y["tax"], y["net_income"], y["eps"], y["ebitda_margin"]) == ("FY2026", "220.00", "39.50", "118.50", "1.1850", "20.00")
    # Cash: 118.50 + 50 depreciation = 168.50 from operations; closing 268.50.
    assert (y["operating_cf"], y["closing_cash"]) == ("168.50", "268.50")


PLAIN = dict(years="2", base_revenue="1000", revenue_growth="0", cost_of_sales_rate="0", operating_cost_rate="70", tax_rate="25", capex_rate="0", depreciation_rate="0",
             interest_rate="0", receivable_days="0", inventory_days="0", payable_days="0", opening_cash="0", opening_fixed_assets="0", opening_debt="0",
             opening_receivables="0", opening_inventory="0", opening_payables="0")


def test_projection_losses_relieve_later_tax():
    # EBITDA 300 a year. Fixed assets of 400 fully depreciated in year 1 give a loss of 100; year 2 earns 300, taxed on 200 = 50.
    out = run("PROJECTION", **{**PLAIN, "opening_fixed_assets": "400", "depreciation_rate": "100"})
    assert [y["tax"] for y in out["detail"]["years"]] == ["0.00", "50.00"]
    assert [y["net_income"] for y in out["detail"]["years"]] == ["-100.00", "250.00"]


def test_projection_scenarios_and_revenue_mix():
    out = run("PROJECTION", **PLAIN, scenarios=[{"name": "Leaner", "revenue_growth": "0", "operating_cost_rate": "50"}])
    # Base: 300 profit taxed at 25% = 225. Leaner: 500 taxed = 375.
    assert [s["final_net_income"] for s in out["detail"]["scenarios"]] == ["225.00", "375.00"]
    assert run("PROJECTION", **PLAIN, revenue_mix=[{"name": "A", "share": "60"}, {"name": "B", "share": "30"}])["valid"] is False
    assert run("PROJECTION", **PLAIN, revenue_mix=[{"name": "A", "share": "60"}, {"name": "B", "share": "40"}])["detail"]["mix"][0]["revenue"] == "600.00"


def test_earnout_respects_the_cap():
    out = run("EARNOUT", forecast_metric="200,300", threshold="100", payout_rate="50", cap="120", discount_rate="0")
    assert value(out, "Total earnout") == "120.00"


def test_purchase_price_allocation():
    assert value(run("PPA", consideration="1000", liabilities_assumed="200", assets=[{"name": "Plant", "fair_value": "900"}]), "Goodwill") == "300.00"


def test_bad_input_is_a_clear_message_not_a_fault():
    assert run("WACC")["valid"] is False
    assert run("NOPE")["valid"] is False
    assert run("CAPITAL_BUDGET", cash_flows="-100,abc", discount_rate="10")["valid"] is False


def test_lbo_reports_cash_generated_and_its_conversion():
    # The hand case above: levered FCF 70 + 88 = 158 against EBITDA 110 + 121 = 231, so 158 / 231 = 68.40%.
    exit_ = lbo()["detail"]["exit"]
    assert exit_["total_levered_fcf"] == "158.00"
    assert exit_["fcf_conversion"] == "68.40"


def test_peer_net_margin_only_where_both_figures_are_given():
    out = run("PEERS", peers=[
        {"name": "A", "enterprise_value": "1000", "revenue": "400", "ebitda": "100", "net_income": "40"},
        {"name": "B", "enterprise_value": "900", "revenue": "300", "ebitda": "90"},
    ], target_revenue="200", target_ebitda="50")
    a, b = out["detail"]["peers"]
    assert a["net_margin"] == "10.00"
    assert b["net_margin"] is None, "a missing net income is not a zero margin"


def test_comps_sensitivity_comes_from_the_engine_and_needs_configured_steps():
    from app.plugins.corporate import Inputs, peer_multiples
    a = {"net_debt": "100", "shares_outstanding": "10", "target_ebitda": "50", "target_revenue": "200", "target_net_income": "20",
         "sensitivity_shifts": ["-20", "0", "20"],
         "peers": [{"name": "A", "enterprise_value": "1000", "equity_value": "900", "ebitda": "100", "revenue": "500", "net_income": "45"},
                   {"name": "B", "enterprise_value": "1200", "equity_value": "1100", "ebitda": "100", "revenue": "400", "net_income": "50"}]}
    d = peer_multiples(Inputs(a))["detail"]
    rows = {r["code"]: r for r in d["sensitivity"]["rows"]}
    # EV / revenue median 2.5 on revenue 200; each row uses its own metric.
    assert [c["enterprise_value"] for c in rows["ev_revenue"]["cells"]] == ["400.00", "500.00", "600.00"]
    # P / E median 21 on net income 20 is equity 420; enterprise value adds net debt 100.
    assert rows["pe"]["cells"][1] == {"enterprise_value": "520.00", "equity_value": "420.00", "per_share": "42.00"}
    assert d["sensitivity"]["composite"][1]["enterprise_value"] == d["enterprise_value"]["mid"]
    # Equity is not floored at zero.
    deep = peer_multiples(Inputs({**a, "net_debt": "1000"}))["detail"]["sensitivity"]
    assert deep["rows"][0]["cells"][0]["equity_value"].startswith("-")
    assert peer_multiples(Inputs({k: v for k, v in a.items() if k != "sensitivity_shifts"}))["detail"]["sensitivity"] is None


def test_blend_states_the_premium_to_the_peer_median():
    from app.plugins.corporate import BlendMethod, BlendRequest, blend
    m = BlendMethod(key="a", enterprise_value=Decimal(600), equity_value=Decimal(500), low=Decimal(450), high=Decimal(550), bridge=Decimal(100))
    out = blend(BlendRequest(methods=[m], metrics={"ebitda": Decimal(50)}, peer_ebitda_median=Decimal(10)))
    assert out["vs_peer_ebitda_median"] == "20.00"  # 600 / 50 = 12x against 10x
    assert blend(BlendRequest(methods=[m], metrics={"ebitda": Decimal(50)}))["vs_peer_ebitda_median"] is None


def test_bootstrap_draws_models_from_actuals_and_skips_with_a_reason():
    from app.plugins.corporate import BootstrapRequest, bootstrap
    D = Decimal
    m = {"revenue": D(1000), "cogs": D(600), "opex": D(200), "depreciation": D(50), "receivables": D(100), "inventory": D(80), "payables": D(60),
         "ebit": D(150), "net_income": D(90), "profit_before_tax": D(120), "tax": D(30), "finance_cost": D(30), "total_debt": D(300), "cash": D(50),
         "short_term_investments": D(0), "total_equity": D(500), "total_assets": D(900)}
    a = {"share_price": D(20), "shares_outstanding": D(50), "risk_free_rate": D("0.04"), "equity_beta": D("1.2"), "equity_risk_premium": D("0.05"),
         "terminal_growth_rate": D("0.02"), "revenue_growth_y1": D("0.1"), "capex_pct_revenue": D("0.05"), "growth_fade_pp": D("0.01")}
    out = bootstrap(BootstrapRequest(measures=m, assumptions=a, forecast_years=5))
    assert [x["kind"] for x in out["models"]] == ["wacc", "capital-structure", "eva", "dcf"] and out["skipped"] == []
    wacc_in = out["models"][0]["assumptions"]
    assert (wacc_in["tax_rate"], wacc_in["pre_tax_cost_of_debt"], wacc_in["equity_value"]) == ("25.00", "10.0", "1000")  # 30/120, 30/300, 20 x 50
    # Year 1: revenue 1,100; EBIT 165 at 25% tax = 123.75, + D&A 55 - capex 55 - working capital (100 x 12%) 12 = 111.75.
    dcf = out["models"][3]["assumptions"]
    assert dcf["free_cash_flows"].split(", ")[0] == "111.7500" and len(dcf["free_cash_flows"].split(", ")) == 5
    assert len(bootstrap(BootstrapRequest(measures=m, assumptions=a, forecast_years=3))["models"][3]["assumptions"]["free_cash_flows"].split(", ")) == 3
    # A loss year gives no tax rate: nothing is generated on an assumed 0%, and each model says why.
    loss = bootstrap(BootstrapRequest(measures={**m, "profit_before_tax": D(-5)}, assumptions=a, forecast_years=5))
    assert loss["models"] == [] and all(s["reason"] for s in loss["skipped"])
    # A missing measure is missing, not zero.
    gap = bootstrap(BootstrapRequest(measures={**m, "inventory": None}, assumptions=a, forecast_years=5))
    assert "dcf" in [s["kind"] for s in gap["skipped"]]


def test_eva_takes_nopat_and_invested_capital_as_entered():
    from app.plugins.corporate import ModelRequest, run_model
    out = run_model(ModelRequest(engine="EVA", assumptions={"nopat": "120", "invested_capital": "1000", "wacc": "10"}))
    figures = {f["label"]: f["value"] for f in out["summary"]}
    assert figures["Economic value added (EVA)"] == "20.00"  # 120 - 10% x 1,000
    assert figures["Return on equity"] is None  # no equity entered, so none rather than a ratio on zero
