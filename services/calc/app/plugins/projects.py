"""Project accounting arithmetic: allocations, percentage of completion, profitability and project cash flow."""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize, ratio, to_storage

router = APIRouter()


class QuantityLine(BaseModel):
    key: str
    quantity: Amount
    unit_rate: Amount


class WeightLine(BaseModel):
    key: str
    weight: Amount


class AllocationRequest(BaseModel):
    functional_minor_units: int
    quantity_lines: list[QuantityLine] = []
    pool: Amount | None = None
    weight_lines: list[WeightLine] = []


def _share_out(pool: Decimal, lines: list[WeightLine], places: int) -> dict[str, Decimal]:
    """The last line with weight takes the remainder, so the shares always add back to the pool exactly."""
    total = sum((l.weight for l in lines), ZERO)
    shares: dict[str, Decimal] = {}
    given = ZERO
    weighted = [l for l in lines if l.weight > ZERO]
    for index, line in enumerate(weighted):
        share = pool - given if index == len(weighted) - 1 else quantize(pool * line.weight / total, places)
        shares[line.key] = share
        given += share
    return shares


@router.post("/v1/projects/allocation")
def allocation(req: AllocationRequest) -> dict:
    places = req.functional_minor_units
    errors: list[str] = []
    if req.pool is not None:
        if req.pool <= ZERO:
            errors.append("The cost pool must be more than zero.")
        if any(l.weight < ZERO for l in req.weight_lines):
            errors.append("Weights cannot be negative.")
        if sum((l.weight for l in req.weight_lines), ZERO) <= ZERO:
            errors.append("At least one project needs a weight above zero.")
        if errors:
            return {"valid": False, "errors": errors, "lines": [], "total": "0.0000"}
        shares = _share_out(quantize(req.pool, places), req.weight_lines, places)
        lines = [{"key": l.key, "amount": to_storage(shares.get(l.key, ZERO))} for l in req.weight_lines]
        return {"valid": True, "errors": [], "lines": lines, "total": to_storage(sum(shares.values(), ZERO))}
    amounts = [(l.key, quantize(l.quantity * l.unit_rate, places)) for l in req.quantity_lines]
    total = sum((a for _, a in amounts), ZERO)
    if total <= ZERO:
        errors.append("The allocation must be more than zero.")
    return {
        "valid": not errors, "errors": errors, "total": to_storage(total),
        "lines": [{"key": k, "amount": to_storage(a)} for k, a in amounts],
    }


class RecognitionRequest(BaseModel):
    functional_minor_units: int
    method: str
    contract_value: Amount
    cumulative_cost: Amount
    estimated_total_cost: Amount | None = None
    surveyed_percent: Amount | None = None
    revenue_in_ledger: Amount
    contract_asset_in_ledger: Amount
    contract_liability_in_ledger: Amount


def _entry(role: str, signed: Decimal) -> dict:
    """Positive is a debit."""
    return {"role": role, "debit": to_storage(max(signed, ZERO)), "credit": to_storage(max(-signed, ZERO))}


@router.post("/v1/projects/recognition")
def recognition(req: RecognitionRequest) -> dict:
    """
    Cumulative catch-up. Earned revenue less amounts billed is the contract position: an asset when
    earned is ahead of billing, a liability when behind. Billed is what the ledger holds as project
    revenue less the position already booked, so a reversal in the ledger needs no correction here.
    """
    places = req.functional_minor_units
    errors: list[str] = []
    fraction: Decimal | None = None
    if req.method == "COST_TO_COST":
        if not req.estimated_total_cost or req.estimated_total_cost <= ZERO:
            errors.append("Cost to cost needs an estimated total cost above zero.")
        else:
            fraction = min(req.cumulative_cost / req.estimated_total_cost, Decimal(1))
    elif req.method == "SURVEY":
        if req.surveyed_percent is None or not ZERO <= req.surveyed_percent <= Decimal(100):
            errors.append("Enter a surveyed percentage between 0 and 100.")
        else:
            fraction = req.surveyed_percent / 100
    else:
        errors.append(f"Unknown method {req.method}.")
    if fraction is None:
        return {"valid": False, "errors": errors}

    earned = quantize(req.contract_value * fraction, places)
    previous_position = req.contract_asset_in_ledger - req.contract_liability_in_ledger
    billed = req.revenue_in_ledger - previous_position
    position = earned - billed
    asset = max(position, ZERO)
    liability = max(-position, ZERO)
    adjustment = position - previous_position
    entries = [
        _entry("CONTRACT_ASSET", asset - req.contract_asset_in_ledger),
        _entry("CONTRACT_LIABILITY", req.contract_liability_in_ledger - liability),
        _entry("REVENUE", -adjustment),
    ]
    expected_loss = None
    if req.method == "COST_TO_COST" and req.estimated_total_cost > req.contract_value:
        expected_loss = to_storage(req.estimated_total_cost - req.contract_value)
    return {
        "valid": True, "errors": [],
        "percent_complete": to_storage(quantize(fraction * 100, 4)),
        "cumulative_revenue": to_storage(earned),
        "billed_to_date": to_storage(billed),
        "revenue_adjustment": to_storage(adjustment),
        "contract_asset": to_storage(asset),
        "contract_liability": to_storage(liability),
        "expected_loss": expected_loss,
        "entries": [e for e in entries if Decimal(e["debit"]) != ZERO or Decimal(e["credit"]) != ZERO],
    }


class CostClass(BaseModel):
    code: str
    label: str
    is_direct: bool
    budget: Amount
    actual: Amount


class ProfitabilityRow(BaseModel):
    id: str
    revenue: Amount
    budget_revenue: Amount
    classes: list[CostClass]


class ProfitabilityRequest(BaseModel):
    warning_percent: Amount
    rows: list[ProfitabilityRow]


def _flag(actual: Decimal, budget: Decimal, warning: Decimal) -> str:
    if budget == ZERO:
        return "OVERRUN" if actual > ZERO else "ON_TRACK"
    if actual > budget:
        return "OVERRUN"
    return "WARNING" if actual * 100 >= budget * warning else "ON_TRACK"


def _percent(numerator: Decimal, denominator: Decimal) -> str | None:
    value = ratio(numerator * 100, denominator, 2)
    return None if value is None else format(value, "f")


@router.post("/v1/projects/profitability")
def profitability(req: ProfitabilityRequest) -> dict:
    rows = []
    totals = {key: ZERO for key in ("revenue", "direct", "indirect", "budget")}
    for row in req.rows:
        direct = sum((c.actual for c in row.classes if c.is_direct), ZERO)
        indirect = sum((c.actual for c in row.classes if not c.is_direct), ZERO)
        cost = direct + indirect
        budget = sum((c.budget for c in row.classes), ZERO)
        gross = row.revenue - direct
        net = row.revenue - cost
        rows.append({
            "id": row.id,
            "revenue": to_storage(row.revenue),
            "direct_cost": to_storage(direct),
            "indirect_cost": to_storage(indirect),
            "total_cost": to_storage(cost),
            "gross_margin": to_storage(gross),
            "net_margin": to_storage(net),
            "gross_margin_percent": _percent(gross, row.revenue),
            "net_margin_percent": _percent(net, row.revenue),
            "budget_cost": to_storage(budget),
            "budget_variance": to_storage(budget - cost),
            "budget_used_percent": _percent(cost, budget),
            "budget_revenue": to_storage(row.budget_revenue),
            "budget_margin": to_storage(row.budget_revenue - budget),
            "flag": _flag(cost, budget, req.warning_percent),
            "classes": [{
                "code": c.code, "label": c.label, "is_direct": c.is_direct,
                "budget": to_storage(c.budget), "actual": to_storage(c.actual),
                "variance": to_storage(c.budget - c.actual),
                "flag": _flag(c.actual, c.budget, req.warning_percent),
            } for c in row.classes],
        })
        totals["revenue"] += row.revenue
        totals["direct"] += direct
        totals["indirect"] += indirect
        totals["budget"] += budget
    cost = totals["direct"] + totals["indirect"]
    return {
        "rows": rows,
        "revenue": to_storage(totals["revenue"]), "direct_cost": to_storage(totals["direct"]),
        "indirect_cost": to_storage(totals["indirect"]), "total_cost": to_storage(cost),
        "net_margin": to_storage(totals["revenue"] - cost), "net_margin_percent": _percent(totals["revenue"] - cost, totals["revenue"]),
        "budget_cost": to_storage(totals["budget"]), "budget_variance": to_storage(totals["budget"] - cost),
    }


class CashRow(BaseModel):
    month: str
    source: str
    direction: int
    amount: Amount
    tagged: Amount | None = None
    whole: Amount | None = None


class CashFlowRequest(BaseModel):
    rows: list[CashRow]


@router.post("/v1/projects/cash-flow")
def cash_flow(req: CashFlowRequest) -> dict:
    """A settled document counts for the share of it tagged to the project; direct items count in full."""
    months: dict[str, dict[str, Decimal]] = {}
    for row in req.rows:
        cash = row.amount
        if row.whole is not None:
            cash = ZERO if row.whole == ZERO else row.amount * (row.tagged or ZERO) / row.whole
        bucket = months.setdefault(row.month, {"inflow": ZERO, "outflow": ZERO})
        if row.direction * cash >= ZERO:
            bucket["inflow"] += row.direction * cash
        else:
            bucket["outflow"] += -row.direction * cash
    running = ZERO
    out = []
    total_in = total_out = ZERO
    for month in sorted(months):
        bucket = months[month]
        net = bucket["inflow"] - bucket["outflow"]
        running += net
        total_in += bucket["inflow"]
        total_out += bucket["outflow"]
        out.append({
            "month": month, "inflow": to_storage(bucket["inflow"]), "outflow": to_storage(bucket["outflow"]),
            "net": to_storage(net), "cumulative": to_storage(running),
        })
    return {"months": out, "inflow": to_storage(total_in), "outflow": to_storage(total_out), "net": to_storage(total_in - total_out)}


class PositionRow(BaseModel):
    asset: Amount
    liability: Amount


class PositionRequest(BaseModel):
    rows: list[PositionRow]


@router.post("/v1/projects/positions")
def positions(req: PositionRequest) -> dict:
    return {
        "contract_asset": to_storage(sum((r.asset for r in req.rows), ZERO)),
        "contract_liability": to_storage(sum((r.liability for r in req.rows), ZERO)),
    }
