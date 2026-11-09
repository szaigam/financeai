from app.plugins.purchasing import MatchRequest, match


def run(received, billed_before="0", this_bill="0", tolerance="2"):
    return match(MatchRequest(
        lines=[{"id": "a", "quantity": "10", "received": received, "unit_price": "50"}],
        billed_before=billed_before, this_bill=this_bill, tolerance_percent=tolerance, minor_units=2,
    ))


def test_values_ordered_and_received():
    r = run("6")
    assert r["ordered_value"] == "500.0000"
    assert r["received_value"] == "300.0000"
    assert r["lines"][0]["to_receive"] == "4.0000"
    assert not r["fully_received"]


def test_a_bill_within_the_tolerance_passes():
    r = run("10", this_bill="510")
    assert r["limit"] == "510.0000"
    assert r["within"]


def test_a_bill_above_the_tolerance_fails_and_counts_earlier_bills():
    r = run("10", billed_before="300", this_bill="211")
    assert not r["within"]
    assert r["excess"] == "1.0000"
    assert r["unbilled_received"] == "200.0000"


def test_nothing_received_allows_nothing():
    assert not run("0", this_bill="0.01")["within"]
