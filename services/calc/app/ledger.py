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
    # The side the account's kind normally carries (account_subtypes.normal_side) and its tags (plan_account_tags),
    # used only by the checks below.
    normal_side: str | None = None
    tags: list[str] = []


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
        "checks": _checks(req, rows, totals),
    }


def _check(code: str, label: str, status: str, expected, actual, explanation: str, action: str, account: dict | None = None) -> dict:
    """One validation result: what was expected, what the ledger holds, the difference, and what to do about it."""
    exp = None if expected is None else to_storage(expected)
    act = None if actual is None else to_storage(actual)
    diff = None if expected is None or actual is None else to_storage(actual - expected)
    return {"code": code, "label": label, "status": status, "expected": exp, "actual": act, "difference": diff,
            "source": "Posted journals", "explanation": explanation, "action": action, "account": account}


def _checks(req: TrialBalanceRequest, rows: list[dict], totals: dict) -> list[dict]:
    """Trial balance validation. PASS and FAIL are facts of the ledger; REVIEW asks a person to look (a contra account
    such as accumulated depreciation correctly carries a balance against its kind); NOT_CONFIGURED says a check could
    not run because the company has not set up what it needs."""
    out = []
    for key, label in (("closing", "Closing balances"), ("opening", "Opening balances"), ("period", "Period movements")):
        dr, cr = totals[f"{key}_debit"], totals[f"{key}_credit"]
        ok = dr == cr
        out.append(_check(
            f"TB_{key.upper()}_BALANCED", f"{label}: debits equal credits", "PASS" if ok else "FAIL", dr, cr,
            f"Total {key} debits {to_storage(dr)} and credits {to_storage(cr)}." + ("" if ok else " Every posted journal balances, so a difference means records outside the double-entry rules."),
            "None." if ok else "Find the journal or import that does not balance (Data Validation lists possible causes) and correct it with an adjusting journal.",
        ))
    by_id = {r.account_id: r for r in req.rows}
    suspense = [r for r in rows if r.get("account_id") and "SUSPENSE" in by_id[r["account_id"]].tags]
    tagged = any("SUSPENSE" in r.tags for r in req.rows)
    if not tagged:
        out.append(_check("SUSPENSE_CLEARED", "Suspense accounts cleared", "NOT_CONFIGURED", None, None,
                          "No account is tagged as suspense, so suspense balances cannot be checked.",
                          "Tag the company's suspense accounts (Chart of Accounts, tag Suspense)."))
    for r in suspense:
        net = Decimal(r["closing_debit"]) - Decimal(r["closing_credit"])
        out.append(_check("SUSPENSE_CLEARED", f"Suspense cleared: {r['code']} {r['name']}", "PASS" if net == ZERO else "FAIL", ZERO, net,
                          "A suspense account holds items not yet classified; it should be empty at the period end.",
                          "None." if net == ZERO else "Reclassify each item in this account to its proper account with a journal.",
                          {"account_id": r["account_id"], "code": r["code"], "name": r["name"]}))
    for r in rows:
        src = by_id.get(r.get("account_id"))
        if not src or not src.normal_side:
            continue
        net = Decimal(r["closing_debit"]) - Decimal(r["closing_credit"])
        against = (src.normal_side == "DEBIT" and net < ZERO) or (src.normal_side == "CREDIT" and net > ZERO)
        # A contra account (accumulated depreciation, a loss allowance) is meant to sit opposite its kind; it is flagged
        # only when it does not.
        if "CONTRA" in src.tags:
            against = net != ZERO and not against
        if against:
            side = "credit" if net < ZERO else "debit"
            contra = "CONTRA" in src.tags
            out.append(_check("BALANCE_SIDE", f"Balance against its kind: {r['code']} {r['name']}", "REVIEW", ZERO, net,
                              f"This contra account carries a {side} balance of {to_storage(abs(net))}, the side of the accounts it offsets; a posting is probably reversed." if contra
                              else f"A {src.normal_side.lower()}-side account carries a {side} balance of {to_storage(abs(net))}. Correct for a contra account (such as accumulated depreciation or an allowance); otherwise a posting is probably reversed.",
                              "Find the reversed posting in the General Ledger." if contra else "Confirm it is a contra account, or find the reversed posting in the General Ledger.",
                              {"account_id": r["account_id"], "code": r["code"], "name": r["name"]}))
    return out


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
