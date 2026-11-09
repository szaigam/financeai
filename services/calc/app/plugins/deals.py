"""Deal pipeline: counts, values, win rate and trend, read as at any date from each deal's stage history."""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, fmt, pct_change, quantize, to_storage

router = APIRouter()
HUNDRED = Decimal(100)


class Stage(BaseModel):
    code: str
    is_closed: bool
    is_won: bool
    probability: Amount | None = None


class StageEvent(BaseModel):
    to: str
    at: str  # 'YYYY-MM-DD HH:MM:SS.fff', so text order is time order


class Deal(BaseModel):
    id: str
    type: str
    value: Amount | None = None
    probability: Amount | None = None  # overrides the stage's
    created_at: str
    events: list[StageEvent] = []


class Month(BaseModel):
    label: str
    end: str


class PipelineRequest(BaseModel):
    stages: list[Stage]  # in pipeline order
    deals: list[Deal]
    as_of: str
    previous_as_of: str
    months: list[Month] = []


def _stage_at(deal: Deal, at: str, first: str) -> str | None:
    """The stage a deal was in at a moment, or None if it did not exist yet."""
    if deal.created_at > at:
        return None
    reached = [e for e in deal.events if e.at <= at]
    return max(reached, key=lambda e: e.at).to if reached else first


def _snapshot(req: PipelineRequest, at: str) -> dict:
    stages = {s.code: s for s in req.stages}
    first = req.stages[0].code
    counts = {"total": 0, "active": 0, "won": 0, "lost": 0, "unvalued_active": 0}
    active_value = won_value = weighted = ZERO
    by_stage: dict[str, list[Deal]] = {s.code: [] for s in req.stages}
    for deal in req.deals:
        code = _stage_at(deal, at, first)
        if code is None or code not in stages:
            continue
        stage = stages[code]
        counts["total"] += 1
        by_stage[code].append(deal)
        value = deal.value or ZERO
        if not stage.is_closed:
            counts["active"] += 1
            active_value += value
            if deal.value is None:
                counts["unvalued_active"] += 1
            probability = deal.probability if deal.probability is not None else stage.probability
            if probability is not None:
                weighted += value * probability / HUNDRED
        elif stage.is_won:
            counts["won"] += 1
            won_value += value
        else:
            counts["lost"] += 1
    decided = counts["won"] + counts["lost"]
    win_rate = quantize(Decimal(counts["won"]) / Decimal(decided) * HUNDRED, 2) if decided else None
    return {"counts": counts, "active_value": active_value, "won_value": won_value, "weighted": weighted, "win_rate": win_rate, "by_stage": by_stage}


def _pct(current: Decimal | int, previous: Decimal | int) -> str | None:
    return fmt(pct_change(Decimal(current), Decimal(previous)))


@router.post("/v1/deals/pipeline")
def pipeline(req: PipelineRequest) -> dict:
    now, before = _snapshot(req, req.as_of), _snapshot(req, req.previous_as_of)
    c, p = now["counts"], before["counts"]
    kpis = {
        "total": {"value": c["total"], "change_pct": _pct(c["total"], p["total"])},
        "active": {"value": c["active"], "amount": to_storage(now["active_value"]), "change_pct": _pct(c["active"], p["active"])},
        "won": {"value": c["won"], "amount": to_storage(now["won_value"]), "change_pct": _pct(c["won"], p["won"])},
        "win_rate": {
            "value": fmt(now["win_rate"]),
            "change_pp": fmt(now["win_rate"] - before["win_rate"]) if now["win_rate"] is not None and before["win_rate"] is not None else None,
        },
        "pipeline_value": {"value": to_storage(now["active_value"]), "weighted": to_storage(now["weighted"]), "change_pct": fmt(pct_change(now["active_value"], before["active_value"])),
                           "unvalued": c["unvalued_active"]},
    }
    stages = []
    for s in req.stages:
        deals = sorted(now["by_stage"][s.code], key=lambda d: d.value or ZERO, reverse=True)
        total = sum((d.value or ZERO for d in deals), ZERO)
        stages.append({
            "code": s.code, "count": len(deals), "value": to_storage(total),
            "share_pct": fmt(quantize(Decimal(len(deals)) / Decimal(c["total"]) * HUNDRED, 1)) if c["total"] else None,
            "deal_ids": [d.id for d in deals],
        })
    types: dict[str, dict] = {}
    for s in req.stages:
        for d in now["by_stage"][s.code]:
            t = types.setdefault(d.type, {"type": d.type, "count": 0, "value": ZERO})
            t["count"] += 1
            t["value"] += d.value or ZERO
    by_type = sorted(types.values(), key=lambda t: t["count"], reverse=True)
    trend = []
    for m in req.months:
        snap = _snapshot(req, m.end)
        trend.append({"label": m.label, "end": m.end, "pipeline_value": to_storage(snap["active_value"]), "won_value": to_storage(snap["won_value"]), "active": snap["counts"]["active"]})
    return {
        "kpis": kpis, "stages": stages, "trend": trend,
        "by_type": [{"type": t["type"], "count": t["count"], "value": to_storage(t["value"]),
                     "share_pct": fmt(quantize(Decimal(t["count"]) / Decimal(c["total"]) * HUNDRED, 1)) if c["total"] else None} for t in by_type],
    }
