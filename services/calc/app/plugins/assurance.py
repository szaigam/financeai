"""Risk, audit and close arithmetic. Rates and populations arrive with each request; nothing here holds a policy."""
import hashlib
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize, to_storage

router = APIRouter()
HUNDRED = Decimal(100)


class EclBucket(BaseModel):
    label: str
    exposure: Amount
    rate_percent: Amount


class EclRequest(BaseModel):
    buckets: list[EclBucket]
    existing_allowance: Amount
    minor_units: int


@router.post("/v1/assurance/ecl")
def expected_credit_loss(req: EclRequest) -> dict:
    """Provision matrix: each aging bucket's exposure times its rate. A credit balance in a bucket carries no allowance."""
    lines = []
    total = ZERO
    for bucket in req.buckets:
        allowance = quantize(max(bucket.exposure, ZERO) * bucket.rate_percent / HUNDRED, req.minor_units)
        total += allowance
        lines.append({"label": bucket.label, "exposure": to_storage(bucket.exposure), "rate_percent": format(bucket.rate_percent, "f"), "allowance": to_storage(allowance)})
    return {"lines": lines, "required": to_storage(total), "existing": to_storage(req.existing_allowance), "adjustment": to_storage(total - req.existing_allowance)}


class Exposure(BaseModel):
    name: str
    amount: Amount


class ConcentrationRequest(BaseModel):
    rows: list[Exposure]
    top: int


@router.post("/v1/assurance/concentration")
def concentration(req: ConcentrationRequest) -> dict:
    owed = sorted((r for r in req.rows if r.amount > ZERO), key=lambda r: r.amount, reverse=True)
    total = sum((r.amount for r in owed), ZERO)
    rows = [{"name": r.name, "amount": to_storage(r.amount), "share_percent": format(quantize(r.amount / total * HUNDRED, 2), "f")} for r in owed]
    top = sum((r.amount for r in owed[: req.top]), ZERO)
    return {
        "rows": rows, "total": to_storage(total), "top_count": min(req.top, len(owed)),
        "top_share_percent": None if total == ZERO else format(quantize(top / total * HUNDRED, 2), "f"),
    }


class SampleRequest(BaseModel):
    population: list[str]
    size: int
    seed: str


@router.post("/v1/assurance/sample")
def sample(req: SampleRequest) -> dict:
    """Ranks each item by a hash of the seed and its id, so anyone with the seed and the population can reproduce the selection."""
    ranked = sorted(set(req.population), key=lambda item: hashlib.sha256(f"{req.seed}|{item}".encode()).hexdigest())
    return {"selected": ranked[: max(req.size, 0)], "population_size": len(ranked), "method": "SHA-256 rank of seed and journal id"}


class SubstantiationRow(BaseModel):
    id: str
    ledger_balance: Amount
    supported_balance: Amount | None = None


class SubstantiationRequest(BaseModel):
    rows: list[SubstantiationRow]


@router.post("/v1/assurance/substantiation")
def substantiation(req: SubstantiationRequest) -> dict:
    rows = []
    for row in req.rows:
        difference = None if row.supported_balance is None else row.ledger_balance - row.supported_balance
        rows.append({"id": row.id, "difference": None if difference is None else to_storage(difference), "agrees": difference == ZERO})
    return {"rows": rows, "unsupported": sum(1 for r in rows if not r["agrees"])}
