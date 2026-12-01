from app.plugins.statements import DirectCashFlowRequest, cash_flow_direct

LINES = [
    {"code": "CUSTOMERS", "activity": "OPERATING", "label": "Cash received from customers", "sort_order": 1},
    {"code": "SUPPLIERS_EMPLOYEES", "activity": "OPERATING", "label": "Cash paid to suppliers and employees", "sort_order": 3},
    {"code": "TAX", "activity": "OPERATING", "label": "Income taxes paid", "sort_order": 5},
    {"code": "OTHER_OPERATING", "activity": "OPERATING", "label": "Other operating cash flows", "sort_order": 6},
    {"code": "NON_CURRENT_ASSETS", "activity": "INVESTING", "label": "Purchase and sale of non-current assets", "sort_order": 10},
    {"code": "OTHER_INVESTING", "activity": "INVESTING", "label": "Other investing", "sort_order": 12},
    {"code": "BORROWINGS", "activity": "FINANCING", "label": "Borrowings", "sort_order": 20},
    {"code": "OTHER_FINANCING", "activity": "FINANCING", "label": "Other financing", "sort_order": 22},
    {"code": "NON_CASH", "activity": "NON_CASH", "label": "Non-cash items", "sort_order": 30},
]
MAP = [
    {"activity": "OPERATING", "subtype_code": "REVENUE", "line_code": "CUSTOMERS"},
    {"activity": "OPERATING", "subtype_code": "RECEIVABLES", "line_code": "CUSTOMERS"},
    {"activity": "OPERATING", "subtype_code": "OPEX", "line_code": "SUPPLIERS_EMPLOYEES"},
    {"activity": "OPERATING", "subtype_code": "TAX", "line_code": "TAX"},
    {"activity": "INVESTING", "subtype_code": "NON_CURRENT_ASSET", "line_code": "NON_CURRENT_ASSETS"},
    {"activity": "FINANCING", "subtype_code": "LONG_TERM_DEBT", "line_code": "BORROWINGS"},
]


def line(subtype, tag, debit="0", credit="0"):
    return {"subtype": subtype, "cash_flow_tag": tag, "debit": debit, "credit": credit}


def run(journals, opening=None):
    return cash_flow_direct(DirectCashFlowRequest(
        journals=[{"journal_id": str(i), "lines": j} for i, j in enumerate(journals)], lines=LINES, map=MAP, opening_cash=opening))


def amounts(r):
    return {ln["code"]: ln["amount"] for s in r["sections"] for ln in s["lines"]}


def test_direct_method_by_hand():
    r = run([
        [line("CASH", "CASH", debit="1000.50"), line("REVENUE", "OPERATING", credit="1000.50")],      # cash sale
        [line("CASH", "CASH", debit="300"), line("RECEIVABLES", "OPERATING", credit="300")],          # customer pays an invoice
        [line("OPEX", "OPERATING", debit="250.25"), line("CASH", "CASH", credit="250.25")],           # rent paid
        [line("NON_CURRENT_ASSET", "INVESTING", debit="5000"), line("CASH", "CASH", credit="5000")],  # equipment bought
        [line("CASH", "CASH", debit="4000"), line("LONG_TERM_DEBT", "FINANCING", credit="4000")],     # loan drawn
        [line("CASH", "CASH", debit="100"), line("CASH", "CASH", credit="100")],                      # transfer between banks
    ], opening="2000")
    assert amounts(r) == {"CUSTOMERS": "1300.5000", "SUPPLIERS_EMPLOYEES": "-250.2500", "NON_CURRENT_ASSETS": "-5000.0000", "BORROWINGS": "4000.0000"}
    assert r["net_change"] == "50.2500" and r["cash_movement"] == "50.2500" and r["agrees"] is True
    assert r["closing_cash"] == "2050.2500"
    assert r["transfers"] == 1


def test_a_sale_with_tax_splits_exactly_and_an_unmapped_subtype_falls_to_other():
    # Cash 118 for revenue 100 and sales tax 18 (an other current liability, not mapped): 100 to customers, 18 to other.
    r = run([[line("CASH", "CASH", debit="118"), line("REVENUE", "OPERATING", credit="100"), line("OTHER_CURRENT_LIABILITY", "OPERATING", credit="18")]])
    assert amounts(r) == {"CUSTOMERS": "100.0000", "OTHER_OPERATING": "18.0000"}
    assert r["agrees"] is True


def test_non_cash_lines_in_a_cash_journal_are_shown_not_hidden():
    # An uploaded statement journal can carry depreciation beside cash: it is its own line and the total still agrees.
    r = run([[line("CASH", "CASH", debit="60"), line("REVENUE", "OPERATING", credit="100"), line("DEPRECIATION", "NON_CASH", debit="40")]])
    assert amounts(r) == {"CUSTOMERS": "100.0000", "NON_CASH": "-40.0000"}
    assert r["agrees"] is True


def test_an_unbalanced_journal_is_reported_not_absorbed():
    r = run([[line("CASH", "CASH", debit="10"), line("REVENUE", "OPERATING", credit="9")]])
    assert r["unbalanced_journals"] == ["0"] and r["net_change"] == "0.0000"


def test_nothing_moved_cash():
    r = run([])
    assert r["net_change"] == "0.0000" and r["agrees"] is True and r["closing_cash"] is None
