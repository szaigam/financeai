"""Arithmetic for the platform module: import balance checks and subscription invoice totals."""
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter, HTTPException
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


class ProrationRequest(BaseModel):
    paid_subtotal: Amount  # what the invoice for the current period charged before tax
    target_price: Amount  # the new plan's price for a whole period, before tax
    period_start: date  # first day of the paid period
    renews_on: date  # first day after it
    on: date  # the day the change takes effect
    minor_units: int


@router.post("/v1/platform/proration")
def proration(req: ProrationRequest):
    """Day-based proration of a plan change inside a paid period. Positive net is owed; negative is credited."""
    if req.renews_on <= req.period_start:
        raise HTTPException(422, "The paid period has no days.")
    unit = Decimal(1).scaleb(-req.minor_units)
    days = Decimal((req.renews_on - req.period_start).days)
    left = Decimal(max(0, min((req.renews_on - req.on).days, int(days))))
    unused = (req.paid_subtotal * left / days).quantize(unit, rounding=ROUND_HALF_UP)
    new_cost = (req.target_price * left / days).quantize(unit, rounding=ROUND_HALF_UP)
    net = new_cost - unused
    return {
        "days_in_period": int(days),
        "days_remaining": int(left),
        "unused_credit": to_storage(unused),
        "new_plan_cost": to_storage(new_cost),
        "net": to_storage(net),
        "net_payable": to_storage(max(net, ZERO)),
        "net_credit": to_storage(max(-net, ZERO)),
    }
