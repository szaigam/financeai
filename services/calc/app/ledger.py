"""Journal validation and trial balance."""
from decimal import Decimal

from pydantic import BaseModel

from .money import ZERO, Amount, quantize, to_storage


class JournalLine(BaseModel):
    account_id: str
    txn_debit: Amount
    txn_credit: Amount
    exchange_rate: Amount


class JournalRequest(BaseModel):
    functional_minor_units: int
    lines: list[JournalLine]


def validate_journal(req: JournalRequest) -> dict:
    errors: list[dict] = []
    out = []
    total_debit = total_credit = ZERO
    if len(req.lines) < 2:
        errors.append({"line": None, "code": "TOO_FEW_LINES", "message": "A journal needs at least two lines."})

    for no, line in enumerate(req.lines, start=1):
        dr, cr, rate = line.txn_debit, line.txn_credit, line.exchange_rate
        if dr < ZERO or cr < ZERO:
            errors.append({"line": no, "code": "NEGATIVE_AMOUNT", "message": "Amounts cannot be negative."})
        if dr > ZERO and cr > ZERO:
            errors.append({"line": no, "code": "BOTH_SIDES", "message": "A line is either a debit or a credit."})
        if dr == ZERO and cr == ZERO:
            errors.append({"line": no, "code": "ZERO_LINE", "message": "Enter a debit or a credit."})
        if rate <= ZERO:
            errors.append({"line": no, "code": "INVALID_RATE", "message": "Exchange rate must be positive."})
        base_dr = quantize(dr * rate, req.functional_minor_units)
        base_cr = quantize(cr * rate, req.functional_minor_units)
        total_debit += base_dr
        total_credit += base_cr
        out.append({"line_no": no, "base_debit": to_storage(base_dr), "base_credit": to_storage(base_cr)})

    difference = total_debit - total_credit
    if req.lines and difference != ZERO:
        errors.append({"line": None, "code": "UNBALANCED", "message": "Debits and credits must be equal."})
    return {
        "lines": out,
        "total_debit": to_storage(total_debit),
        "total_credit": to_storage(total_credit),
        "difference": to_storage(difference),
        "balanced": difference == ZERO,
        "valid": not errors,
        "errors": errors,
    }


class TrialBalanceRow(BaseModel):
    account_id: str
    code: str
    name: str
    type: str
    statement: str
    prior_year_debit: Amount
    prior_year_credit: Amount
    year_to_open_debit: Amount
    year_to_open_credit: Amount
    period_debit: Amount
    period_credit: Amount


class TrialBalanceRequest(BaseModel):
    rows: list[TrialBalanceRow]
    prior_result_label: str = "Prior years' result"


COLUMNS = ["opening_debit", "opening_credit", "period_debit", "period_credit", "closing_debit", "closing_credit"]


def _split(net: Decimal) -> tuple[Decimal, Decimal]:
    return (net, ZERO) if net >= ZERO else (ZERO, -net)


def trial_balance(req: TrialBalanceRequest) -> dict:
    """P&L accounts open at the fiscal year start; earlier results sit on one synthetic row."""
    rows = []
    totals = dict.fromkeys(COLUMNS, ZERO)
    prior_result = ZERO

    def add(row: dict, opening: Decimal, period_dr: Decimal, period_cr: Decimal) -> None:
        open_dr, open_cr = _split(opening)
        close_dr, close_cr = _split(opening + period_dr - period_cr)
        values = (open_dr, open_cr, period_dr, period_cr, close_dr, close_cr)
        for key, value in zip(COLUMNS, values):
            totals[key] += value
            row[key] = to_storage(value)
        rows.append(row)

    for r in req.rows:
        prior = r.prior_year_debit - r.prior_year_credit
        ytd = r.year_to_open_debit - r.year_to_open_credit
        if r.statement == "PL":
            prior_result += prior
            opening = ytd
        else:
            opening = prior + ytd
        add(
            {"account_id": r.account_id, "code": r.code, "name": r.name, "type": r.type},
            opening, r.period_debit, r.period_credit,
        )

    if prior_result != ZERO:
        add(
            {"account_id": None, "code": "", "type": "EQUITY", "name": req.prior_result_label},
            prior_result, ZERO, ZERO,
        )
    difference = totals["closing_debit"] - totals["closing_credit"]
    return {
        "rows": rows,
        "totals": {k: to_storage(v) for k, v in totals.items()},
        "difference": to_storage(difference),
        "balanced": difference == ZERO,
    }


class LedgerEntry(BaseModel):
    id: str
    debit: Amount
    credit: Amount


class RunningBalanceRequest(BaseModel):
    opening_debit: Amount
    opening_credit: Amount
    page_offset_debit: Amount
    page_offset_credit: Amount
    entries: list[LedgerEntry]


def running_balance(req: RunningBalanceRequest) -> dict:
    """Balances are debit-positive; the offset carries earlier pages of the same range."""
    opening = req.opening_debit - req.opening_credit
    balance = opening + req.page_offset_debit - req.page_offset_credit
    entries = []
    for entry in req.entries:
        balance += entry.debit - entry.credit
        entries.append({"id": entry.id, "balance": to_storage(balance)})
    return {"opening_balance": to_storage(opening), "entries": entries}
