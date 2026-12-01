from app.subledger import DocumentRequest, document
from app.tax_assets import (
    DepreciationRequest,
    DisposalRequest,
    RegisterRequest,
    TaxReturnRequest,
    depreciation,
    disposal,
    register,
    tax_return,
)


def doc(lines, inclusive=False, rate="1", minor=2, functional=2):
    return document(DocumentRequest(
        lines=[{"quantity": q, "unit_price": p, "tax_percent": t} for q, p, t in lines], exchange_rate=rate,
        currency_minor_units=minor, functional_minor_units=functional, tax_inclusive=inclusive,
    ))


def row(code, ledger, taxable, tax, direction=1):
    return {"tax_code": code, "tax_name": code, "ledger": ledger, "direction": direction, "taxable": taxable, "tax": tax}


def asset(**over):
    return {
        "id": "a", "method": "STRAIGHT_LINE", "cost": "1000", "residual_value": "100", "life_months": 3,
        "accumulated": "0", "months_charged": 0, **over,
    }


def run(*assets, minor=2):
    return depreciation(DepreciationRequest(functional_minor_units=minor, assets=list(assets)))


def test_exclusive_tax_is_added_to_the_net():
    result = doc([("2", "50", "20")])
    assert result["net_total"] == "100.0000"
    assert result["tax_total"] == "20.0000"
    assert result["total"] == "120.0000"
    assert result["lines"][0]["amount"] == "100.0000"
    assert result["lines"][0]["tax_amount"] == "20.0000"


def test_inclusive_tax_is_extracted_from_the_price():
    result = doc([("1", "120", "20")], inclusive=True)
    assert result["net_total"] == "100.0000"
    assert result["tax_total"] == "20.0000"
    assert result["total"] == "120.0000"


def test_inclusive_rounding_keeps_the_gross_exact():
    result = doc([("1", "9.99", "7.5")], inclusive=True)
    assert result["total"] == "9.9900"
    assert result["net_total"] == "9.2900"
    assert result["tax_total"] == "0.7000"


def test_tax_rounds_to_the_document_currency():
    assert doc([("1", "333", "10")], minor=0)["tax_total"] == "33.0000"
    assert doc([("1", "1.005", "10")], minor=3)["tax_total"] == "0.1010"


def test_foreign_tax_converts_to_base_per_line():
    result = doc([("1", "100", "20")], rate="1.5")
    assert result["base_total"] == "180.0000"
    assert result["lines"][0]["base_tax_amount"] == "30.0000"


def test_no_tax_leaves_documents_as_before():
    result = doc([("1", "100", "0")])
    assert result["total"] == "100.0000" and result["tax_total"] == "0.0000"


def test_return_nets_output_against_input():
    result = tax_return(TaxReturnRequest(rows=[row("STD", "AR", "1000", "200"), row("STD", "AP", "400", "80")]))
    assert result["net_payable"] == "120.0000"
    roles = {e["role"]: e for e in result["entries"]}
    assert roles["OUTPUT_TAX"]["debit"] == "200.0000"
    assert roles["INPUT_TAX"]["credit"] == "80.0000"
    assert roles["TAX_PAYABLE"]["credit"] == "120.0000"


def test_credit_notes_reduce_their_side():
    result = tax_return(TaxReturnRequest(rows=[row("STD", "AR", "1000", "200"), row("STD", "AR", "100", "20", direction=-1)]))
    assert result["output_tax"] == "180.0000"
    assert result["boxes"][0]["taxable"] == "900.0000"


def test_refund_position_debits_payable():
    result = tax_return(TaxReturnRequest(rows=[row("STD", "AR", "100", "20"), row("STD", "AP", "500", "100")]))
    assert result["net_payable"] == "-80.0000"
    assert next(e for e in result["entries"] if e["role"] == "TAX_PAYABLE")["debit"] == "80.0000"


def test_zero_rated_sales_appear_without_tax_entries():
    result = tax_return(TaxReturnRequest(rows=[row("ZERO", "AR", "500", "0")]))
    assert result["boxes"][0]["taxable"] == "500.0000"
    assert result["entries"] == []


def test_straight_line_charges_the_depreciable_amount_evenly():
    assert run(asset())["lines"][0]["amount"] == "300.0000"


def test_final_month_clears_rounding_exactly():
    a = asset(cost="1000", residual_value="0", accumulated="666.66", months_charged=2)
    line = run(a)["lines"][0]
    assert line["amount"] == "333.3400" and line["net_book_value"] == "0.0000"


def test_no_charge_past_the_residual_value():
    assert run(asset(accumulated="900", months_charged=3))["lines"] == []
    assert run(asset(accumulated="850", months_charged=1))["lines"][0]["amount"] == "50.0000"


def test_reducing_balance_uses_book_value():
    a = asset(method="REDUCING_BALANCE", rate_percent="12", accumulated="200", residual_value="0")
    assert run(a)["lines"][0]["amount"] == "8.0000"


def test_reducing_balance_stops_at_residual():
    a = asset(method="REDUCING_BALANCE", rate_percent="120", accumulated="895", residual_value="100")
    assert run(a)["lines"][0]["amount"] == "5.0000"


def test_units_of_production_follows_usage():
    a = asset(method="UNITS_OF_PRODUCTION", total_units="1000", units="50")
    assert run(a)["lines"][0]["amount"] == "45.0000"


def test_missing_inputs_are_errors_not_zero_charges():
    assert not run(asset(method="UNITS_OF_PRODUCTION", total_units="1000"))["valid"]
    assert not run(asset(method="REDUCING_BALANCE"))["valid"]


def test_depreciation_rounds_to_functional_minor_units():
    assert run(asset(cost="1000", residual_value="0", life_months=7), minor=0)["lines"][0]["amount"] == "143.0000"


def test_disposal_gain():
    result = disposal(DisposalRequest(cost="1000", accumulated="700", proceeds="400"))
    assert result["gain"] == "100.0000"
    assert next(e for e in result["entries"] if e["role"] == "GAIN_LOSS")["credit"] == "100.0000"
    debit = sum(float(e["debit"]) for e in result["entries"])
    credit = sum(float(e["credit"]) for e in result["entries"])
    assert debit == credit


def test_disposal_loss_with_no_proceeds():
    result = disposal(DisposalRequest(cost="1000", accumulated="700", proceeds="0"))
    assert result["gain"] == "-300.0000"
    assert next(e for e in result["entries"] if e["role"] == "GAIN_LOSS")["debit"] == "300.0000"
    assert not any(e["role"] == "BANK" for e in result["entries"])


def test_register_totals():
    result = register(RegisterRequest(rows=[{"id": "a", "cost": "100", "accumulated": "30"}, {"id": "b", "cost": "50", "accumulated": "0"}]))
    assert result["net_book_value"] == "120.0000" and result["rows"][0]["net_book_value"] == "70.0000"
