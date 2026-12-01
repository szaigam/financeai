from decimal import Decimal

import pytest
from app.plugins.planning import (
    AccuracyRequest,
    DriversRequest,
    ForecastRequest,
    FormulaRequest,
    GridRequest,
    NaturalRequest,
    ScenarioRequest,
    VarianceRequest,
    accuracy,
    drivers,
    forecast,
    formula_check,
    grid,
    natural,
    scenario_compare,
    t_critical,
    variance,
)


def run(method, history, horizon=3, window=None, minimum=1, confidence=None, minor=2):
    return forecast(ForecastRequest(
        method=method, horizon=horizon, window=window, min_history=minimum, confidence=confidence, minor_units=minor,
        series=[{"key": "s", "history": history}],
    ))["series"][0]


def cell(key, plan, actual, higher, group="G", bucket="Jan"):
    return {"key": key, "group": group, "bucket": bucket, "plan": plan, "actual": actual, "higher_is_favourable": higher}


def drive(formula, assumptions, periods=("2026-01-01",), minor=2):
    return drivers(DriversRequest(periods=list(periods), minor_units=minor, assumptions=assumptions, drivers=[{"id": "d", "formula": formula}]))


def test_grid_totals_rows_and_columns():
    result = grid(GridRequest(buckets=["Q1", "Q2"], keys=["a", "b"], cells=[
        {"key": "a", "bucket": "Q1", "amount": "10.10"}, {"key": "a", "bucket": "Q1", "amount": "0.20"},
        {"key": "a", "bucket": "Q2", "amount": "5"}, {"key": "b", "bucket": "Q2", "amount": "1"},
    ]))
    assert result["rows"][0] == {"key": "a", "cells": ["10.3000", "5.0000"], "total": "15.3000"}
    assert result["rows"][1]["cells"] == ["0.0000", "1.0000"]
    assert result["totals"] == ["10.3000", "6.0000"]
    assert result["total"] == "16.3000"


def test_natural_side_follows_the_account():
    result = natural(NaturalRequest(rows=[
        {"key": "r", "bucket": "m", "debit": "0", "credit": "100", "normal_side": "CREDIT"},
        {"key": "e", "bucket": "m", "debit": "30", "credit": "5", "normal_side": "DEBIT"},
    ]))
    assert [r["amount"] for r in result["rows"]] == ["100.0000", "25.0000"]


def test_revenue_above_plan_is_favourable_and_expense_above_plan_is_adverse():
    result = variance(VarianceRequest(buckets=["Jan"], cells=[
        cell("rev", "100", "120", True, "REV"), cell("exp", "100", "120", False, "EXP"), cell("flat", "50", "50", False, "EXP"),
    ]))
    rows = {r["key"]: r for r in result["rows"]}
    assert rows["rev"]["variance"] == "20.0000" and rows["rev"]["direction"] == "FAVOURABLE" and rows["rev"]["variance_percent"] == "20.00"
    assert rows["exp"]["variance"] == "20.0000" and rows["exp"]["direction"] == "ADVERSE"
    assert rows["flat"]["direction"] == "ON_PLAN"
    assert result["net_impact"] == "0.0000" and result["net_direction"] == "ON_PLAN"


def test_expense_under_plan_is_favourable_and_no_percent_on_a_zero_plan():
    result = variance(VarianceRequest(buckets=["Jan"], cells=[cell("exp", "100", "80", False), cell("new", "0", "5", False)]))
    rows = {r["key"]: r for r in result["rows"]}
    assert rows["exp"]["direction"] == "FAVOURABLE"
    assert rows["new"]["variance_percent"] is None
    assert result["net_impact"] == "15.0000"


def test_variance_buckets_and_groups_add_up():
    result = variance(VarianceRequest(buckets=["Jan", "Feb"], cells=[
        cell("a", "10", "12", True, "R", "Jan"), cell("b", "20", "19", True, "R", "Jan"), cell("a", "10", "11", True, "R", "Feb"),
    ]))
    group = result["groups"][0]
    assert group["plan"] == "40.0000" and group["actual"] == "42.0000" and group["impact"] == "2.0000"
    assert [b["actual"] for b in group["buckets"]] == ["31.0000", "11.0000"]


def test_moving_average_uses_only_the_window_and_gives_no_range():
    result = run("MOVING_AVERAGE", ["100", "10", "20", "30"], window=3, confidence=80)
    assert result["values"] == ["20.0000"] * 3
    assert result["lower"] is None and result["upper"] is None


def test_moving_average_rounds_to_minor_units():
    assert run("MOVING_AVERAGE", ["1", "1", "2"], window=3, minor=0)["values"][0] == "1.0000"
    assert run("MOVING_AVERAGE", ["1", "1", "2"], window=3, minor=2)["values"][0] == "1.3300"


def test_seasonal_naive_repeats_the_season():
    result = run("SEASONAL_NAIVE", ["9", "1", "2", "3", "4"], horizon=6, window=4, confidence=95)
    assert result["values"] == ["1.0000", "2.0000", "3.0000", "4.0000", "1.0000", "2.0000"]
    assert result["lower"] is None


def test_linear_trend_extends_an_exact_line_with_no_width():
    result = run("LINEAR_TREND", ["10", "20", "30", "40"], horizon=2, minimum=3, confidence=95)
    assert result["values"] == ["50.0000", "60.0000"]
    assert result["lower"] == result["values"] and result["upper"] == result["values"]


def test_linear_trend_interval_checked_by_hand():
    # y = 1, 3, 2, 4: x̄ 1.5, ȳ 2.5, Sxx 5, slope 0.8, intercept 1.3, SSE 1.8, s = √0.9 = 0.948683.
    # At x = 4 the fit is 4.5 and the factor is √(1 + 0.25 + 6.25/5) = √2.5 = 1.581139.
    # With t(2 df, 95%) 4.303 the margin is 4.303 × 0.948683 × 1.581139 = 6.4545.
    result = run("LINEAR_TREND", ["1", "3", "2", "4"], horizon=1, minimum=3, confidence=95)
    assert result["values"] == ["4.5000"]
    assert result["lower"] == ["-1.9500"]
    assert result["upper"] == ["10.9500"]


def test_range_widens_with_distance():
    result = run("LINEAR_TREND", ["1", "3", "2", "4", "6", "5"], horizon=3, minimum=3, confidence=80)
    widths = [Decimal(u) - Decimal(l) for u, l in zip(result["upper"], result["lower"])]
    assert widths[0] < widths[1] < widths[2]


def test_linear_trend_without_a_confidence_level_gives_no_range():
    result = run("LINEAR_TREND", ["1", "3", "2"], minimum=3)
    assert result["lower"] is None


def test_short_history_is_refused_not_guessed():
    assert run("LINEAR_TREND", ["1", "2"], minimum=3) == {"key": "s", "ok": False, "error": "Needs 3 months of posted history; 2 available."}
    assert run("MOVING_AVERAGE", ["1", "2"], window=3)["ok"] is False
    assert run("SEASONAL_NAIVE", ["1"] * 11, window=12)["ok"] is False


def test_unknown_method_and_missing_window_are_refused():
    assert run("MAGIC", ["1"])["ok"] is False
    assert run("MOVING_AVERAGE", ["1"], window=None)["ok"] is False


def test_float_history_is_refused():
    with pytest.raises(ValueError):
        ForecastRequest(method="X", horizon=1, min_history=1, minor_units=2, series=[{"key": "s", "history": [1.5]}])


def test_t_table_never_narrows_between_rows():
    assert t_critical(35, 95) == t_critical(30, 95)
    assert t_critical(0, 95) is None
    assert t_critical(10, 50) is None


def test_accuracy_checked_by_hand():
    result = accuracy(AccuracyRequest(rows=[
        {"key": "a", "bucket": "1", "forecast": "110", "actual": "100"},
        {"key": "a", "bucket": "2", "forecast": "80", "actual": "100"},
        {"key": "b", "bucket": "1", "forecast": "10", "actual": "0"},
    ]))
    overall = result["overall"]
    # Errors 10, 20, 10 = 40 over actual 200: WAPE 20. MAPE of the two non-zero actuals is 15. Bias 200 - 200 = 0.
    assert overall["wape_percent"] == "20.00" and overall["accuracy_percent"] == "80.00" and overall["mape_percent"] == "15.00"
    assert overall["bias"] == "0.0000" and overall["zero_actuals_excluded_from_mape"] == 1
    assert overall["mean_absolute_error"] == "13.3333"
    assert result["rows"][1]["mape_percent"] is None and result["rows"][1]["wape_percent"] is None


def test_driver_keeps_a_readable_trace():
    result = drive("headcount * salary * (1 + oncost / 100)", [
        {"code": "HEADCOUNT", "value": "12"}, {"code": "SALARY", "value": "6000"}, {"code": "ONCOST", "value": "10.5"},
    ])
    line = result["lines"][0]
    assert line["amount"] == "79560.0000"
    assert line["trace"] == "HEADCOUNT * SALARY * ( 1 + ONCOST / 100 ) = 12 * 6000 * ( 1 + 10.5 / 100 ) = 79560.00"


def test_monthly_value_overrides_the_default():
    result = drive("V * 2", [{"code": "V", "value": "10", "by_period": {"2026-02-01": "30"}}], ("2026-01-01", "2026-02-01"))
    assert [l["amount"] for l in result["lines"]] == ["20.0000", "60.0000"]


def test_driver_precedence_and_exactness():
    assert drive("0.1 + 0.2 * 3 - -1", [])["lines"][0]["amount"] == "1.7000"
    assert drive("1 / 3", [], minor=4)["lines"][0]["amount"] == "0.3333"


@pytest.mark.parametrize("formula,message", [
    ("MISSING * 2", "not an assumption"), ("1 / 0", "divides by zero"), ("(1 + 2", "not closed"), ("1 +", "incomplete"), ("1 2", "left over"),
    ("__import__('os')", "Unexpected"),
])
def test_bad_formulas_report_an_error_and_no_line(formula, message):
    result = drive(formula, [])
    assert result["valid"] is False and result["lines"] == []
    assert message in result["errors"][0]["message"]


def test_formula_check_lists_names_and_does_not_need_values():
    assert formula_check(FormulaRequest(formula="a * b / c + a")) == {"valid": True, "error": None, "names": ["A", "B", "C"]}
    assert formula_check(FormulaRequest(formula="a *"))["valid"] is False


def test_scenarios_compound_and_compare_with_the_base():
    base = [
        {"group": "Revenue", "amount": "1000", "net_sign": 1},
        {"group": "Expense", "amount": "600", "net_sign": -1},
    ]
    best = [
        {"group": "Revenue", "amount": "1000", "net_sign": 1, "adjustments": ["10", "10"]},
        {"group": "Expense", "amount": "600", "net_sign": -1, "adjustments": ["-5"]},
    ]
    result = scenario_compare(ScenarioRequest(minor_units=2, groups=["Revenue", "Expense"], base={"id": "b", "cells": base}, scenarios=[{"id": "s", "cells": best}]))
    assert result["base"]["net_result"] == "400.0000"
    scenario = result["scenarios"][0]
    assert scenario["groups"][0]["amount"] == "1210.0000" and scenario["groups"][0]["change"] == "210.0000" and scenario["groups"][0]["change_percent"] == "21.00"
    assert scenario["groups"][1]["amount"] == "570.0000"
    assert scenario["net_result"] == "640.0000" and scenario["net_change"] == "240.0000" and scenario["net_change_percent"] == "60.00"


def test_balance_sheet_cells_do_not_touch_the_net_result():
    result = scenario_compare(ScenarioRequest(minor_units=2, groups=["Capex"], base={"id": "b", "cells": [{"group": "Capex", "amount": "50", "net_sign": 0}]}, scenarios=[]))
    assert result["base"]["net_result"] == "0.0000"
