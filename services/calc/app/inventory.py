"""Inventory costing and expense claim arithmetic."""
from pydantic import BaseModel

from .money import ZERO, Amount, quantize, to_storage


class Layer(BaseModel):
    id: str
    received_on: str
    quantity: Amount
    value: Amount


class IssueRequest(BaseModel):
    method: str
    quantity: Amount
    layers: list[Layer]
    functional_minor_units: int


def issue(req: IssueRequest) -> dict:
    """Weighted average keeps one merged layer, so the methods differ only in which layer goes first."""
    available = sum((l.quantity for l in req.layers), ZERO)
    if req.quantity <= ZERO:
        return {"valid": False, "error": "Quantity must be above zero.", "value": "0.0000", "consumption": []}
    if req.quantity > available:
        return {"valid": False, "error": f"Only {available.normalize():f} available.", "value": "0.0000", "consumption": []}

    ordered = sorted(req.layers, key=lambda l: l.received_on, reverse=req.method == "LIFO")
    left = req.quantity
    total = ZERO
    consumption = []
    for layer in ordered:
        if left <= ZERO:
            break
        if layer.quantity <= ZERO:
            continue
        take = min(left, layer.quantity)
        # Emptying a layer takes its exact remaining value, so rounding never strands a balance.
        value = layer.value if take == layer.quantity else quantize(layer.value * take / layer.quantity, req.functional_minor_units)
        left -= take
        total += value
        consumption.append({
            "layer_id": layer.id, "quantity": to_storage(take), "value": to_storage(value),
            "remaining_quantity": to_storage(layer.quantity - take), "remaining_value": to_storage(layer.value - value),
        })
    return {"valid": True, "error": None, "value": to_storage(total), "consumption": consumption}


class ReceiptLine(BaseModel):
    quantity: Amount
    unit_cost: Amount


class ReceiptRequest(BaseModel):
    lines: list[ReceiptLine]
    functional_minor_units: int


def receipt(req: ReceiptRequest) -> dict:
    values = [quantize(l.quantity * l.unit_cost, req.functional_minor_units) for l in req.lines]
    return {"values": [to_storage(v) for v in values], "total": to_storage(sum(values, ZERO))}


class WriteDownRequest(BaseModel):
    amount: Amount
    layers: list[Layer]
    functional_minor_units: int


def write_down(req: WriteDownRequest) -> dict:
    """Spreads a value reduction across layers by value; the last layer absorbs the rounding."""
    held = sum((l.value for l in req.layers), ZERO)
    if req.amount <= ZERO:
        return {"valid": False, "error": "Enter the amount to write down.", "consumption": []}
    if req.amount > held:
        return {"valid": False, "error": "A write-down cannot exceed the stock value.", "consumption": []}
    left = req.amount
    live = [l for l in req.layers if l.value > ZERO]
    consumption = []
    for index, layer in enumerate(live):
        cut = left if index == len(live) - 1 else min(left, quantize(req.amount * layer.value / held, req.functional_minor_units))
        left -= cut
        consumption.append({
            "layer_id": layer.id, "quantity": "0.0000", "value": to_storage(cut),
            "remaining_quantity": to_storage(layer.quantity), "remaining_value": to_storage(layer.value - cut),
        })
    return {"valid": True, "error": None, "consumption": consumption}


class ValuationRow(BaseModel):
    item_id: str
    sku: str
    name: str
    unit: str
    warehouse: str
    quantity: Amount
    value: Amount
    net_realisable_value: Amount | None = None


class ValuationRequest(BaseModel):
    rows: list[ValuationRow]


def valuation(req: ValuationRequest) -> dict:
    rows = []
    total = shortfall_total = ZERO
    for row in req.rows:
        unit_cost = row.value / row.quantity if row.quantity else ZERO
        shortfall = ZERO
        if row.net_realisable_value is not None:
            shortfall = max(row.value - row.quantity * row.net_realisable_value, ZERO)
        total += row.value
        shortfall_total += shortfall
        rows.append({
            **row.model_dump(exclude={"quantity", "value", "net_realisable_value"}),
            "quantity": to_storage(row.quantity), "value": to_storage(row.value),
            "unit_cost": to_storage(unit_cost), "nrv_shortfall": to_storage(shortfall),
        })
    return {"rows": rows, "total": to_storage(total), "nrv_shortfall": to_storage(shortfall_total)}


class ClaimLine(BaseModel):
    amount: Amount
    limit_amount: Amount | None = None
    receipt_required_above: Amount | None = None
    has_receipt: bool = False
    has_justification: bool = False


class ClaimRequest(BaseModel):
    lines: list[ClaimLine]
    exchange_rate: Amount
    functional_minor_units: int


def claim(req: ClaimRequest) -> dict:
    """Over-limit lines need a justification and large lines a receipt; both are checked at submission."""
    problems = []
    lines = []
    total = base_total = ZERO
    for no, line in enumerate(req.lines, start=1):
        base = quantize(line.amount * req.exchange_rate, req.functional_minor_units)
        total += line.amount
        base_total += base
        over_limit = line.limit_amount is not None and base > line.limit_amount
        needs_receipt = line.receipt_required_above is not None and base > line.receipt_required_above
        if over_limit and not line.has_justification:
            problems.append({"line": no, "code": "OVER_LIMIT", "message": f"Line {no} is over the policy limit and needs a justification."})
        if needs_receipt and not line.has_receipt:
            problems.append({"line": no, "code": "RECEIPT_REQUIRED", "message": f"Line {no} needs a receipt reference."})
        lines.append({"line_no": no, "base_amount": to_storage(base), "over_limit": over_limit})
    return {"lines": lines, "total": to_storage(total), "base_total": to_storage(base_total), "problems": problems, "compliant": not problems}



class SumRequest(BaseModel):
    values: list[Amount]


def total(req: SumRequest) -> dict:
    return {"total": to_storage(sum(req.values, ZERO))}
