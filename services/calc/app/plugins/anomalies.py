"""Fraud and anomaly indicators: Benford's law on posted amounts, and scored review rules over posted journals.

Every result is an indicator for review, never a finding of wrongdoing. Each figure states the method that produced it.
Benford: expected share of leading digits d is log10(1 + 1/d) (Benford 1938; Nigrini, Forensic Analytics, 2nd ed., 2020).
"""
from bisect import bisect_left
from datetime import date, timedelta
from decimal import Decimal, localcontext

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, fmt, quantize, to_storage

router = APIRouter()
ONE = Decimal(1)
TWO = Decimal(2)
HUNDRED = Decimal(100)


# ---------------------------------------------------------------- Benford


class Band(BaseModel):
    code: str
    label: str
    max_mad: Amount | None = None  # None is the open-ended last band


class BenfordTest(BaseModel):
    code: str
    label: str
    digits: int  # 1 for the first digit, 2 for the first two
    chi_square_critical: Amount
    bands: list[Band]  # ascending by max_mad, the open band last


class BenfordRequest(BaseModel):
    amounts: list[Amount]
    min_amount: Amount
    min_records: int
    z_critical: Amount
    tests: list[BenfordTest]


def leading(value: Decimal, digits: int) -> int:
    """The first one or two significant digits of a positive amount: 1,234.5 gives 1 or 12."""
    return int(value.scaleb(digits - 1 - value.adjusted()))


def expected_share(digit: Decimal) -> Decimal:
    return (ONE + ONE / digit).log10()


def _benford_test(test: BenfordTest, amounts: list[Decimal], req: BenfordRequest) -> dict:
    low, high = (1, 9) if test.digits == 1 else (10, 99)
    # Two leading digits need at least two digits before the point (Nigrini tests amounts of 10 and over).
    floor = max(req.min_amount, Decimal(10) ** (test.digits - 1))
    tested = [a for a in amounts if a >= floor]
    n = len(tested)
    counts = {d: 0 for d in range(low, high + 1)}
    for a in tested:
        counts[leading(a, test.digits)] += 1
    rows, chi, deviation = [], ZERO, ZERO
    big_n = Decimal(n)
    for d in range(low, high + 1):
        p0 = expected_share(Decimal(d))
        expected = p0 * big_n
        row = {"digit": d, "observed": counts[d], "expected": fmt(quantize(expected, 2)), "expected_pct": fmt(quantize(p0 * HUNDRED, 2)),
               "observed_pct": None, "difference_pct": None, "z": None, "significant": False}
        if n:
            p = Decimal(counts[d]) / big_n
            diff = p - p0
            deviation += abs(diff)
            chi += (Decimal(counts[d]) - expected) ** 2 / expected
            # Nigrini's z: the continuity correction 1/(2N) applies only when it is smaller than |p - p0|.
            correction = ONE / (TWO * big_n)
            numerator = abs(diff) - correction if correction < abs(diff) else abs(diff)
            z = numerator / (p0 * (ONE - p0) / big_n).sqrt()
            row.update(observed_pct=fmt(quantize(p * HUNDRED, 2)), difference_pct=fmt(quantize(diff * HUNDRED, 2)),
                       z=fmt(quantize(z, 4)), significant=z > req.z_critical)
        rows.append(row)
    mad = deviation / Decimal(high - low + 1) if n else None
    sufficient = n >= req.min_records
    conformity = None
    if mad is not None and sufficient:
        band = next((b for b in test.bands if b.max_mad is None or mad <= b.max_mad), None)
        conformity = None if band is None else {"code": band.code, "label": band.label}
    if not n:
        conclusion = "No amounts at or above the minimum were posted in this range."
    elif not sufficient:
        conclusion = f"Too few records for a conclusion: {n} amounts tested, at least {req.min_records} are needed."
    else:
        conclusion = f"Mean absolute deviation {quantize(mad, 6)}: {conformity['label'] if conformity else 'no band applies'}."
    return {
        "code": test.code, "label": test.label, "digits": test.digits, "records": n, "below_minimum": len(amounts) - n,
        "sufficient": sufficient, "rows": rows,
        "chi_square": fmt(quantize(chi, 4)) if n else None, "degrees_of_freedom": high - low,
        "chi_square_critical": fmt(test.chi_square_critical), "chi_square_exceeds": bool(n) and chi > test.chi_square_critical,
        "mad": fmt(quantize(mad, 6)) if mad is not None else None, "conformity": conformity,
        "significant_digits": [r["digit"] for r in rows if r["significant"]], "conclusion": conclusion,
    }


@router.post("/v1/anomalies/benford")
def benford(req: BenfordRequest) -> dict:
    amounts = [abs(a) for a in req.amounts if a != ZERO]
    return {"amounts": len(amounts), "min_amount": fmt(req.min_amount), "min_records": req.min_records, "z_critical": fmt(req.z_critical),
            "tests": [_benford_test(t, amounts, req) for t in req.tests]}


# ---------------------------------------------------------------- Journal rules


class Rule(BaseModel):
    code: str
    name: str
    weight: int
    params: dict[str, str] = {}


class Line(BaseModel):
    account_id: str
    account: str = ""  # code and name, for the reason text
    amount: Amount  # the line's non-zero side, in functional currency


class Journal(BaseModel):
    id: str
    date: str
    source: str
    created_by: str
    submitted_by: str | None = None
    approved_by: str | None = None
    posted_at: str | None = None
    period_id: str
    period_name: str
    period_start: str
    period_end: str
    total: Amount
    lines: list[Line]


class HistoryLine(BaseModel):
    journal_id: str
    account_id: str
    date: str
    amount: Amount


class Threshold(BaseModel):
    amount: Amount
    approver: str


class JournalsRequest(BaseModel):
    rules: list[Rule]
    journals: list[Journal]
    history: list[HistoryLine] = []  # posted lines on the entity's accounts, for the history-based rules
    approval_thresholds: list[Threshold] = []
    minor_units: int = 2


def _money(value: Decimal, places: int) -> str:
    return f"{quantize(value, places):,}"


def _day(text: str) -> date:
    return date.fromisoformat(text[:10])


def _codes(text: str) -> set[str]:
    return {c.strip() for c in text.split(",") if c.strip()}


class _History:
    """Each account's posted amounts in date order, so a window before any date is two bisections."""

    def __init__(self, lines: list[HistoryLine]):
        self.by_account: dict[str, list[tuple[str, str, Decimal]]] = {}
        for h in sorted(lines, key=lambda x: x.date):
            self.by_account.setdefault(h.account_id, []).append((h.date[:10], h.journal_id, abs(h.amount)))
        self.dates = {k: [x[0] for x in v] for k, v in self.by_account.items()}

    def before(self, account_id: str, day: date, lookback_days: int, journal_id: str) -> list[Decimal]:
        """Amounts on the account dated in the lookback window strictly before the day, other journals only."""
        rows, dates = self.by_account.get(account_id, []), self.dates.get(account_id, [])
        start = bisect_left(dates, (day - timedelta(days=lookback_days)).isoformat())
        end = bisect_left(dates, day.isoformat())
        return [amount for _, jid, amount in rows[start:end] if jid != journal_id]


def _mean_sd(values: list[Decimal]) -> tuple[Decimal, Decimal]:
    """Mean and sample standard deviation (n - 1), two-pass, with headroom so squares of large amounts stay exact."""
    with localcontext() as ctx:
        ctx.prec = 60
        n = Decimal(len(values))
        mean = sum(values, ZERO) / n
        variance = sum(((v - mean) ** 2 for v in values), ZERO) / (n - ONE)
        return +mean, variance.sqrt()


def _int(params: dict[str, str], key: str) -> int:
    return int(params[key])


def _dec(params: dict[str, str], key: str) -> Decimal:
    return Decimal(params[key])


@router.post("/v1/anomalies/journals")
def journals(req: JournalsRequest) -> dict:
    places = req.minor_units
    money = lambda v: _money(v, places)  # noqa: E731
    history = _History(req.history)
    flags: dict[str, dict[str, list[str]]] = {j.id: {} for j in req.journals}
    summary = []

    def flag(journal: Journal, rule: Rule, reason: str):
        flags[journal.id].setdefault(rule.code, []).append(reason)

    # Period-end clustering is read per period over the journals tested.
    by_period: dict[str, list[Journal]] = {}
    for j in req.journals:
        by_period.setdefault(j.period_id, []).append(j)

    for rule in req.rules:
        p, note = rule.params, None
        if rule.code == "WEEKEND":
            weekend = {int(x) for x in _codes(p["weekend_days"])}
            for j in req.journals:
                d = _day(j.date)
                if d.isoweekday() in weekend:
                    flag(j, rule, f"Dated {d.strftime('%A')} {d.isoformat()}, a non-working day.")
        elif rule.code == "OUTSIDE_PERIOD":
            grace = _int(p, "days_after_period_end")
            for j in req.journals:
                d, start, end = _day(j.date), _day(j.period_start), _day(j.period_end)
                if not start <= d <= end:
                    flag(j, rule, f"Dated {d.isoformat()}, outside its period {j.period_name} ({start.isoformat()} to {end.isoformat()}).")
                if j.posted_at:
                    late = (_day(j.posted_at) - end).days
                    if late > grace:
                        flag(j, rule, f"Posted {_day(j.posted_at).isoformat()}, {late} days after {j.period_name} ended (allowance {grace} days).")
        elif rule.code == "ROUND_AMOUNT":
            multiple, floor = _dec(p, "multiple"), _dec(p, "min_amount")
            for j in req.journals:
                for line in j.lines:
                    a = abs(line.amount)
                    if a >= floor and a % multiple == ZERO:
                        flag(j, rule, f"{money(a)} on {line.account or 'an account'} is an exact multiple of {money(multiple)}.")
        elif rule.code == "BELOW_THRESHOLD":
            if not req.approval_thresholds:
                note = "Not run: the organisation has no approval thresholds set."
            band = _dec(p, "band_percent")
            for j in req.journals:
                for t in req.approval_thresholds:
                    low = t.amount * (HUNDRED - band) / HUNDRED
                    if low <= j.total < t.amount:
                        gap = t.amount - j.total
                        flag(j, rule, f"Total {money(j.total)} is {money(gap)} below the {money(t.amount)} threshold for approval by {t.approver} (band {band}%).")
        elif rule.code == "SAME_USER":
            exempt = _codes(p.get("exempt_sources", ""))
            for j in req.journals:
                if j.source in exempt:
                    continue
                if j.approved_by is None:
                    flag(j, rule, "Posted without a second person's approval.")
                elif j.approved_by in (j.created_by, j.submitted_by):
                    flag(j, rule, "Prepared and approved by the same user.")
        elif rule.code == "RARE_ACCOUNT":
            sources, lookback, minimum = _codes(p["sources"]), _int(p, "lookback_days"), _int(p, "min_prior_lines")
            for j in req.journals:
                if j.source not in sources:
                    continue
                seen = set()
                for line in j.lines:
                    if line.account_id in seen:
                        continue
                    seen.add(line.account_id)
                    prior = len(history.before(line.account_id, _day(j.date), lookback, j.id))
                    if prior < minimum:
                        flag(j, rule, f"{line.account or 'An account'} had {prior} posted line{'' if prior == 1 else 's'} in the {lookback} days before (fewer than {minimum}).")
        elif rule.code == "LARGE_VS_HISTORY":
            k, lookback, minimum = _dec(p, "std_devs"), _int(p, "lookback_days"), _int(p, "min_history")
            for j in req.journals:
                for line in j.lines:
                    prior = history.before(line.account_id, _day(j.date), lookback, j.id)
                    if len(prior) < max(minimum, 2):
                        continue
                    mean, sd = _mean_sd(prior)
                    a = abs(line.amount)
                    if a > mean + k * sd:
                        how = f"{quantize((a - mean) / sd, 2)} standard deviations above" if sd > ZERO else "above every one of"
                        flag(j, rule, f"{money(a)} on {line.account or 'an account'} is {how} its {len(prior)} earlier amounts (mean {money(mean)}, limit {k} standard deviations).")
        elif rule.code == "PERIOD_END":
            days, share_limit, minimum = _int(p, "days_before_end"), _dec(p, "max_share_percent"), _int(p, "min_journals")
            for items in by_period.values():
                if len(items) < minimum:
                    continue
                end = _day(items[0].period_end)
                late = [j for j in items if (end - _day(j.date)).days < days]
                share = Decimal(len(late)) * HUNDRED / Decimal(len(items))
                if share > share_limit:
                    for j in late:
                        flag(j, rule, f"Dated in the last {days} days of {j.period_name}, where {len(late)} of its {len(items)} journals ({quantize(share, 1)}%) fall, above {share_limit}%.")
        else:
            note = "Not run: the engine has no method for this rule."
        hits = sum(1 for f in flags.values() if rule.code in f)
        summary.append({"code": rule.code, "hits": hits, "ran": note is None, "note": note})

    weights = {r.code: r.weight for r in req.rules}
    flagged = []
    for j in req.journals:
        found = flags[j.id]
        if not found:
            continue
        rules = [{"rule": code, "weight": weights[code], "reasons": reasons} for code, reasons in found.items()]
        flagged.append({"id": j.id, "score": sum(r["weight"] for r in rules), "flags": rules})
    flagged.sort(key=lambda f: -f["score"])
    return {"tested": len(req.journals), "max_score": sum(r.weight for r in req.rules), "rules": summary, "journals": flagged}


class StatementLineChange(BaseModel):
    key: str
    label: str
    statement: str  # "PL" | "BS"
    prior: Amount
    current: Amount


class StatementMovementsRequest(BaseModel):
    lines: list[StatementLineChange]
    # Thresholds come from the caller (platform settings anomaly_*); none is built in.
    pct_threshold: Amount
    amount_threshold: Amount = ZERO
    interest_expense: Amount = ZERO
    opening_debt: Amount = ZERO
    closing_debt: Amount = ZERO
    stated_interest_rate: Amount | None = None
    # Stated rates of the active facilities (percentages); their simple average is used when no stated rate is given.
    facility_rates: list[Amount] = []
    tax_expense: Amount = ZERO
    profit_before_tax: Amount = ZERO
    statutory_tax_rate: Amount | None = None
    depreciation: Amount = ZERO
    opening_depreciable_ppe: Amount = ZERO
    stated_depreciation_rate: Amount | None = None
    consistency_tolerance: Amount


@router.post("/v1/anomalies/statement-movements")
def statement_movements(req: StatementMovementsRequest) -> dict:
    """Material YoY statement line fluctuations & cross-statement consistency checks (R09)."""
    if req.stated_interest_rate is None and req.facility_rates:
        req.stated_interest_rate = sum(req.facility_rates, ZERO) / len(req.facility_rates) / HUNDRED
    rows = []
    flagged_count = 0
    for ln in req.lines:
        delta = ln.current - ln.prior
        if ln.prior != ZERO:
            pct = delta / ln.prior
        elif ln.current == ZERO:
            pct = ZERO
        else:
            pct = Decimal(1)
        flagged = abs(pct) > req.pct_threshold and abs(delta) > req.amount_threshold
        if flagged:
            flagged_count += 1
        rows.append({
            "key": ln.key, "label": ln.label, "statement": ln.statement,
            "prior": to_storage(ln.prior), "current": to_storage(ln.current),
            "delta": to_storage(delta),
            "change_pct": format(quantize(pct * HUNDRED, 2), "f"),
            "status": "Investigate" if flagged else "OK",
        })

    consistency = []
    avg_debt = (req.opening_debt + req.closing_debt) / Decimal(2)
    if avg_debt > ZERO and req.stated_interest_rate is not None:
        implied_kd = req.interest_expense / avg_debt
        diff = implied_kd - req.stated_interest_rate
        consistency.append({
            "key": "interest_vs_avg_debt",
            "label": "Interest ÷ average debt vs stated rate",
            "implied": format(quantize(implied_kd * HUNDRED, 2), "f"),
            "benchmark": format(quantize(req.stated_interest_rate * HUNDRED, 2), "f"),
            "diff_pct": format(quantize(diff * HUNDRED, 2), "f"),
            "status": "Investigate" if abs(diff) > req.consistency_tolerance else "OK",
        })
    if req.profit_before_tax > ZERO and req.statutory_tax_rate is not None:
        etr = req.tax_expense / req.profit_before_tax
        diff = etr - req.statutory_tax_rate
        consistency.append({
            "key": "effective_tax_rate",
            "label": "Tax ÷ PBT vs statutory rate",
            "implied": format(quantize(etr * HUNDRED, 2), "f"),
            "benchmark": format(quantize(req.statutory_tax_rate * HUNDRED, 2), "f"),
            "diff_pct": format(quantize(diff * HUNDRED, 2), "f"),
            "status": "Investigate" if abs(diff) > req.consistency_tolerance else "OK",
        })
    if req.opening_depreciable_ppe > ZERO and req.stated_depreciation_rate is not None:
        dep_rate = req.depreciation / req.opening_depreciable_ppe
        diff = dep_rate - req.stated_depreciation_rate
        consistency.append({
            "key": "depreciation_vs_ppe",
            "label": "D&A ÷ opening depreciable PP&E vs policy rate",
            "implied": format(quantize(dep_rate * HUNDRED, 2), "f"),
            "benchmark": format(quantize(req.stated_depreciation_rate * HUNDRED, 2), "f"),
            "diff_pct": format(quantize(diff * HUNDRED, 2), "f"),
            "status": "Investigate" if abs(diff) > req.consistency_tolerance else "OK",
        })

    return {
        "pct_threshold_pct": format(quantize(req.pct_threshold * HUNDRED, 2), "f"),
        "amount_threshold": to_storage(req.amount_threshold),
        "flagged_count": flagged_count,
        "movements": rows,
        "consistency_checks": consistency,
    }
