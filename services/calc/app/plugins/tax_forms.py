"""Statutory tax forms: box values from a form's definition and the period's tax lines.

A SUM box adds the taxable amount or the tax of the tax codes an organisation has mapped to it, optionally only on
sales (AR) or purchases (AP). A FORMULA box adds or subtracts other boxes. Credit notes carry direction -1 and reduce
their side, as on the return itself. Every figure is Decimal; nothing is rounded except as the form says.
"""
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..money import ZERO, Amount, to_storage

router = APIRouter()


class FormLine(BaseModel):
    tax_code: str
    ledger: str  # AR (sales) or AP (purchases)
    direction: int  # 1, or -1 for a credit note
    taxable: Amount
    tax: Amount


class FormTerm(BaseModel):
    box_code: str
    sign: int  # 1 or -1


class FormBox(BaseModel):
    box_code: str
    label: str
    kind: str  # SUM or FORMULA
    measure: str | None = None  # TAXABLE or TAX, for SUM
    ledger: str | None = None  # AR, AP, or None for both, for SUM
    tax_codes: list[str] = []  # the organisation's mapping, for SUM
    terms: list[FormTerm] = []  # for FORMULA
    whole_units: bool = False  # the authority asks for whole currency units in this box


class FormRequest(BaseModel):
    boxes: list[FormBox]
    lines: list[FormLine]


@router.post("/v1/tax/form")
def tax_form(req: FormRequest):
    by_code = {b.box_code: b for b in req.boxes}
    if len(by_code) != len(req.boxes):
        raise HTTPException(422, "A box code appears twice in the form.")
    values: dict[str, Decimal] = {}
    visiting: set[str] = set()

    def value(code: str) -> Decimal:
        if code in values:
            return values[code]
        box = by_code.get(code)
        if box is None:
            raise HTTPException(422, f"Box {code} is used in a formula but is not on the form.")
        if code in visiting:
            raise HTTPException(422, f"Box {code} depends on itself.")
        visiting.add(code)
        if box.kind == "SUM":
            if box.measure not in ("TAXABLE", "TAX"):
                raise HTTPException(422, f"Box {code} must add the taxable amount or the tax.")
            wanted = set(box.tax_codes)
            total = sum(
                (line.direction * (line.taxable if box.measure == "TAXABLE" else line.tax)
                 for line in req.lines if line.tax_code in wanted and (box.ledger is None or line.ledger == box.ledger)),
                ZERO,
            )
        elif box.kind == "FORMULA":
            if not box.terms:
                raise HTTPException(422, f"Formula box {code} has no terms.")
            total = sum((term.sign * value(term.box_code) for term in box.terms), ZERO)
        else:
            raise HTTPException(422, f"Box {code} has an unknown kind {box.kind}.")
        if box.whole_units:
            total = total.quantize(Decimal(1), rounding=ROUND_HALF_UP)
        visiting.discard(code)
        values[code] = total
        return total

    result = [{"box_code": b.box_code, "label": b.label, "value": to_storage(value(b.box_code))} for b in req.boxes]
    mapped = {c for b in req.boxes if b.kind == "SUM" for c in b.tax_codes}
    unmapped = sorted({line.tax_code for line in req.lines} - mapped)
    return {"boxes": result, "unmapped_tax_codes": unmapped}
