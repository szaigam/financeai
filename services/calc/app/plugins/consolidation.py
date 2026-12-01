"""Currency revaluation, translation and consolidation arithmetic.

Figures are carried debit-positive. The consolidation is three layers over one key per account: translated entity
balances, eliminations derived here, and approved adjustments. Nothing returned is ever written to an entity ledger.
Rates arrive as the rows maintained in exchange_rates; a rate that is not there is reported, never assumed.
"""
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, Amount, fmt, quantize, to_storage
from ..statements import (
    AccountAmount,
    BalanceSheetRequest,
    IncomeStatementRequest,
    LayoutLine,
    balance_sheet,
    income_statement,
)

router = APIRouter()
ONE = Decimal(1)
HUNDRED = Decimal(100)
RETAINED = "retained"


class Rate(BaseModel):
    from_currency: str
    to_currency: str
    rate_date: str
    rate: Amount


class RateBook:
    """Closing and historical rates are the latest in the month; the average is the mean of that month's rows.

    A rate maintained only in the opposite direction is inverted. A month with no rows is missing, because using an
    older rate for it would be inventing one.
    """

    def __init__(self, rates: list[Rate], target: str):
        self.target = target
        self.rates = rates
        self.missing: list[dict] = []

    def _rows(self, currency: str, month: str) -> tuple[list[Rate], list[Rate]]:
        rows = [r for r in self.rates if r.rate_date[:7] == month]
        return (
            [r for r in rows if r.from_currency == currency and r.to_currency == self.target],
            [r for r in rows if r.from_currency == self.target and r.to_currency == currency],
        )

    def _miss(self, currency: str, kind: str, when: str) -> Decimal:
        item = {
            "from": currency, "to": self.target, "kind": kind, "when": when,
            "message": f"No {kind} rate from {currency} to {self.target} for {when}. Add it under Exchange Rates.",
        }
        if item not in self.missing:
            self.missing.append(item)
        return ONE

    def _latest(self, currency: str, on: str, kind: str) -> Decimal:
        if currency == self.target:
            return ONE
        direct, inverse = self._rows(currency, on[:7])
        direct = sorted((r for r in direct if r.rate_date <= on), key=lambda r: r.rate_date)
        inverse = sorted((r for r in inverse if r.rate_date <= on), key=lambda r: r.rate_date)
        if direct and (not inverse or direct[-1].rate_date >= inverse[-1].rate_date):
            return direct[-1].rate
        if inverse:
            return ONE / inverse[-1].rate
        return self._miss(currency, kind, on)

    def closing(self, currency: str, on: str) -> Decimal:
        return self._latest(currency, on, "closing")

    def historical(self, currency: str, on: str) -> Decimal:
        return self._latest(currency, on, "historical")

    def average(self, currency: str, month: str) -> Decimal:
        if currency == self.target:
            return ONE
        direct, inverse = self._rows(currency, month)
        if direct:
            return sum((r.rate for r in direct), ZERO) / len(direct)
        if inverse:
            return ONE / (sum((r.rate for r in inverse), ZERO) / len(inverse))
        return self._miss(currency, "average", month)


class RateRequest(BaseModel):
    from_currency: str
    to_currency: str
    on: str
    rates: list[Rate]


@router.post("/v1/consolidation/rate")
def rate(req: RateRequest) -> dict:
    book = RateBook(req.rates, req.to_currency)
    value = book.historical(req.from_currency, req.on)
    return {"rate": None if book.missing else fmt(quantize(value, 10)), "missing": book.missing}


class RevaluationItem(BaseModel):
    account_id: str
    posted_account_id: str
    currency: str
    counterparty_entity_id: str | None = None
    foreign_balance: Amount
    carrying: Amount


class RevaluationRequest(BaseModel):
    functional_currency: str
    functional_minor_units: int
    as_of: str
    items: list[RevaluationItem]
    rates: list[Rate]


@router.post("/v1/consolidation/revaluation")
def revaluation(req: RevaluationRequest) -> dict:
    """Carrying is what is already on the ledger, earlier revaluations included, so each run trues up the last."""
    book = RateBook(req.rates, req.functional_currency)
    priced = [(item, book.closing(item.currency, req.as_of)) for item in req.items]
    if book.missing:
        return {"valid": False, "missing": book.missing, "lines": [], "entries": [], "net_gain": "0.0000"}
    lines, posted = [], {}
    net = ZERO
    for item, value in priced:
        revalued = quantize(item.foreign_balance * value, req.functional_minor_units)
        adjustment = revalued - item.carrying
        net += adjustment
        posted[item.posted_account_id] = posted.get(item.posted_account_id, ZERO) + adjustment
        lines.append({
            "account_id": item.account_id, "posted_account_id": item.posted_account_id, "currency": item.currency,
            "counterparty_entity_id": item.counterparty_entity_id, "foreign_balance": to_storage(item.foreign_balance),
            "carrying": to_storage(item.carrying), "rate": fmt(quantize(value, 10)), "revalued": to_storage(revalued),
            "adjustment": to_storage(adjustment),
        })

    def side(value: Decimal) -> dict:
        return {"debit": to_storage(max(value, ZERO)), "credit": to_storage(max(-value, ZERO))}

    entries = [{"role": None, "account_id": k, **side(v)} for k, v in sorted(posted.items()) if v != ZERO]
    if net != ZERO:
        entries.append({"role": "FX_GAIN_LOSS", "account_id": None, **side(-net)})
    return {"valid": True, "missing": [], "lines": lines, "entries": entries, "net_gain": to_storage(net)}


class AdjustmentLine(BaseModel):
    debit: Amount
    credit: Amount


class AdjustmentRequest(BaseModel):
    lines: list[AdjustmentLine]


@router.post("/v1/consolidation/adjustment")
def adjustment(req: AdjustmentRequest) -> dict:
    debit = sum((l.debit for l in req.lines), ZERO)
    credit = sum((l.credit for l in req.lines), ZERO)
    clean = all((l.debit > ZERO) != (l.credit > ZERO) for l in req.lines)
    return {
        "total": to_storage(debit), "difference": to_storage(debit - credit),
        "valid": clean and len(req.lines) >= 2 and debit == credit,
    }


class Account(BaseModel):
    account_id: str
    code: str
    name: str
    type: str
    statement: str
    section: str
    normal_side: str
    is_debt: bool = False
    cash_flow_tag: str = "OPERATING"


class Bucket(BaseModel):
    """Equity is bucketed by date, everything else by month end, and pre-acquisition amounts at the acquisition date."""
    account_id: str
    date: str
    pre_acquisition: bool = False
    debit: Amount
    credit: Amount


class Stake(BaseModel):
    holder_entity_id: str | None = None
    percent: Amount
    cost: Amount = ZERO
    effective_from: str
    effective_to: str | None = None


class Member(BaseModel):
    entity_id: str
    name: str
    functional_currency: str
    stakes: list[Stake]
    buckets: list[Bucket] = []


class IcLine(BaseModel):
    from_entity_id: str
    to_entity_id: str
    kind: str
    currency: str
    side: str
    account_id: str
    date: str
    txn_debit: Amount = ZERO
    txn_credit: Amount = ZERO
    debit: Amount
    credit: Amount


class IcFlow(BaseModel):
    from_entity_id: str
    to_entity_id: str
    entity_id: str
    account_id: str
    date: str
    debit: Amount
    credit: Amount


class AdjustmentEntry(BaseModel):
    number: str
    narration: str
    account_id: str
    entity_id: str | None = None
    date: str
    debit: Amount
    credit: Amount


class Roles(BaseModel):
    translation_reserve: str
    nci: str
    goodwill: str
    investment: str
    ic_difference: str
    fx_gain_loss: str


class ConsolidationRequest(BaseModel):
    presentation_currency: str
    presentation_minor_units: int
    as_of: str
    from_date: str
    opening_as_of: str
    roles: Roles
    accounts: list[Account]
    members: list[Member]
    rates: list[Rate]
    ic_lines: list[IcLine] = []
    ic_flows: list[IcFlow] = []
    adjustments: list[AdjustmentEntry] = []
    pl_layout: list[LayoutLine]
    bs_layout: list[LayoutLine]
    labels: dict[str, str] = {}


def _stake(member: Member, on: str) -> Stake | None:
    for stake in member.stakes:
        if stake.effective_from <= on and (stake.effective_to is None or stake.effective_to >= on):
            return stake
    return None


def _acquired(member: Member) -> str | None:
    """The holding company has no acquisition; everything it has is the group's own."""
    return None if member.stakes[0].holder_entity_id is None else member.stakes[0].effective_from


class Run:
    """One consolidation at one date. Opening balances are a second Run at the day before the range."""

    def __init__(self, req: ConsolidationRequest, as_of: str, from_date: str, book: RateBook):
        self.req, self.as_of, self.from_date, self.book = req, as_of, from_date, book
        self.accounts = {a.account_id: a for a in req.accounts}
        self.members = {m.entity_id: m for m in req.members}
        self.places = req.presentation_minor_units
        self.scope = [m for m in req.members if self._in_scope(m)]
        self.in_scope = {m.entity_id for m in self.scope}
        self.layers: dict[str, dict] = {}
        self.entries: list[dict] = []
        self.summaries: dict[str, dict] = {}
        self.pre: dict[str, dict[str, Decimal]] = {}
        self.nci_profit = self.nci_translation = ZERO
        self.reconciliation: list[dict] = []
        self.translation: dict[str, list[dict]] = {}
        for member in self.scope:
            self._translate(member)
        for member in self.scope:
            if _acquired(member):
                self._eliminate_investment(member)
        self._eliminate_balances()
        self._eliminate_flows()
        self._apply_adjustments()

    def q(self, value: Decimal) -> Decimal:
        return quantize(value, self.places)

    def _in_scope(self, member: Member) -> bool:
        return _stake(member, self.as_of) is not None

    def effective(self, entity_id: str, on: str, depth: int = 0) -> Decimal:
        """The group's interest: stakes multiply down the chain of holders."""
        stake = _stake(self.members[entity_id], on)
        if stake is None or depth > 16:
            return ZERO
        if stake.holder_entity_id is None:
            return ONE
        return stake.percent / HUNDRED * self.effective(stake.holder_entity_id, on, depth + 1)

    def _layer(self, key: str) -> dict:
        return self.layers.setdefault(key, {"entities": {}, "eliminations": ZERO, "adjustments": ZERO})

    def _eliminate(self, kind: str, entity_id: str | None, key: str, value: Decimal) -> None:
        if value == ZERO:
            return
        self._layer(key)["eliminations"] += value
        self.entries.append({"layer": "ELIMINATION", "kind": kind, "entity_id": entity_id, "key": key, "amount": to_storage(value)})

    def _translate(self, member: Member) -> None:
        book, currency = self.book, member.functional_currency
        translated = currency != self.req.presentation_currency
        acquired = _acquired(member)
        close = book.closing(currency, self.as_of)
        acquisition_rate = book.historical(currency, acquired) if acquired else ONE
        pres: dict[str, Decimal] = {}
        local: dict[str, Decimal] = {}
        pre: dict[str, Decimal] = {}
        monthly: dict[str, Decimal] = {}
        events: list[tuple[Decimal, Decimal]] = []
        for bucket in member.buckets:
            if bucket.date > self.as_of:
                continue
            account = self.accounts[bucket.account_id]
            net = bucket.debit - bucket.credit
            if account.statement == "BS" and account.type != "EQUITY":
                pres[account.account_id] = pres.get(account.account_id, ZERO) + net * close
                local[account.account_id] = local.get(account.account_id, ZERO) + net
                continue
            equity = account.type == "EQUITY"
            if bucket.pre_acquisition:
                value = acquisition_rate
            elif equity:
                value = book.historical(currency, bucket.date)
            else:
                value = book.average(currency, bucket.date[:7])
            events.append((-net, value))
            current = not equity and not bucket.pre_acquisition and bucket.date >= self.from_date
            key = account.account_id if equity or current else RETAINED
            pres[key] = pres.get(key, ZERO) + net * value
            local[key] = local.get(key, ZERO) + net
            if bucket.pre_acquisition:
                pre[key] = pre.get(key, ZERO) + net * value
            elif not equity and bucket.date >= self.from_date:
                monthly[bucket.date] = monthly.get(bucket.date, ZERO) - net * value

        rounded = {k: self.q(v) for k, v in pres.items()}
        reserve = self.req.roles.translation_reserve
        cta = ZERO
        if translated:
            cta = -sum(rounded.values(), ZERO)
            rounded[reserve] = rounded.get(reserve, ZERO) + cta
        proof = sum((amount * (close - value) for amount, value in events), ZERO)
        tolerance = Decimal(len(rounded) + 1) * Decimal(1).scaleb(-self.places) / 2
        for key, value in rounded.items():
            self._layer(key)["entities"][member.entity_id] = value
        self.pre[member.entity_id] = {k: self.q(v) for k, v in pre.items()}
        self.translation[member.entity_id] = [
            {
                "key": key, "local": to_storage(local.get(key, ZERO)), "presentation": to_storage(value),
                "basis": self._basis(key, translated),
            }
            for key, value in rounded.items()
        ]

        net_assets = sum(
            (v for k, v in rounded.items() if k in self.accounts and self.accounts[k].statement == "BS" and self.accounts[k].type != "EQUITY"), ZERO,
        )
        held = sum(
            (s.cost for m in self.req.members for s in m.stakes
             if m.entity_id in self.in_scope and s.holder_entity_id == member.entity_id and s.effective_from <= self.as_of), ZERO,
        )
        net_assets -= self.q(held * close)
        interest = self.effective(member.entity_id, self.as_of)
        outside = ONE - interest
        self.summaries[member.entity_id] = {
            "entity_id": member.entity_id, "name": member.name, "currency": currency, "translated": translated,
            "acquired": acquired, "closing_rate": fmt(quantize(close, 10)),
            "acquisition_rate": fmt(quantize(acquisition_rate, 10)), "interest_percent": to_storage(interest * HUNDRED),
            "nci_percent": to_storage(outside * HUNDRED), "net_assets": to_storage(net_assets),
            "translation_difference": to_storage(cta), "translation_proof": to_storage(-proof),
            "proof_ok": not translated or abs(cta + proof) <= tolerance, "goodwill": "0.0000", "nci": "0.0000",
        }
        self.summaries[member.entity_id]["_net_assets"] = net_assets
        self.summaries[member.entity_id]["_close"] = close
        self.summaries[member.entity_id]["_acquisition_rate"] = acquisition_rate
        self.summaries[member.entity_id]["_cta"] = cta
        for month, profit in monthly.items():
            self.nci_profit += profit * (ONE - self.effective(member.entity_id, month))

    def _basis(self, key: str, translated: bool) -> str:
        if not translated:
            return "NONE"
        if key == self.req.roles.translation_reserve:
            return "DIFFERENCE"
        if key == RETAINED:
            return "HISTORICAL"
        account = self.accounts[key]
        if account.statement == "PL":
            return "AVERAGE"
        return "HISTORICAL" if account.type == "EQUITY" else "CLOSING"

    def _eliminate_investment(self, member: Member) -> None:
        roles = self.req.roles
        entity = member.entity_id
        stakes = [s for s in member.stakes if s.effective_from <= self.as_of]
        first = stakes[0]
        summary = self.summaries[entity]
        holder_close = self.book.closing(self.members[first.holder_entity_id].functional_currency, self.as_of)
        cost = self.q(first.cost * holder_close)
        pre = self.pre[entity]
        acquired_assets = -sum(pre.values(), ZERO)
        nci_at_acquisition = self.q(acquired_assets * (ONE - self.effective(entity, first.effective_from)))
        goodwill = cost - (acquired_assets - nci_at_acquisition)
        for key, value in pre.items():
            self._eliminate("ACQUISITION", entity, key, -value)
        self._eliminate("ACQUISITION", entity, roles.investment, -cost)
        self._eliminate("ACQUISITION", entity, roles.nci, -nci_at_acquisition)
        carried = goodwill
        if goodwill >= ZERO:
            self._eliminate("ACQUISITION", entity, roles.goodwill, goodwill)
            carried = self.q(goodwill / summary["_acquisition_rate"] * summary["_close"])
            self._eliminate("GOODWILL_TRANSLATION", entity, roles.goodwill, carried - goodwill)
            self._eliminate("GOODWILL_TRANSLATION", entity, roles.translation_reserve, goodwill - carried)
        else:
            self._eliminate("BARGAIN_PURCHASE", entity, RETAINED, goodwill)
        for later in stakes[1:]:
            step = self.q(later.cost * holder_close)
            self._eliminate("OWNERSHIP_CHANGE", entity, roles.investment, -step)
            self._eliminate("OWNERSHIP_CHANGE", entity, RETAINED, step)

        outside = ONE - self.effective(entity, self.as_of)
        nci = self.q(summary["_net_assets"] * outside)
        cta_share = self.q(summary["_cta"] * outside)
        self._eliminate("NCI", entity, roles.nci, nci_at_acquisition - nci)
        self._eliminate("NCI", entity, roles.translation_reserve, -cta_share)
        self._eliminate("NCI", entity, RETAINED, nci - nci_at_acquisition + cta_share)
        self.nci_translation += -cta_share
        summary["nci"] = to_storage(nci)
        summary["goodwill"] = to_storage(max(carried, ZERO))

    def _eliminate_balances(self) -> None:
        pairs: dict[tuple, dict] = {}
        for line in self.req.ic_lines:
            if line.date > self.as_of or line.from_entity_id not in self.in_scope or line.to_entity_id not in self.in_scope:
                continue
            pair = pairs.setdefault((line.from_entity_id, line.to_entity_id, line.kind, line.currency), {
                "rec_txn": ZERO, "pay_txn": ZERO, "rec_local": ZERO, "pay_local": ZERO, "rec_account": None, "pay_account": None,
            })
            if line.side == "RECEIVABLE":
                pair["rec_txn"] += line.txn_debit - line.txn_credit
                pair["rec_local"] += line.debit - line.credit
                pair["rec_account"] = line.account_id
            else:
                pair["pay_txn"] += line.txn_credit - line.txn_debit
                pair["pay_local"] += line.credit - line.debit
                pair["pay_account"] = line.account_id
        for (source, target, kind, currency), pair in sorted(pairs.items()):
            receivable = self.q(pair["rec_local"] * self.book.closing(self.members[source].functional_currency, self.as_of))
            payable = self.q(pair["pay_local"] * self.book.closing(self.members[target].functional_currency, self.as_of))
            difference = receivable - payable
            txn_difference = pair["rec_txn"] - pair["pay_txn"]
            if receivable != ZERO or payable != ZERO or txn_difference != ZERO:
                self.reconciliation.append({
                    "from_entity_id": source, "to_entity_id": target, "kind": kind, "currency": currency,
                    "receivable_txn": to_storage(pair["rec_txn"]), "payable_txn": to_storage(pair["pay_txn"]),
                    "difference_txn": to_storage(txn_difference), "receivable": to_storage(receivable), "payable": to_storage(payable),
                    "difference": to_storage(difference), "reconciled": difference == ZERO and txn_difference == ZERO,
                })
            if pair["rec_account"]:
                self._eliminate("INTERCOMPANY_BALANCE", source, pair["rec_account"], -receivable)
            if pair["pay_account"]:
                self._eliminate("INTERCOMPANY_BALANCE", target, pair["pay_account"], payable)
            self._eliminate("INTERCOMPANY_DIFFERENCE", None, self.req.roles.ic_difference, difference)

    def _eliminate_flows(self) -> None:
        residual_current = residual_prior = ZERO
        for flow in self.req.ic_flows:
            parties = (flow.from_entity_id, flow.to_entity_id)
            if flow.date > self.as_of or any(p not in self.in_scope for p in parties):
                continue
            if any((_acquired(self.members[p]) or "") >= flow.date for p in parties):
                continue
            account = self.accounts[flow.account_id]
            currency = self.members[flow.entity_id].functional_currency
            equity = account.type == "EQUITY"
            value = self.book.historical(currency, flow.date) if equity else self.book.average(currency, flow.date[:7])
            amount = self.q((flow.credit - flow.debit) * value)
            current = equity or flow.date >= self.from_date
            self._eliminate("INTERCOMPANY_FLOW", flow.entity_id, flow.account_id if current else RETAINED, amount)
            if current:
                residual_current += amount
            else:
                residual_prior += amount
        self._eliminate("INTERCOMPANY_FLOW_DIFFERENCE", None, self.req.roles.fx_gain_loss, -residual_current)
        self._eliminate("INTERCOMPANY_FLOW_DIFFERENCE", None, RETAINED, -residual_prior)

    def _apply_adjustments(self) -> None:
        for line in self.req.adjustments:
            if line.date > self.as_of:
                continue
            account = self.accounts[line.account_id]
            key = RETAINED if account.statement == "PL" and line.date < self.from_date else line.account_id
            value = line.debit - line.credit
            self._layer(key)["adjustments"] += value
            self.entries.append({
                "layer": "ADJUSTMENT", "kind": line.number, "narration": line.narration, "entity_id": line.entity_id,
                "key": key, "amount": to_storage(value),
            })

    def net(self, key: str) -> Decimal:
        layer = self.layers.get(key)
        if layer is None:
            return ZERO
        return sum(layer["entities"].values(), ZERO) + layer["eliminations"] + layer["adjustments"]

    def keys(self) -> list[str]:
        return list(self.layers)

    def amounts(self, retained_label: str, include_retained: bool = True) -> list[AccountAmount]:
        out = []
        for key in self.keys():
            value = self.net(key)
            if key == RETAINED:
                if not include_retained:
                    continue
                base = {
                    "account_id": RETAINED, "code": "", "name": retained_label, "statement": "PL",
                    "section": "REVENUE", "normal_side": "CREDIT",
                }
            else:
                account = self.accounts[key]
                base = {
                    "account_id": key, "code": account.code, "name": account.name, "statement": account.statement,
                    "section": account.section, "normal_side": account.normal_side, "is_debt": account.is_debt,
                    "cash_flow_tag": account.cash_flow_tag,
                }
            out.append(AccountAmount(**base, debit=fmt(max(value, ZERO)), credit=fmt(max(-value, ZERO))))
        return out

    def equity(self) -> dict[str, Decimal]:
        """Credit-positive split of equity for the statement of changes."""
        roles = self.req.roles
        capital = results = ZERO
        for key in self.keys():
            if key == RETAINED or self.accounts[key].statement == "PL":
                results -= self.net(key)
            elif self.accounts[key].type == "EQUITY" and key not in (roles.translation_reserve, roles.nci):
                capital -= self.net(key)
        translation = -self.net(roles.translation_reserve)
        nci = -self.net(roles.nci)
        owners = capital + results + translation
        return {
            "capital": capital, "results": results, "translation": translation, "owners": owners, "nci": nci,
            "total": owners + nci,
        }


COLUMNS = ["capital", "results", "translation", "owners", "nci", "total"]


def _statement_of_changes(run: Run, opening: Run | None, net_income: Decimal, nci_profit: Decimal, nci_oci: Decimal) -> dict:
    closing = run.equity()
    start = opening.equity() if opening else dict.fromkeys(COLUMNS, ZERO)
    owners_profit = net_income - nci_profit
    translation = closing["translation"] - start["translation"]
    profit = {"results": owners_profit, "owners": owners_profit, "nci": nci_profit, "total": net_income}
    oci = {"translation": translation, "owners": translation, "nci": nci_oci, "total": translation + nci_oci}
    movements = {
        c: closing[c] - start[c] - profit.get(c, ZERO) - oci.get(c, ZERO) for c in COLUMNS
    }

    def row(key: str, values: dict) -> dict:
        return {"key": key, **{c: to_storage(values.get(c, ZERO)) for c in COLUMNS}}

    return {
        "columns": COLUMNS,
        "rows": [row("opening", start), row("profit", profit), row("oci", oci), row("movements", movements), row("closing", closing)],
    }


def _core(req: ConsolidationRequest) -> tuple[Run, Run | None, RateBook]:
    book = RateBook(req.rates, req.presentation_currency)
    run = Run(req, req.as_of, req.from_date, book)
    opening = Run(req, req.opening_as_of, req.from_date, book)
    return run, opening if opening.scope else None, book


@router.post("/v1/consolidation/consolidate")
def consolidate(req: ConsolidationRequest) -> dict:
    run, opening, book = _core(req)
    if book.missing:
        return {"valid": False, "missing": book.missing}
    roles = req.roles
    label = req.labels.get(RETAINED, RETAINED)

    rows, total_debit, total_credit = [], ZERO, ZERO
    ordered = sorted(run.keys(), key=lambda k: ("~", "") if k == RETAINED else (run.accounts[k].code, k))
    for key in ordered:
        layer = run.layers[key]
        value = run.net(key)
        aggregate = sum(layer["entities"].values(), ZERO)
        if not any(v != ZERO for v in [*layer["entities"].values(), layer["eliminations"], layer["adjustments"]]):
            continue
        total_debit += max(value, ZERO)
        total_credit += max(-value, ZERO)
        account = run.accounts.get(key)
        rows.append({
            "key": key, "account_id": None if key == RETAINED else key, "code": account.code if account else "",
            "name": account.name if account else label, "type": account.type if account else "EQUITY",
            "statement": account.statement if account else "BS",
            "entities": {k: to_storage(v) for k, v in layer["entities"].items()}, "aggregate": to_storage(aggregate),
            "eliminations": to_storage(layer["eliminations"]), "adjustments": to_storage(layer["adjustments"]),
            "consolidated": to_storage(value), "debit": to_storage(max(value, ZERO)), "credit": to_storage(max(-value, ZERO)),
        })

    income = income_statement(IncomeStatementRequest(layout=req.pl_layout, current=run.amounts(label, include_retained=False)))
    position = balance_sheet(BalanceSheetRequest(
        layout=req.bs_layout, current=run.amounts(label), comparative=opening.amounts(label) if opening else [],
    ))
    net_income = Decimal(income["net_income"])
    nci_profit = run.q(run.nci_profit)
    nci_oci = run.nci_translation - (opening.nci_translation if opening else ZERO)
    changes = _statement_of_changes(run, opening, net_income, nci_profit, nci_oci)
    closing_equity = run.equity()["total"]
    totals = {r["key"]: r for r in position["rows"]}
    balance_equity = Decimal(totals["total_equity"]["current"])
    net_position = Decimal(totals["total_assets"]["current"]) - Decimal(totals["total_liabilities"]["current"])
    tb_difference = total_debit - total_credit
    translation_total = (run.equity()["translation"] - (opening.equity()["translation"] if opening else ZERO)) + nci_oci
    investment_left = run.net(roles.investment)
    unreconciled = [r for r in run.reconciliation if not r["reconciled"]]

    checks = [
        {"key": "trial_balance", "ok": tb_difference == ZERO, "difference": to_storage(tb_difference)},
        {"key": "balance_sheet", "ok": position["balanced"], "difference": position["difference"]},
        {"key": "equity", "ok": closing_equity == balance_equity == net_position, "difference": to_storage(closing_equity - net_position)},
        {"key": "translation", "ok": all(s["proof_ok"] for s in run.summaries.values()), "difference": "0.0000"},
        {"key": "investment", "ok": investment_left == ZERO, "difference": to_storage(investment_left)},
        {
            "key": "intercompany", "ok": not unreconciled,
            "difference": to_storage(sum((Decimal(r["difference"]) for r in unreconciled), ZERO)),
        },
    ]
    return {
        "valid": True, "missing": [], "as_of": req.as_of, "from_date": req.from_date, "opening_as_of": req.opening_as_of,
        "presentation_currency": req.presentation_currency, "minor_units": req.presentation_minor_units,
        "entities": [{k: v for k, v in run.summaries[m.entity_id].items() if not k.startswith("_")} for m in run.scope],
        "translation": run.translation,
        "rows": rows,
        "totals": {"debit": to_storage(total_debit), "credit": to_storage(total_credit)},
        "difference": to_storage(tb_difference), "balanced": tb_difference == ZERO and position["balanced"],
        "entries": run.entries, "reconciliation": run.reconciliation,
        "income_statement": income, "balance_sheet": position,
        "attribution": {
            "net_income": to_storage(net_income), "owners": to_storage(net_income - nci_profit), "nci": to_storage(nci_profit),
            "translation": to_storage(translation_total), "comprehensive": to_storage(net_income + translation_total),
        },
        "changes_in_equity": changes, "checks": checks,
    }
