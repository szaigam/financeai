"""Turns uploaded statements into journal lines, one journal per period end.

Each balance sheet account is brought to its stated closing balance and each income statement account to its stated
movement for the period, both as differences from what the ledger already holds, so uploading the same figures twice
posts nothing. Retained earnings takes the balancing amount, because the ledger carries profit in its own accounts.
"""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, quantize, to_storage

ONE = Decimal(1)

router = APIRouter()


class PlanAccount(BaseModel):
    account_id: str
    statement: str  # BS or PL
    normal_side: str  # DEBIT or CREDIT
    is_cash: bool = False


class PlanValue(BaseModel):
    account_id: str
    period_end: str
    amount: Amount
    # A trial balance states debit less credit; a statement states each line on its natural side.
    debit_positive: bool = False
    # A trial balance's income or expense account posts its movement for the period (amount), while its closing balance
    # (debit less credit) is what counts in the check that the trial balance's debits equal its credits (V1).
    balance: Amount | None = None


class LedgerFigure(BaseModel):
    account_id: str
    period_end: str
    debit_balance: Amount  # BS: closing balance at the period end. PL: movement within the period. Debit positive.


class CashCheck(BaseModel):
    period_end: str
    stated: Amount


class Duplicate(BaseModel):
    """One period stated in more than one column of the same statement, found by the caller from the upload's columns."""
    statement: str
    period_end: str
    columns: list[str]


class Stated(BaseModel):
    """A line of the statement whose meaning is known from its wording (statement_line_meanings), as written in the file."""
    kind: str  # INCOME, BALANCE or CASH_FLOW
    meaning: str
    period_end: str
    amount: Amount
    # AS_STATED: the figure carries its own sign. REDUCTION: the wording says decrease ("net loss", "cash used in"), so a
    # positive figure is read as negative and a negative one is kept. MAGNITUDE: only the size counts (dividends).
    sign_rule: str = "AS_STATED"


class ImportPlanRequest(BaseModel):
    period_ends: list[str]
    accounts: list[PlanAccount]
    values: list[PlanValue]
    ledger: list[LedgerFigure]
    retained_account_id: str
    expenses_negative: bool
    minor_units: int
    cash_checks: list[CashCheck] = []
    # The statements' own lines read by meaning: totals, profit lines, opening cash, retained earnings, dividends.
    stated: list[Stated] = []
    # The period end one period before each period end, from the upload's frequency. Without it, the previous period in the plan.
    previous_ends: dict[str, str] = {}
    duplicates: list[Duplicate] = []


HALF = Decimal("0.5")
SCALE_JUMP = Decimal(1000)

# What each meaning is called in a note saying it is missing.
WORDS = {
    "OPERATING_CASH": "net cash from operating activities", "INVESTING_CASH": "net cash from investing activities",
    "FINANCING_CASH": "net cash from financing activities", "PROFIT_BEFORE_TAX": "profit before tax", "NET_PROFIT": "profit for the period",
}


def _signed(s: Stated) -> Decimal:
    if s.sign_rule == "REDUCTION":
        return -s.amount if s.amount > ZERO else s.amount
    if s.sign_rule == "MAGNITUDE":
        return abs(s.amount)
    return s.amount


def _agree(expected: Decimal, actual: Decimal, parts: list[Decimal], minor_units: int) -> bool:
    return abs(actual - expected) <= _tolerance(parts, minor_units)


def _tolerance(amounts: list[Decimal], minor_units: int) -> Decimal:
    """Statements are rounded line by line, so a total may differ from the sum of its lines by up to half a rounding unit per
    line. The unit is read from the figures: whole numbers mean rounding to units, otherwise to the currency's minor unit."""
    unit = ONE if amounts and all(a == a.to_integral_value() for a in amounts) else Decimal(1).scaleb(-minor_units)
    return max(unit, unit * HALF * len(amounts))


def _check(code: str, passed: bool | None, expected: Decimal | None = None, actual: Decimal | None = None, note: str | None = None) -> dict:
    return {
        "code": code, "status": "NOT_RUN" if passed is None else "PASS" if passed else "FAIL",
        "expected": None if expected is None else to_storage(expected), "actual": None if actual is None else to_storage(actual),
        "difference": None if expected is None or actual is None else to_storage(actual - expected), "note": note,
    }


def _debit_positive(account: PlanAccount, amount: Decimal, expenses_negative: bool) -> Decimal:
    """Statements show each line on its natural side. A debit-natured income statement line written as negative is flipped first."""
    if account.statement == "PL" and account.normal_side == "DEBIT" and expenses_negative:
        amount = -amount
    return amount if account.normal_side == "DEBIT" else -amount


@router.post("/v1/statements/import-plan")
def import_plan(req: ImportPlanRequest) -> dict:
    accounts = {a.account_id: a for a in req.accounts}
    stated: dict[tuple[str, str], Decimal] = {}
    stated_debit: dict[tuple[str, str], Decimal] = {}
    tb_balance: dict[tuple[str, str], Decimal] = {}
    for v in req.values:
        key = (v.account_id, v.period_end)
        bucket = stated_debit if v.debit_positive else stated
        bucket[key] = bucket.get(key, ZERO) + v.amount
        if v.debit_positive:
            tb_balance[key] = tb_balance.get(key, ZERO) + (v.amount if v.balance is None else v.balance)
    ledger = {(f.account_id, f.period_end): f.debit_balance for f in req.ledger}
    checks = {c.period_end: c.stated for c in req.cash_checks}
    figures: dict[tuple[str, str, str], Decimal] = {}
    for s in req.stated:  # the first line of a meaning in a statement wins for its period
        figures.setdefault((s.kind, s.meaning, s.period_end), _signed(s))
    cash_flow_periods = {s.period_end for s in req.stated if s.kind == "CASH_FLOW"} | set(checks)
    planned_bs: dict[str, Decimal] = {}  # what this plan has already moved each balance sheet account by
    periods = []
    cash_at: dict[str, list[Decimal]] = {}  # balance sheet cash lines at each period end
    previous_targets: dict[str, Decimal] = {}
    ordered = sorted(req.period_ends)
    for at, end in enumerate(ordered):
        prior = req.previous_ends.get(end) or (ordered[at - 1] if at else None)
        figure = lambda kind, meaning, when=end: figures.get((kind, meaning, when))  # noqa: E731
        lines: dict[str, Decimal] = {}
        revenue_like = ZERO
        cash = None
        cash_lines: list[Decimal] = []
        pl_targets: list[Decimal] = []
        tb_targets: list[Decimal] = []
        jumps: list[str] = []
        for account_id, account in accounts.items():
            key = (account_id, end)
            if key not in stated and key not in stated_debit:
                continue
            natural = _debit_positive(account, stated[key], req.expenses_negative) if key in stated else ZERO
            target = quantize(natural + stated_debit.get(key, ZERO), req.minor_units)
            before = previous_targets.get(account_id)
            if before is not None and before != ZERO and target != ZERO and max(abs(target / before), abs(before / target)) >= SCALE_JUMP:
                jumps.append(account_id)
            previous_targets[account_id] = target
            current = ledger.get((account_id, end), ZERO)
            if key in stated_debit:
                tb_targets.append(quantize(tb_balance[key], req.minor_units))
            elif account.statement == "PL":
                pl_targets.append(target)
            if account.statement == "BS":
                current += planned_bs.get(account_id, ZERO)
            delta = target - current
            if account.statement == "BS":
                planned_bs[account_id] = planned_bs.get(account_id, ZERO) + delta
                if account.is_cash:
                    cash = (cash or ZERO) + target
                    cash_lines.append(target)
            else:
                revenue_like -= target  # profit is credits less debits
            if delta != ZERO:
                lines[account_id] = lines.get(account_id, ZERO) + delta
        # What the balance sheet will hold once posted: every asset account's ledger balance plus what this plan moves it by,
        # including accounts with no figure this period, whose earlier balance stays. A line that a later statement no
        # longer shows (merged into another) keeps its old balance unless the file states 0 for it.
        posted_assets = ZERO
        carried: list[str] = []
        for account_id, account in accounts.items():
            if account.statement != "BS" or account.normal_side != "DEBIT":
                continue
            closing = ledger.get((account_id, end), ZERO) + planned_bs.get(account_id, ZERO)
            posted_assets += closing
            if (account_id, end) not in stated and (account_id, end) not in stated_debit and closing != ZERO:
                carried.append(account_id)
        balance = sum(lines.values(), ZERO)
        if balance != ZERO:
            lines[req.retained_account_id] = lines.get(req.retained_account_id, ZERO) - balance
        if cash is not None:
            cash_at[end] = cash_lines
        prior_cash = cash_at.get(prior) if prior else None
        derived = None if cash is None or prior_cash is None else cash - sum(prior_cash, ZERO)
        stated_change = checks.get(end)
        # The statement's own totals must agree, and its own profit line must equal the lines mapped beneath it.
        assets, claims = figure("BALANCE", "TOTAL_ASSETS"), figure("BALANCE", "TOTAL_CLAIMS")
        stated_profit = figure("INCOME", "NET_PROFIT")
        duplicated = [d for d in req.duplicates if d.period_end == end]
        tb_gap = sum(tb_targets, ZERO)
        validation = [
            _check("V1", None if not tb_targets else abs(tb_gap) <= _tolerance(tb_targets, req.minor_units), ZERO if tb_targets else None, tb_gap if tb_targets else None,
                   None if tb_targets else "No trial balance for this period."),
            _check("V2", None if assets is None or claims is None else abs(assets - claims) <= _tolerance([assets, claims], req.minor_units), assets, claims,
                   None if assets is not None and claims is not None else "Needs the balance sheet's total assets and total equity and liabilities lines."),
            _check("V3", None if stated_profit is None or not pl_targets else abs(revenue_like - stated_profit) <= _tolerance(pl_targets, req.minor_units),
                   stated_profit if pl_targets else None, revenue_like if stated_profit is not None and pl_targets else None,
                   "The statement has no net profit line to compare with." if stated_profit is None else None),
            _cash_flow_arithmetic(figure, stated_change, req.minor_units),
            _check("V5", None if derived is None or stated_change is None else derived == stated_change, stated_change, derived if stated_change is not None else None,
                   None if derived is not None and stated_change is not None else "Needs the cash flow statement's net change and two balance sheet dates."),
            _cash_to_balance_sheet(figure, prior, prior_cash, cash_lines if cash is not None else None, req.minor_units),
            _cash_flow_profit(figure, req.minor_units),
            _retained_roll_forward(figure, prior, end in cash_flow_periods, req.minor_units),
            _check("V9", not duplicated, note="; ".join(f"{d.statement} states this period in columns {', '.join(d.columns)}" for d in duplicated) or None),
            _check("V16", not jumps, note=f"{len(jumps)} line(s) change more than {SCALE_JUMP}-fold from the previous period; check the units." if jumps else None),
            _check("V18", None if assets is None else abs(posted_assets - assets) <= _tolerance([assets], req.minor_units), assets, posted_assets if assets is not None else None,
                   ("The balance sheet states no total assets line." if assets is None
                    else f"{len(carried)} line(s) have no figure for this date and keep an earlier balance: {', '.join(carried)}. State 0 for a line the statement no longer shows."
                    if carried and abs(posted_assets - assets) > _tolerance([assets], req.minor_units) else None)),
        ]
        periods.append({
            "checks": validation,
            "period_end": end,
            "lines": [{"account_id": k, "debit": to_storage(v) if v > ZERO else "0.0000", "credit": to_storage(-v) if v < ZERO else "0.0000"} for k, v in lines.items() if v != ZERO],
            "balancing_to_retained": to_storage(-balance), "profit": to_storage(revenue_like),
            "cash_change_derived": None if derived is None else to_storage(derived),
            "cash_change_stated": None if stated_change is None else to_storage(stated_change),
            "cash_agrees": None if derived is None or stated_change is None else derived == stated_change,
        })
    return {"periods": periods, "nothing_to_post": all(not p["lines"] for p in periods)}


def _cash_flow_arithmetic(figure, net: Decimal | None, minor_units: int) -> dict:
    """V4: the three section totals add to the net change in cash. Where the statement shows the effect of exchange rates
    on cash, the net change may be stated before or after it, so either placement agrees."""
    sections = {m: figure("CASH_FLOW", m) for m in ("OPERATING_CASH", "INVESTING_CASH", "FINANCING_CASH")}
    missing = [WORDS[m] for m, v in sections.items() if v is None] + (["net change in cash (a line marked as the net change in cash)"] if net is None else [])
    if missing:
        return _check("V4", None, note=f"The cash flow statement needs a line for {', '.join(missing)}.")
    parts = list(sections.values())
    total = sum(parts, ZERO)
    if _agree(net, total, parts + [net], minor_units):
        return _check("V4", True, net, total)
    fx = figure("CASH_FLOW", "FX_ON_CASH")
    if fx is not None and _agree(net, total + fx, parts + [fx, net], minor_units):
        return _check("V4", True, net, total + fx, f"Includes the effect of exchange rates on cash of {to_storage(fx)}.")
    return _check("V4", False, net, total, "Operating, investing and financing totals as stated, outflows negative."
                  + (f" Adding the effect of exchange rates ({to_storage(fx)}) does not agree either." if fx is not None else ""))


def _cash_to_balance_sheet(figure, prior: str | None, prior_cash: list[Decimal] | None, cash: list[Decimal] | None, minor_units: int) -> dict:
    """V6: the cash flow's opening cash is the previous balance sheet's cash, and its closing cash this balance sheet's."""
    pairs = []  # (what, stated in the cash flow, balance sheet cash lines)
    opening, closing = figure("CASH_FLOW", "OPENING_CASH"), figure("CASH_FLOW", "CLOSING_CASH")
    if opening is not None and prior_cash is not None:
        pairs.append(("opening", opening, prior_cash))
    if closing is not None and cash is not None:
        pairs.append(("closing", closing, cash))
    if not pairs:
        needs = []
        if opening is None and closing is None:
            needs.append("an opening or closing cash line in the cash flow statement")
        if opening is not None and prior_cash is None:
            needs.append(f"balance sheet cash at {prior}" if prior else "a previous balance sheet")
        if closing is not None and cash is None:
            needs.append("balance sheet cash for this period")
        return _check("V6", None, note=f"Needs {' and '.join(needs)}.")
    for what, stated, lines in pairs:
        held = sum(lines, ZERO)
        if not _agree(held, stated, lines + [stated], minor_units):
            return _check("V6", False, held, stated, f"The cash flow's {what} cash differs from the cash accounts on the balance sheet.")
    what, stated, lines = pairs[0]
    return _check("V6", True, sum(lines, ZERO), stated, f"Compared {' and '.join(p[0] for p in pairs)} cash.")


def _cash_flow_profit(figure, minor_units: int) -> dict:
    """V7: the profit the cash flow starts from is the income statement's figure of the same kind, before or after tax."""
    starts = [m for m in ("PROFIT_BEFORE_TAX", "NET_PROFIT") if figure("CASH_FLOW", m) is not None]
    if not starts:
        return _check("V7", None, note="The cash flow statement states no profit line (profit before tax or profit for the period).")
    for meaning in starts:
        income = figure("INCOME", meaning)
        if income is not None:
            used = figure("CASH_FLOW", meaning)
            return _check("V7", _agree(income, used, [income, used], minor_units), income, used, f"Compared {WORDS[meaning]}.")
    return _check("V7", None, note=f"The cash flow statement starts from {WORDS[starts[0]]}, but the income statement has no {WORDS[starts[0]]} line to compare with.")


def _retained_roll_forward(figure, prior: str | None, has_cash_flow: bool, minor_units: int) -> dict:
    """V8: opening retained earnings plus the profit for owners less dividends is closing retained earnings."""
    closing, opening = figure("BALANCE", "RETAINED_EARNINGS"), figure("BALANCE", "RETAINED_EARNINGS", prior) if prior else None
    to_owners = figure("INCOME", "PROFIT_TO_OWNERS")
    profit = to_owners if to_owners is not None else figure("INCOME", "NET_PROFIT")
    missing = [w for w, v in (("this balance sheet's retained earnings", closing), (f"retained earnings at {prior}" if prior else "a previous balance sheet", opening),
                              ("the income statement's profit for the period", profit)) if v is None]
    if missing:
        return _check("V8", None, note=f"Needs {', '.join(missing)}.")
    dividends = next((d for d in (figure("INCOME", "DIVIDENDS"), figure("CASH_FLOW", "DIVIDENDS")) if d is not None), None)
    expected = opening + profit - (dividends or ZERO)
    parts = [opening, profit, closing] + ([dividends] if dividends is not None else [])
    if _agree(expected, closing, parts, minor_units):
        note = None if dividends is not None else "No dividends line; none assumed." if has_cash_flow else "No dividends line and no cash flow statement; none assumed."
        return _check("V8", True, expected, closing, note)
    if dividends is None and not has_cash_flow and closing < expected:
        # Unseen dividends would lower retained earnings by exactly this much, so the figures cannot tell a fault from a dividend.
        return _check("V8", None, expected, closing, "Retained earnings are lower than opening plus profit, which dividends would explain; upload the cash flow statement or a dividends line to check.")
    return _check("V8", False, expected, closing, "Other movements through retained earnings (transfers to reserves, other comprehensive income, restatements) can explain a difference; compare with the statement of changes in equity."
                  + ("" if dividends is not None else " The cash flow statement shows no dividends paid, so none were assumed."))


class DebitCredit(BaseModel):
    debit: Amount
    credit: Amount


class NetRequest(BaseModel):
    pairs: list[DebitCredit]


@router.post("/v1/statements/net-debits")
def net_debits(req: NetRequest) -> dict:
    """Debit less credit for each trial balance line, so a credit balance comes out negative."""
    return {"nets": [to_storage(p.debit - p.credit) for p in req.pairs]}


# ---------------------------------------------------------------- Direct-method cash flow

class DirectLine(BaseModel):
    subtype: str
    cash_flow_tag: str  # CASH, OPERATING, INVESTING, FINANCING or NON_CASH
    debit: Amount
    credit: Amount


class DirectJournal(BaseModel):
    journal_id: str
    lines: list[DirectLine]


class DirectLineDef(BaseModel):
    code: str
    activity: str
    label: str
    sort_order: int


class DirectMapRow(BaseModel):
    activity: str
    subtype_code: str
    line_code: str


class DirectCashFlowRequest(BaseModel):
    journals: list[DirectJournal]
    lines: list[DirectLineDef]
    map: list[DirectMapRow]
    opening_cash: Amount | None = None


FALLBACK = {"OPERATING": "OTHER_OPERATING", "INVESTING": "OTHER_INVESTING", "FINANCING": "OTHER_FINANCING", "NON_CASH": "NON_CASH"}
ACTIVITIES = (("OPERATING", "Operating activities"), ("INVESTING", "Investing activities"), ("FINANCING", "Financing activities"), ("NON_CASH", "Non-cash items"))


@router.post("/v1/statements/cash-flow-direct")
def cash_flow_direct(req: DirectCashFlowRequest) -> dict:
    """Direct-method cash flow from the journals that moved cash.

    In a balanced journal the cash lines equal minus the other lines, so each non-cash line's cash effect is minus its own
    debit less credit: the parts add up exactly to the cash movement, with nothing allocated or rounded. The account's
    cash-flow tag gives the activity and its subtype the line (held as data). A journal moving only cash accounts is a
    transfer and adds nothing. The result is checked against the cash accounts' own movement.
    """
    mapping = {(m.activity, m.subtype_code): m.line_code for m in req.map}
    totals: dict[str, Decimal] = {}
    cash_movement = ZERO
    transfers = 0
    unbalanced: list[str] = []
    for j in req.journals:
        if sum((ln.debit - ln.credit for ln in j.lines), ZERO) != ZERO:
            unbalanced.append(j.journal_id)  # never expected for a posted journal; reported rather than absorbed
            continue
        cash_movement += sum((ln.debit - ln.credit for ln in j.lines if ln.cash_flow_tag == "CASH"), ZERO)
        others = [ln for ln in j.lines if ln.cash_flow_tag != "CASH"]
        if not others:
            transfers += 1
            continue
        for ln in others:
            activity = ln.cash_flow_tag if ln.cash_flow_tag in FALLBACK else "OPERATING"
            code = mapping.get((activity, ln.subtype), FALLBACK[activity])
            totals[code] = totals.get(code, ZERO) - (ln.debit - ln.credit)
    defs = sorted(req.lines, key=lambda d: d.sort_order)
    sections = []
    for activity, label in ACTIVITIES:
        present = [d for d in defs if d.activity == activity and d.code in totals]
        if present or activity != "NON_CASH":
            sections.append({
                "activity": activity, "label": label,
                "lines": [{"code": d.code, "label": d.label, "amount": to_storage(totals[d.code])} for d in present],
                "total": to_storage(sum((totals[d.code] for d in present), ZERO)),
            })
    net = sum(totals.values(), ZERO)
    return {
        "sections": sections,
        "net_change": to_storage(net),
        "cash_movement": to_storage(cash_movement),
        # The parts must equal the cash accounts' own movement; anything else is a defect to show, not to hide.
        "agrees": net == cash_movement,
        "opening_cash": None if req.opening_cash is None else to_storage(req.opening_cash),
        "closing_cash": None if req.opening_cash is None else to_storage(req.opening_cash + cash_movement),
        "transfers": transfers,
        "unbalanced_journals": unbalanced,
    }
