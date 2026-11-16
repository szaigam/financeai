"""Purchase order arithmetic: values ordered, received and billed, and the three-way check."""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize, to_storage

router = APIRouter()
HUNDRED = Decimal(100)


class OrderLine(BaseModel):
    id: str
    quantity: Amount
    received: Amount
    unit_price: Amount


class MatchRequest(BaseModel):
    lines: list[OrderLine]
    billed_before: Amount
    this_bill: Amount
    tolerance_percent: Amount
    tolerance_amount: Amount = ZERO
    minor_units: int


@router.post("/v1/purchasing/match")
def match(req: MatchRequest) -> dict:
    """A bill passes when everything billed on the order, this bill included, stays within the value received plus the tolerance."""
    ordered = sum((l.quantity * l.unit_price for l in req.lines), ZERO)
    received = sum((l.received * l.unit_price for l in req.lines), ZERO)
    billed = req.billed_before + req.this_bill
    limit = quantize(received * (1 + req.tolerance_percent / HUNDRED) + req.tolerance_amount, req.minor_units)
    lines = [{
        "id": l.id, "ordered_value": to_storage(l.quantity * l.unit_price), "received_value": to_storage(l.received * l.unit_price),
        "to_receive": to_storage(max(l.quantity - l.received, ZERO)), "to_bill_quantity": to_storage(l.received),
    } for l in req.lines]
    return {
        "ordered_value": to_storage(ordered), "received_value": to_storage(received), "billed_value": to_storage(billed), "limit": to_storage(limit),
        "unbilled_received": to_storage(max(received - req.billed_before, ZERO)), "excess": to_storage(max(billed - limit, ZERO)),
        "within": billed <= limit, "fully_received": all(l.received >= l.quantity for l in req.lines), "lines": lines,
    }
