"""Every formula in the registry as the application runs it (fixtures/formula_registry_current.json, exported from the
active definitions), executed against one hand-built company whose figures make each result checkable by hand.

The 26 formulas that a statement-only company cannot calculate wait on market data and company policy (share price,
beta, risk-free rate, materiality, cash policy, growth). Given those inputs they must calculate, and given none they
must say what is missing rather than return a number.
"""
import json
from decimal import Decimal
from pathlib import Path

from app.plugins import formula_registry as fr

DEFS = [fr.FormulaDefinitionIn(**d) for d in json.loads((Path(__file__).parent / "fixtures" / "formula_registry_current.json").read_text())]

# A year (period_months = 12) of a simple company. Flows in a year; balances at its end.
YEAR = {
    "revenue": "12000000", "cogs": "6000000", "opex": "2400000", "depreciation": "600000", "other_income": "0",
    "finance_cost": "200000", "tax": "700000",
    "cash": "1500000", "short_term_investments": "500000", "receivables": "2000000", "inventory": "1000000", "other_current_assets": "0",
    "non_current_assets": "6000000", "land": "1000000",
    "payables": "1200000", "short_term_debt": "300000", "other_current_liabilities": "500000",
    "long_term_debt": "1700000", "other_non_current_liabilities": "0",
    "equity_total": "7300000", "retained_earnings": "4300000", "share_capital": "3000000",
    "period_months": "12", "period_days": "365", "days_in_year": "365",
}
# The prior year, for opening balances and growth.
PRIOR = {**YEAR, "revenue": "10000000", "cogs": "5000000", "opex": "2000000", "receivables": "1800000", "inventory": "900000",
         "payables": "1100000", "equity_total": "6000000", "retained_earnings": "3000000", "cash": "1000000"}
MARKET = {
    "share_price": "50", "shares_outstanding": "300000", "diluted_shares_outstanding": "310000",
    "risk_free_rate": "0.07", "equity_beta": "1.2", "equity_risk_premium": "0.06",
    "terminal_growth_rate": "0.04", "revenue_growth_y1": "0.12", "growth_fade_pp": "0.01", "capex_pct_revenue": "0.05",
    "forecast_da_rate": "0.1", "scheduled_ltd_repayment": "400000", "dividend_payout_ratio": "0.3",
    "sti_market_yield": "0.06", "min_operating_cash_days": "30", "audit_materiality_pct": "0.05",
}


def run(inputs, assumptions, comparative=PRIOR):
    out = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=inputs, comparative_inputs=comparative, assumptions=assumptions))
    return {r["metric"] if "metric" in r else r["metric_key"]: r for r in out["results"]}


def value(results, key):
    r = results[key]
    return None if r.get("result") is None else Decimal(r["result"])


def test_fixture_is_the_full_registry():
    assert len(DEFS) == 98
    assert len({d.formula_id for d in DEFS}) == 98


# Platform settings the anomaly and materiality formulas read alongside the company's assumptions.
SETTINGS = {"audit_performance_materiality_pct": "0.75", "anomaly_movement_pct_threshold": "20", "anomaly_consistency_tolerance": "0.01"}


def test_the_26_input_dependent_formulas_calculate_with_their_inputs():
    """Expected values worked by hand from the figures above:
    EBITDA 3.6m; EBIT 3.0m; PBT 2.8m; tax 25%; net income 2.1m; EPS 2.1m / 300k = 7.00.
    Market cap 50 x 300k = 15m; debt 2.0m; liquid assets 2.0m; EV 15m; EV/EBITDA 15 / 3.6 = 4.1667.
    Ke 7% + 1.2 x 6% = 14.2%; Kd 200k / 2m = 10% pre-tax, 7.5% after; WACC 15/17 x 14.2% + 2/17 x 7.5% = 13.41%.
    ROE 2.1 / 7.3 = 28.77%, retention 70%: SGR 20.14% / 79.86% = 25.21%. ROA 2.1 / 11 = 19.09%: IGR 13.36% / 86.64% = 15.42%.
    Materiality 5% x 2.8m = 140,000. Minimum cash (6m + 2.4m + 0.2m + 0.7m) / 365 x 30 = 764,383.56; surplus 2m - that.
    """
    r = run(YEAR, {**MARKET, **SETTINGS})
    expected = {
        "market_cap": "15000000.00", "enterprise_value": "15000000.00", "ev_to_ebitda": "4.1667", "ev_to_revenue": "1.2500",
        "eps": "7.0000", "diluted_eps": "6.7742", "pe_ratio": "7.1429", "earnings_yield": "14.0000",
        "book_value_per_share": "24.3333", "pb_ratio": "2.0548", "mva": "7700000.00",
        "wacc": "13.4100", "sgr_pct": "25.21", "igr_pct": "15.42",
        "overall_materiality": "140000.00", "minimum_operating_cash": "764383.56", "surplus_liquidity": "1235616.44",
        "debt_service_cover": "6.0000",
    }
    for key, want in expected.items():
        assert r[key]["status"] == "COMPLETE", (key, r[key]["missing_dependencies"])
        assert r[key]["result"] == want, (key, r[key]["result"], want)
    # Plugin models: complete, with results in a sane range (their own tests check the detail).
    for key in ("capital_structure", "eva", "altman_z", "afn", "five_year_forecast", "ebitda_bridge", "surplus_debt_analysis", "statement_movement_flags"):
        assert r[key]["status"] == "COMPLETE", (key, r[key]["missing_dependencies"])
    assert Decimal(r["altman_z"]["result"]) > 0


def test_growth_rates_are_rates_not_the_funding_amount():
    # sgr_pct and igr_pct once fell back to the AFN amount because the engine knew only the short names sgr and igr.
    r = run(YEAR, {**MARKET, **SETTINGS})
    assert r["sgr_pct"]["result"] != r["afn"]["result"]
    assert r["igr_pct"]["result"] != r["afn"]["result"]


def test_without_market_inputs_every_dependent_formula_says_what_is_missing():
    r = run(YEAR, {})
    for key in ("market_cap", "enterprise_value", "ev_to_ebitda", "pe_ratio", "wacc", "eva", "mva", "altman_z",
                "overall_materiality", "minimum_operating_cash", "surplus_liquidity", "eps", "book_value_per_share"):
        assert r[key]["result"] is None, key
        assert r[key]["status"] == "INCOMPLETE", key
        assert r[key]["missing_dependencies"], key


def test_order_does_not_change_any_result():
    # Running with every result already known must change nothing: a formula that differs reads a value it does not
    # declare, and could run before it exists (the five-year forecast did).
    first = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=YEAR, comparative_inputs=PRIOR, assumptions={**MARKET, **SETTINGS}))
    prior = {}
    for x in first["results"]:
        if x["result"] is not None:
            prior[x["formula_id"]] = x["result"]
            prior[x["metric"]] = x["result"]
    second = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=YEAR, comparative_inputs=PRIOR, assumptions={**MARKET, **SETTINGS}, prior_results=prior))
    again = {x["formula_id"]: x for x in second["results"]}
    for x in first["results"]:
        assert (x["status"], x["result"]) == (again[x["formula_id"]]["status"], again[x["formula_id"]]["result"]), x["formula_id"]


def test_a_month_annualised_gives_the_years_ratios():
    month = {**YEAR, **{k: str(Decimal(YEAR[k]) / 12) for k in ("revenue", "cogs", "opex", "depreciation", "finance_cost", "tax", "other_income")},
             "period_months": "1", "period_days": "31"}
    year, one = run(YEAR, {**MARKET, **SETTINGS}), run(month, {**MARKET, **SETTINGS})
    for key in ("ev_to_ebitda", "overall_materiality", "minimum_operating_cash", "asset_turnover", "roe", "roce", "dso", "dpo", "debt_to_ebitda"):
        assert one[key]["result"] == year[key]["result"], (key, one[key]["result"], year[key]["result"])
    # P/E reads an EPS rounded to four places, so a month differs from the year in the last digit only.
    assert abs(Decimal(one["pe_ratio"]["result"]) - Decimal(year["pe_ratio"]["result"])) < Decimal("0.001")


def test_only_transaction_level_inputs_remain_unavailable():
    # With every market and policy input given, the one formula still waiting needs principal actually repaid, which
    # only loan transactions in the ledger can supply.
    r = run(YEAR, {**MARKET, **SETTINGS})
    waiting = sorted(k for k, x in r.items() if x["status"] != "COMPLETE")
    assert waiting == ["dscr_actual_debt_reduction"]
    assert r["dscr_actual_debt_reduction"]["missing_dependencies"] == ["principal_reduction_actual"]
