"""Tax return and fixed asset arithmetic."""
from decimal import Decimal

from pydantic import BaseModel

from .money import ZERO, Amount, quantize, to_storage


class TaxRow(BaseModel):
    tax_code: str
    tax_name: str
    ledger: str
    direction: int
    taxable: Amount
    tax: Amount


class TaxReturnRequest(BaseModel):
    rows: list[TaxRow]


def _side(signed: Decimal) -> dict:
    return {"debit": to_storage(max(signed, ZERO)), "credit": to_storage(max(-signed, ZERO))}


def tax_return(req: TaxReturnRequest) -> dict:
    """Credit notes reduce their own side. A negative net means the authority owes the business."""
    boxes: dict[tuple[str, str], dict] = {}
    output = input_ = ZERO
    for row in req.rows:
        box = boxes.setdefault((row.ledger, row.tax_code), {
            "ledger": row.ledger, "tax_code": row.tax_code, "tax_name": row.tax_name, "taxable": ZERO, "tax": ZERO,
        })
        box["taxable"] += row.direction * row.taxable
        box["tax"] += row.direction * row.tax
        if row.ledger == "AR":
            output += row.direction * row.tax
        else:
            input_ += row.direction * row.tax
    net = output - input_
    entries = [
        {"role": "OUTPUT_TAX", **_side(output)},
        {"role": "INPUT_TAX", **_side(-input_)},
        {"role": "TAX_PAYABLE", **_side(-net)},
    ]
    return {
        "boxes": [
            {**b, "taxable": to_storage(b["taxable"]), "tax": to_storage(b["tax"])}
            for b in sorted(boxes.values(), key=lambda b: (b["ledger"], b["tax_code"]))
        ],
        "output_tax": to_storage(output),
        "input_tax": to_storage(input_),
        "net_payable": to_storage(net),
        "entries": [e for e in entries if Decimal(e["debit"]) != ZERO or Decimal(e["credit"]) != ZERO],
    }


class AssetInput(BaseModel):
    id: str
    method: str
    cost: Amount
    residual_value: Amount
    life_months: int
    accumulated: Amount
    months_charged: int
    rate_percent: Amount | None = None
    total_units: Amount | None = None
    units: Amount | None = None
    group: str = ""


class DepreciationRequest(BaseModel):
    functional_minor_units: int
    assets: list[AssetInput]


def _charge(asset: AssetInput, places: int) -> tuple[Decimal, str | None]:
    remaining = asset.cost - asset.residual_value - asset.accumulated
    if remaining <= ZERO:
        return ZERO, None
    if asset.method == "STRAIGHT_LINE":
        left = asset.life_months - asset.months_charged
        if left <= 1:
            return remaining, None  # the final month clears any rounding
        charge = quantize((asset.cost - asset.residual_value) / asset.life_months, places)
    elif asset.method == "REDUCING_BALANCE":
        if not asset.rate_percent:
            return ZERO, "A reducing balance asset needs a rate."
        charge = quantize((asset.cost - asset.accumulated) * asset.rate_percent / 100 / 12, places)
    elif asset.method == "UNITS_OF_PRODUCTION":
        if not asset.total_units or asset.units is None:
            return ZERO, "Enter the units produced this period."
        charge = quantize((asset.cost - asset.residual_value) * asset.units / asset.total_units, places)
    else:
        return ZERO, f"Unknown method {asset.method}."
    return min(charge, remaining), None


def depreciation(req: DepreciationRequest) -> dict:
    lines = []
    errors = []
    total = ZERO
    groups: dict[str, Decimal] = {}
    for asset in req.assets:
        charge, error = _charge(asset, req.functional_minor_units)
        if error:
            errors.append({"asset_id": asset.id, "message": error})
            continue
        if charge == ZERO:
            continue
        total += charge
        groups[asset.group] = groups.get(asset.group, ZERO) + charge
        lines.append({
            "asset_id": asset.id, "amount": to_storage(charge),
            "accumulated_after": to_storage(asset.accumulated + charge),
            "net_book_value": to_storage(asset.cost - asset.accumulated - charge),
        })
    return {
        "lines": lines, "total": to_storage(total), "valid": not errors, "errors": errors,
        "groups": [{"group": k, "amount": to_storage(v)} for k, v in groups.items()],
    }


class DisposalRequest(BaseModel):
    cost: Amount
    accumulated: Amount
    proceeds: Amount


def disposal(req: DisposalRequest) -> dict:
    nbv = req.cost - req.accumulated
    gain = req.proceeds - nbv
    entries = [
        {"role": "BANK", **_side(req.proceeds)},
        {"role": "ACCUMULATED", **_side(req.accumulated)},
        {"role": "COST", **_side(-req.cost)},
        {"role": "GAIN_LOSS", **_side(-gain)},
    ]
    return {
        "net_book_value": to_storage(nbv), "gain": to_storage(gain),
        "entries": [e for e in entries if Decimal(e["debit"]) != ZERO or Decimal(e["credit"]) != ZERO],
    }


class RegisterRow(BaseModel):
    id: str
    cost: Amount
    accumulated: Amount


class RegisterRequest(BaseModel):
    rows: list[RegisterRow]


def register(req: RegisterRequest) -> dict:
    cost = sum((r.cost for r in req.rows), ZERO)
    accumulated = sum((r.accumulated for r in req.rows), ZERO)
    return {
        "rows": [{"id": r.id, "net_book_value": to_storage(r.cost - r.accumulated)} for r in req.rows],
        "cost": to_storage(cost), "accumulated": to_storage(accumulated), "net_book_value": to_storage(cost - accumulated),
    }
