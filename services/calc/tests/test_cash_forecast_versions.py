"""Monthly and weekly cash forecast from one pass, actual against forecast, and version comparison. Expected figures are
worked out by hand from the items given."""
from decimal import Decimal

from app.plugins import treasury as t


def _forecast():
    return t.forecast(t.ForecastRequest(as_of="2026-12-01", weeks=13, opening_cash="1000", items=[
        t.CashItem(source="AR_OPEN", flow="IN", date="2026-11-20", amount="100"),   # overdue: first week, December
        t.CashItem(source="AR_OPEN", flow="IN", date="2026-12-29", amount="200"),
        t.CashItem(source="AP_OPEN", flow="OUT", date="2027-01-05", amount="50"),
        t.CashItem(source="AP_OPEN", flow="OUT", date="2027-02-27", amount="70"),   # horizon ends 2027-03-01
        t.CashItem(source="AP_OPEN", flow="OUT", date="2027-03-05", amount="999"),  # beyond the horizon
    ]))


def test_months_and_weeks_come_from_the_same_items():
    r = _forecast()
    months = {m["month"]: m for m in r["months"]}
    assert list(months) == ["2026-12", "2027-01", "2027-02", "2027-03"]
    assert months["2026-12"]["net"] == "300.0000" and months["2026-12"]["closing"] == "1300.0000"
    assert months["2027-01"]["net"] == "-50.0000" and months["2027-01"]["closing"] == "1250.0000"
    assert months["2027-02"]["net"] == "-70.0000" and months["2027-02"]["closing"] == "1180.0000"
    assert months["2027-03"]["partial"] and months["2027-03"]["end"] == "2027-03-01" and months["2027-03"]["net"] == "0.0000"
    assert not months["2027-01"]["partial"]
    # The last month closes where the last week closes, and the beyond-horizon bill is in neither.
    assert r["months"][-1]["closing"] == r["closing_cash"] == "1180.0000"
    assert r["beyond_out"] == "999.0000"
    assert sum(Decimal(w["net"]) for w in r["weeks"]) == sum(Decimal(m["net"]) for m in r["months"])


def test_actual_against_forecast_explains_the_variance_and_scores_accuracy():
    weeks = _forecast()["weeks"]
    # Week 1 forecast: +100 from receivables. Actual: 60 from customers and an unforecast 30 payment to suppliers.
    # Week 2 forecast: nothing. Actual: nothing.
    out = t.forecast_actuals(t.ActualsRequest(
        forecast=[t.ForecastWeek(**w) for w in weeks[:3]],
        actuals=[t.ActualWeek(week=1, closing="1030", inflows={"AR_OPEN": "60"}, outflows={"AP_OPEN": "30"}),
                 t.ActualWeek(week=2, closing="1030")],
        labels={"AR_OPEN": "Customer receipts", "AP_OPEN": "Supplier payments"},
    ))
    w1 = out["weeks"][0]
    assert out["weeks_compared"] == 2
    assert (w1["forecast_net"], w1["actual_net"], w1["variance"]) == ("100.0000", "30.0000", "-70.0000")
    assert w1["closing_variance"] == "-70.0000"
    assert [d["category"] for d in w1["drivers"]] == ["AR_OPEN", "AP_OPEN"]
    assert w1["explanation"] == "Customer receipts below forecast by 40.0000; Supplier payments below forecast by 30.0000 (not forecast)"
    assert out["weeks"][1]["explanation"] == "In line with forecast."
    # |error| 70 + 0 over |actual| 30 + 0: WAPE 233.33%, accuracy floored at zero; bias -70.
    assert out["wape_pct"] == "233.33" and out["accuracy_pct"] == "0.00" and out["bias"] == "-70.0000"
    assert out["mean_absolute_error"] == "35.0000"


def test_accuracy_is_not_given_without_actual_movement():
    weeks = _forecast()["weeks"]
    out = t.forecast_actuals(t.ActualsRequest(forecast=[t.ForecastWeek(**weeks[1])], actuals=[t.ActualWeek(week=2, closing="1100")]))
    assert out["accuracy_pct"] is None and out["wape_pct"] is None


def test_versions_compare_week_by_week_by_category():
    base = _forecast()["weeks"]
    other = t.forecast(t.ForecastRequest(as_of="2026-12-01", weeks=13, opening_cash="1000", items=[
        t.CashItem(source="AR_OPEN", flow="IN", date="2026-11-20", amount="150"),
    ]))["weeks"]
    out = t.forecast_compare(t.ForecastCompareRequest(base=[t.ForecastWeek(**w) for w in base], other=[t.ForecastWeek(**w) for w in other]))
    assert out["overlapping_weeks"] == 13
    assert out["weeks"][0]["net_change"] == "50.0000" and out["weeks"][0]["by_category"] == {"AR_OPEN": "50.0000"}
    assert out["weeks"][-1]["closing_change"] == "-30.0000"  # 1,150 against 1,180
