import pytest
from fastapi import HTTPException

from app.plugins.tax_forms import FormRequest, tax_form


def line(code, ledger, taxable, tax, direction=1):
    return {"tax_code": code, "ledger": ledger, "direction": direction, "taxable": taxable, "tax": tax}


BOXES = [
    {"box_code": "1", "label": "Tax on sales", "kind": "SUM", "measure": "TAX", "ledger": "AR", "tax_codes": ["STD", "RED"]},
    {"box_code": "2", "label": "Tax reclaimed", "kind": "SUM", "measure": "TAX", "ledger": "AP", "tax_codes": ["STD"]},
    {"box_code": "3", "label": "Net", "kind": "FORMULA", "terms": [{"box_code": "1", "sign": 1}, {"box_code": "2", "sign": -1}]},
    {"box_code": "4", "label": "Sales before tax", "kind": "SUM", "measure": "TAXABLE", "ledger": "AR", "tax_codes": ["STD", "RED", "ZERO"], "whole_units": True},
]


def test_boxes_add_mapped_codes_and_credit_notes_reduce_them():
    r = tax_form(FormRequest(boxes=BOXES, lines=[
        line("STD", "AR", "1000.40", "200.08"), line("RED", "AR", "100", "5"), line("STD", "AR", "100", "20", direction=-1),
        line("STD", "AP", "300", "60"), line("ZERO", "AR", "50", "0"),
    ]))
    values = {b["box_code"]: b["value"] for b in r["boxes"]}
    assert values == {"1": "185.0800", "2": "60.0000", "3": "125.0800", "4": "1050.0000"}
    assert r["unmapped_tax_codes"] == []


def test_lists_tax_codes_no_box_takes():
    r = tax_form(FormRequest(boxes=BOXES[:1], lines=[line("STD", "AR", "10", "2"), line("EXEMPT", "AR", "5", "0")]))
    assert r["unmapped_tax_codes"] == ["EXEMPT"]


def test_refuses_a_formula_that_loops_or_names_a_missing_box():
    loop = [{"box_code": "A", "label": "A", "kind": "FORMULA", "terms": [{"box_code": "B", "sign": 1}]},
            {"box_code": "B", "label": "B", "kind": "FORMULA", "terms": [{"box_code": "A", "sign": 1}]}]
    with pytest.raises(HTTPException, match="depends on itself"):
        tax_form(FormRequest(boxes=loop, lines=[]))
    with pytest.raises(HTTPException, match="not on the form"):
        tax_form(FormRequest(boxes=[{"box_code": "A", "label": "A", "kind": "FORMULA", "terms": [{"box_code": "Z", "sign": 1}]}], lines=[]))
