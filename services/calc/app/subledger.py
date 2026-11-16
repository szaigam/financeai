"""Receivables, payables and bank reconciliation arithmetic."""
from datetime import date
from decimal import Decimal

from pydantic import BaseModel

from .money import ZERO, Amount, quantize, to_storage


class DocumentLine(BaseModel):
    quantity: Amount
    unit_price: Amount
    tax_percent: Amount = Decimal("0")


class DocumentRequest(BaseModel):
    lines: list[DocumentLine]
    exchange_rate: Amount
    currency_minor_units: int
    functional_minor_units: int
    tax_inclusive: bool = False
    credit_limit: Amount | None = None
    exposure: Amount = Decimal("0")


def _split_tax(extended: Decimal, percent: Decimal, inclusive: bool, places: int) -> tuple[Decimal, Decimal]:
    """Returns net and tax. Inclusive prices keep the gross exact, and the tax takes the rounding."""
    if inclusive:
        net = quantize(extended / (1 + percent / 100), places)
        return net, extended - net
    return extended, quantize(extended * percent / 100, places)


def document(req: DocumentRequest) -> dict:
    errors: list[dict] = []
    if not req.lines:
        errors.append({"line": None, "code": "NO_LINES", "message": "Add at least one line."})
    if req.exchange_rate <= ZERO:
        errors.append({"line": None, "code": "INVALID_RATE", "message": "Exchange rate must be positive."})
    lines = []
    net_total = tax_total = base_total = ZERO
    for no, line in enumerate(req.lines, start=1):
        extended = quantize(line.quantity * line.unit_price, req.currency_minor_units)
        net, tax = _split_tax(extended, line.tax_percent, req.tax_inclusive, req.currency_minor_units)
        base = quantize(net * req.exchange_rate, req.functional_minor_units)
        base_tax = quantize(tax * req.exchange_rate, req.functional_minor_units)
        if extended <= ZERO:
            errors.append({"line": no, "code": "NOT_POSITIVE", "message": "Line amount must be above zero."})
        net_total += net
        tax_total += tax
        base_total += base + base_tax
        lines.append({
            "line_no": no, "amount": to_storage(net), "tax_amount": to_storage(tax),
            "base_amount": to_storage(base), "base_tax_amount": to_storage(base_tax),
        })
    total = net_total + tax_total
    # Exposure and the limit are functional amounts, so the base total is what compares.
    over_limit = req.credit_limit is not None and req.exposure + base_total > req.credit_limit
    return {
        "lines": lines,
        "net_total": to_storage(net_total),
        "tax_total": to_storage(tax_total),
        "total": to_storage(total),
        "base_total": to_storage(base_total),
        "over_credit_limit": over_limit,
        "valid": not errors,
        "errors": errors,
    }


class AllocationInput(BaseModel):
    document_id: str
    amount: Amount
    direction: int
    document_rate: Amount
    outstanding: Amount
    base_outstanding: Amount


class SettlementRequest(BaseModel):
    control_side: str
    amount: Amount
    exchange_rate: Amount
    functional_minor_units: int
    allocations: list[AllocationInput]


def _entry(role: str, signed: Decimal, txn: Decimal | None = None, document_id: str | None = None) -> dict:
    """Positive means a debit. Amounts stay positive on whichever side they land."""
    amount = abs(signed)
    return {
        "role": role,
        "document_id": document_id,
        "base_debit": to_storage(amount if signed > ZERO else ZERO),
        "base_credit": to_storage(amount if signed < ZERO else ZERO),
        "txn_amount": None if txn is None else to_storage(abs(txn)),
    }


def settlement(req: SettlementRequest) -> dict:
    """Clears documents at their own rate, so any rate movement lands on the exchange gain or loss account."""
    errors: list[dict] = []
    if req.amount < ZERO:
        errors.append({"code": "NEGATIVE", "message": "Amount cannot be negative."})
    if req.exchange_rate <= ZERO:
        errors.append({"code": "INVALID_RATE", "message": "Exchange rate must be positive."})

    # Money in or out moves the control account the opposite way to the bank.
    bank_sign = Decimal(1) if req.control_side == "DEBIT" else Decimal(-1)
    allocated = allocated_base = ZERO
    allocations = []
    entries = []
    for item in req.allocations:
        if item.amount <= ZERO:
            errors.append({"code": "NOT_POSITIVE", "message": "Allocations must be above zero."})
            continue
        if item.amount > item.outstanding:
            errors.append({"code": "OVER_ALLOCATED", "message": "An allocation exceeds what is outstanding."})
        settled_in_full = item.amount == item.outstanding
        base = item.base_outstanding if settled_in_full else quantize(item.amount * item.document_rate, req.functional_minor_units)
        allocated += item.direction * item.amount
        allocated_base += item.direction * base
        allocations.append({"document_id": item.document_id, "amount": to_storage(item.amount), "base_amount": to_storage(base)})
        entries.append(_entry("CONTROL", -bank_sign * item.direction * base, document_id=item.document_id))

    unapplied = req.amount - allocated
    if unapplied < ZERO:
        errors.append({"code": "OVER_APPLIED", "message": "Allocations exceed the amount."})
    if req.amount == ZERO and not req.allocations:
        errors.append({"code": "EMPTY", "message": "Enter an amount or allocate a credit."})

    places = req.functional_minor_units
    bank_base = quantize(req.amount * req.exchange_rate, places)
    unapplied_base = quantize(unapplied * req.exchange_rate, places)
    fx = bank_base - allocated_base - unapplied_base
    if bank_base != ZERO:
        entries.insert(0, _entry("BANK", bank_sign * bank_base, txn=req.amount))
    if unapplied_base != ZERO:
        entries.append(_entry("UNAPPLIED", -bank_sign * unapplied_base))
    if fx != ZERO:
        entries.append(_entry("FX", -bank_sign * fx))
    return {
        "allocations": allocations,
        "entries": entries,
        "unapplied": to_storage(unapplied),
        "unapplied_base": to_storage(unapplied_base),
        "control_base": to_storage(allocated_base + unapplied_base),
        "bank_base": to_storage(bank_base),
        "fx_difference": to_storage(fx),
        "valid": not errors,
        "errors": errors,
    }


class AgingBucket(BaseModel):
    sort_order: int
    label: str
    from_days: int
    to_days: int | None = None


class AgingItem(BaseModel):
    party_id: str
    party_code: str
    party_name: str
    document_id: str
    number: str | None = None
    type_label: str
    document_date: date
    due_date: date
    direction: int
    currency: str
    total: Amount
    allocated: Amount
    base_total: Amount
    base_allocated: Amount


class AgingRequest(BaseModel):
    as_of: date
    buckets: list[AgingBucket]
    items: list[AgingItem]


def aging(req: AgingRequest) -> dict:
    labels = [b.label for b in req.buckets]
    parties: dict[str, dict] = {}
    open_items = []
    grand = dict.fromkeys(labels, ZERO)
    total = ZERO

    for item in req.items:
        outstanding = item.base_total - item.base_allocated
        if outstanding == ZERO:
            continue
        signed = item.direction * outstanding
        days = (req.as_of - item.due_date).days
        label = next(b.label for b in req.buckets if b.from_days <= days and (b.to_days is None or days <= b.to_days))
        party = parties.setdefault(item.party_id, {
            "party_id": item.party_id, "code": item.party_code, "name": item.party_name,
            "buckets": dict.fromkeys(labels, ZERO), "total": ZERO,
        })
        party["buckets"][label] += signed
        party["total"] += signed
        grand[label] += signed
        total += signed
        open_items.append({
            "document_id": item.document_id, "party_id": item.party_id, "party_name": item.party_name,
            "number": item.number, "type_label": item.type_label,
            "document_date": item.document_date.isoformat(), "due_date": item.due_date.isoformat(),
            "days_overdue": max(days, 0), "bucket": label, "currency": item.currency,
            "outstanding": to_storage(item.total - item.allocated),
            "base_outstanding": to_storage(outstanding),
            "direction": item.direction,
        })

    def present(values: dict[str, Decimal]) -> dict[str, str]:
        return {k: to_storage(v) for k, v in values.items()}

    rows = [
        {**p, "buckets": present(p["buckets"]), "total": to_storage(p["total"])}
        for p in sorted(parties.values(), key=lambda p: p["code"])
    ]
    return {
        "buckets": labels, "rows": rows, "items": sorted(open_items, key=lambda i: i["due_date"]),
        "totals": present(grand), "total": to_storage(total),
        # Past due: the buckets that start after the due date (from_days > 0), as configured in aging_buckets.
        "overdue": to_storage(sum((grand[b.label] for b in req.buckets if b.from_days > 0), ZERO)),
    }


class ReconcileRequest(BaseModel):
    subledger_total: Amount
    control_debit: Amount
    control_credit: Amount
    control_side: str


def reconcile(req: ReconcileRequest) -> dict:
    net = req.control_debit - req.control_credit
    control = net if req.control_side == "DEBIT" else -net
    difference = req.subledger_total - control
    return {
        "subledger_total": to_storage(req.subledger_total),
        "control_balance": to_storage(control),
        "difference": to_storage(difference),
        "reconciled": difference == ZERO,
    }


class StatementLine(BaseModel):
    id: str
    line_date: date
    description: str
    amount: Amount


class BookLine(BaseModel):
    id: str
    journal_date: date
    number: str
    narration: str
    txn_debit: Amount
    txn_credit: Amount


class MatchRequest(BaseModel):
    statement_lines: list[StatementLine]
    book_lines: list[BookLine]
    tolerance_days: int


def bank_match(req: MatchRequest) -> dict:
    """Exact amount within the date window, closest date first; each line matches at most once."""
    available = {b.id: b for b in req.book_lines}
    pairs = []
    for line in sorted(req.statement_lines, key=lambda l: l.line_date):
        candidates = [
            b for b in available.values()
            if b.txn_debit - b.txn_credit == line.amount
            and abs((b.journal_date - line.line_date).days) <= req.tolerance_days
        ]
        if not candidates:
            continue
        best = min(candidates, key=lambda b: (abs((b.journal_date - line.line_date).days), b.number))
        del available[best.id]
        pairs.append({"statement_line_id": line.id, "journal_line_id": best.id})
    return {"pairs": pairs}


class BankSummaryRequest(BaseModel):
    opening_balance: Amount
    statement_total: Amount
    book_debit: Amount
    book_credit: Amount
    unmatched_statement: list[Amount]
    unmatched_book: list[BookLine]


def bank_summary(req: BankSummaryRequest) -> dict:
    statement_balance = req.opening_balance + req.statement_total
    book_balance = req.book_debit - req.book_credit
    in_statement_only = sum(req.unmatched_statement, ZERO)
    in_book_only = sum((b.txn_debit - b.txn_credit for b in req.unmatched_book), ZERO)
    adjusted_book = book_balance + in_statement_only - in_book_only
    difference = statement_balance - adjusted_book
    return {
        "statement_balance": to_storage(statement_balance),
        "book_balance": to_storage(book_balance),
        "in_statement_only": to_storage(in_statement_only),
        "in_book_only": to_storage(in_book_only),
        "adjusted_book_balance": to_storage(adjusted_book),
        "difference": to_storage(difference),
        "reconciled": difference == ZERO,
        "unmatched_book": [
            {"id": b.id, "amount": to_storage(b.txn_debit - b.txn_credit)} for b in req.unmatched_book
        ],
    }
