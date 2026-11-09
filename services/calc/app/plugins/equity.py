"""Statement of changes in equity for one entity: a column per equity account plus accumulated results, as the balance sheet shows them."""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, to_storage
from ..statements import AccountAmount, accumulated_results, position_measures

router = APIRouter()


class Movement(BaseModel):
    """What one journal did to one equity account in the period."""
    journal_id: str
    label: str
    account_id: str
    debit: Amount
    credit: Amount


class EquityRequest(BaseModel):
    opening: list[AccountAmount]
    period: list[AccountAmount]
    closing: list[AccountAmount]
    movements: list[Movement]


def _equity(rows: list[AccountAmount]) -> dict[str, AccountAmount]:
    return {r.account_id: r for r in rows if r.statement == "BS" and r.section == "EQUITY"}


@router.post("/v1/statements/equity")
def equity_changes(req: EquityRequest) -> dict:
    opening, period, closing = _equity(req.opening), _equity(req.period), _equity(req.closing)
    accounts = sorted({**opening, **period, **closing}.values(), key=lambda r: r.code)
    ids = [a.account_id for a in accounts]

    def row(values: dict[str, Decimal], results: Decimal) -> dict:
        cells = {i: values.get(i, ZERO) for i in ids}
        return {"cells": {i: to_storage(v) for i, v in cells.items()}, "results": to_storage(results), "total": to_storage(sum(cells.values(), ZERO) + results)}

    open_values = {i: r.credit - r.debit for i, r in opening.items()}
    open_results = accumulated_results(req.opening)
    profit = accumulated_results(req.period)

    grouped: dict[str, dict] = {}
    for m in req.movements:
        g = grouped.setdefault(m.journal_id, {"journal_id": m.journal_id, "label": m.label, "values": {}})
        g["values"][m.account_id] = g["values"].get(m.account_id, ZERO) + m.credit - m.debit
    movements = [{"journal_id": g["journal_id"], "label": g["label"], **row(g["values"], ZERO)} for g in grouped.values()]

    close_values = {i: open_values.get(i, ZERO) + sum((g["values"].get(i, ZERO) for g in grouped.values()), ZERO) for i in ids}
    close_results = open_results + profit
    computed = sum(close_values.values(), ZERO) + close_results
    reported = position_measures(req.closing)["total_equity"]
    return {
        "columns": [{"account_id": a.account_id, "code": a.code, "name": a.name} for a in accounts],
        "opening": row(open_values, open_results),
        "profit": row({}, profit),
        "movements": movements,
        "closing": row(close_values, close_results),
        "balance_sheet_equity": to_storage(reported),
        "difference": to_storage(computed - reported),
        "balanced": computed == reported,
    }
