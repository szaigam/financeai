from app.inventory import (
    ClaimRequest,
    IssueRequest,
    ReceiptRequest,
    ValuationRequest,
    WriteDownRequest,
    claim,
    issue,
    receipt,
    valuation,
    write_down,
)


def layer(name, day, qty, value):
    return {"id": name, "received_on": f"2026-01-{day:02d}", "quantity": qty, "value": value}


LAYERS = [layer("a", 1, "10", "100"), layer("b", 2, "10", "200")]


def take(method, quantity, layers=LAYERS, minor=2):
    return issue(IssueRequest(method=method, quantity=quantity, layers=layers, functional_minor_units=minor))


def test_fifo_consumes_oldest_first():
    result = take("FIFO", "15")
    assert result["value"] == "200.0000"
    assert [c["layer_id"] for c in result["consumption"]] == ["a", "b"]
    assert result["consumption"][1]["remaining_quantity"] == "5.0000"
    assert result["consumption"][1]["remaining_value"] == "100.0000"


def test_lifo_consumes_newest_first():
    assert take("LIFO", "15")["value"] == "250.0000"


def test_weighted_average_on_a_merged_layer():
    assert take("WEIGHTED_AVERAGE", "5", [layer("m", 1, "20", "300")])["value"] == "75.0000"


def test_emptying_a_layer_takes_its_exact_value_despite_rounding():
    uneven = [layer("x", 1, "3", "100")]
    first = take("FIFO", "1", uneven)
    assert first["value"] == "33.3300"
    assert first["consumption"][0]["remaining_value"] == "66.6700"
    assert take("FIFO", "2", [layer("x", 1, "2", "66.67")])["value"] == "66.6700"


def test_cannot_issue_more_than_held():
    result = take("FIFO", "21")
    assert result["valid"] is False and "20" in result["error"]
    assert take("FIFO", "0")["valid"] is False


def test_jpy_rounds_to_whole_units():
    assert take("FIFO", "1", [layer("x", 1, "3", "100")], minor=0)["value"] == "33.0000"


def test_receipt_values():
    result = receipt(ReceiptRequest(functional_minor_units=2, lines=[{"quantity": "3", "unit_cost": "1.335"}, {"quantity": "2", "unit_cost": "10"}]))
    assert result["values"] == ["4.0100", "20.0000"]
    assert result["total"] == "24.0100"


def test_write_down_spreads_by_value_and_reduces_exactly():
    result = write_down(WriteDownRequest(amount="100", functional_minor_units=2, layers=LAYERS))
    assert [c["value"] for c in result["consumption"]] == ["33.3300", "66.6700"]
    assert sum(float(c["value"]) for c in result["consumption"]) == 100
    assert result["consumption"][0]["remaining_quantity"] == "10.0000"


def test_write_down_cannot_exceed_value():
    assert write_down(WriteDownRequest(amount="301", functional_minor_units=2, layers=LAYERS))["valid"] is False


def test_valuation_flags_nrv_shortfall():
    result = valuation(ValuationRequest(rows=[
        {"item_id": "i", "sku": "S", "name": "N", "unit": "each", "warehouse": "W", "quantity": "10", "value": "100", "net_realisable_value": "8"},
        {"item_id": "j", "sku": "T", "name": "M", "unit": "each", "warehouse": "W", "quantity": "10", "value": "100", "net_realisable_value": "12"},
    ]))
    assert result["rows"][0]["nrv_shortfall"] == "20.0000"
    assert result["rows"][1]["nrv_shortfall"] == "0.0000"
    assert result["rows"][0]["unit_cost"] == "10.0000"
    assert result["total"] == "200.0000" and result["nrv_shortfall"] == "20.0000"


def line(amount, **over):
    return {"amount": amount, **over}


def run(lines, rate="1"):
    return claim(ClaimRequest(lines=lines, exchange_rate=rate, functional_minor_units=2))


def test_claim_totals_in_both_currencies():
    result = run([line("10.10"), line("20.20")], rate="1.5")
    assert result["total"] == "30.3000" and result["base_total"] == "45.4500"


def test_over_limit_needs_justification():
    assert run([line("100", limit_amount="50")])["problems"][0]["code"] == "OVER_LIMIT"
    assert run([line("100", limit_amount="50", has_justification=True)])["compliant"]


def test_limit_applies_in_functional_currency():
    assert run([line("40", limit_amount="50")], rate="1.5")["problems"][0]["code"] == "OVER_LIMIT"


def test_receipt_required_above_threshold():
    assert run([line("100", receipt_required_above="25")])["problems"][0]["code"] == "RECEIPT_REQUIRED"
    assert run([line("100", receipt_required_above="25", has_receipt=True)])["compliant"]
    assert run([line("25", receipt_required_above="25")])["compliant"]
