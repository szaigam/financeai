"""Arithmetic for the platform module: import balance checks and subscription invoice totals."""
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, to_storage

router = APIRouter()


class JournalGroup(BaseModel):
    key: str
    debits: list[Amount]
    credits: list[Amount]


class BalanceCheckRequest(BaseModel):
    groups: list[JournalGroup]


@router.post("/v1/platform/balance-check")
def balance_check(req: BalanceCheckRequest):
    results = []
    for group in req.groups:
        debit = sum(group.debits, ZERO)
        credit = sum(group.credits, ZERO)
        results.append({
            "key": group.key,
            "debit": to_storage(debit),
            "credit": to_storage(credit),
            "difference": to_storage(debit - credit),
            "balanced": debit == credit,
        })
    return {"groups": results, "balanced": all(r["balanced"] for r in results)}


class InvoiceTotalRequest(BaseModel):
    subtotal: Amount
    tax_rate_percent: Amount
    minor_units: int


@router.post("/v1/platform/invoice-total")
def invoice_total(req: InvoiceTotalRequest):
    """Tax rounds half up to the currency's minor unit. amount_minor is the integer a gateway charges."""
    unit = Decimal(1).scaleb(-req.minor_units)
    subtotal = req.subtotal.quantize(unit, rounding=ROUND_HALF_UP)
    tax = (subtotal * req.tax_rate_percent / Decimal(100)).quantize(unit, rounding=ROUND_HALF_UP)
    total = subtotal + tax
    return {
        "subtotal": to_storage(subtotal),
        "tax_amount": to_storage(tax),
        "total": to_storage(total),
        "amount_minor": str(int(total.scaleb(req.minor_units))),
    }
