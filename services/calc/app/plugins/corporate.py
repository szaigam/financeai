"""Corporate finance, valuation and investment arithmetic. Every result is a model built on the caller's assumptions, never an actual.

Each model reads a dict of decimal strings and returns the same shape: summary figures, tables, an optional value range and warnings.
A figure with no solution is None, never a guess. Iterative solvers work in Decimal and state their tolerance.
"""
from datetime import date
from decimal import Decimal, DivisionByZero, InvalidOperation
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from ..money import ZERO, quantize, to_storage

router = APIRouter()
ONE = Decimal(1)
HUNDRED = Decimal(100)
TOLERANCE = Decimal("1E-10")
SOLVER_ITERATIONS = 200
RATE_PLACES = 4


class ModelError(ValueError):
    pass


class Inputs:
    def __init__(self, values: dict[str, Any]):
        self.values = values

    def _text(self, key: str) -> str | None:
        value = self.values.get(key)
        return None if value is None or str(value).strip() == "" else str(value).strip()

    def number(self, key: str, default: Decimal | None = None) -> Decimal:
        text = self._text(key)
        if text is None:
            if default is None:
                raise ModelError(f"{key} is required.")
            return default
        try:
            value = Decimal(text)
        except InvalidOperation as exc:
            raise ModelError(f"{key} must be a number.") from exc
        if not value.is_finite():
            raise ModelError(f"{key} must be a number.")
        return value

    def rate(self, key: str, default: Decimal | None = None) -> Decimal:
        return self.number(key, None if default is None else default * HUNDRED) / HUNDRED

    def integer(self, key: str, default: int | None = None, low: int = 1, high: int = 60) -> int:
        value = self.number(key, None if default is None else Decimal(default))
        if value != value.to_integral_value() or not low <= value <= high:
            raise ModelError(f"{key} must be a whole number from {low} to {high}.")
        return int(value)

    def choice(self, key: str, options: tuple[str, ...]) -> str:
        value = self._text(key)
        if value not in options:
            raise ModelError(f"{key} must be one of {', '.join(options)}.")
        return value

    def series(self, key: str) -> list[Decimal]:
        raw = self.values.get(key)
        parts = raw if isinstance(raw, list) else str(raw or "").replace("\n", ",").split(",")
        out = []
        for part in parts:
            text = str(part).strip()
            if not text:
                continue
            try:
                out.append(Decimal(text))
            except InvalidOperation as exc:
                raise ModelError(f"{key} holds something that is not a number: {text}.") from exc
        return out

    def rows(self, key: str) -> list[dict]:
        raw = self.values.get(key)
        if not isinstance(raw, list) or not raw:
            raise ModelError(f"Add at least one row to {key}.")
        return raw

    def row_number(self, row: dict, key: str) -> Decimal:
        try:
            return Decimal(str(row.get(key, "")).strip())
        except InvalidOperation as exc:
            raise ModelError(f"{key} on row {row.get('name', '')} must be a number.") from exc


def money(value: Decimal | None) -> str | None:
    return None if value is None else format(quantize(value, 2), "f")


def percent(value: Decimal | None) -> str | None:
    return None if value is None else format(quantize(value * HUNDRED, RATE_PLACES - 2), "f")


def plain(value: Decimal | None, places: int = 2) -> str | None:
    return None if value is None else format(quantize(value, places), "f")


def figure(label: str, value: str | None, unit: str = "money") -> dict:
    return {"label": label, "value": value, "unit": unit}


def table(title: str, columns: list[str], rows: list[list[str | None]]) -> dict:
    return {"title": title, "columns": columns, "rows": rows}


def result(summary: list[dict], tables: list[dict] | None = None, low: Decimal | None = None, high: Decimal | None = None, warnings: list[str] | None = None) -> dict:
    return {"valid": True, "summary": summary, "tables": tables or [], "range": None if low is None else {"low": money(low), "high": money(high)}, "warnings": warnings or []}


def valuation(enterprise: Decimal, equity: Decimal, low: Decimal, high: Decimal, bridge: Decimal) -> dict:
    """The same four figures from every whole-company valuation, so methods can be set side by side and blended.
    Low and high are equity values; bridge is what separates enterprise from equity value (net debt and other claims)."""
    return {"enterprise_value": money(enterprise), "equity_value": money(equity), "low": money(low), "high": money(high), "bridge": money(bridge)}


# ---- Time value ----


def npv(rate: Decimal, flows: list[Decimal]) -> Decimal:
    return sum((cf / (1 + rate) ** t for t, cf in enumerate(flows)), ZERO)


def solve_rate(value_at) -> Decimal | None:
    """Bisection over a bracket found by scanning. No sign change means no real solution, which is reported as None."""
    points = [Decimal(n) / 100 for n in range(-99, 100)] + [Decimal(n) for n in range(1, 21)]
    try:
        previous, previous_value = points[0], value_at(points[0])
        for point in points[1:]:
            current = value_at(point)
            if previous_value == ZERO:
                return previous
            if (previous_value < ZERO) != (current < ZERO):
                low, high, low_value = previous, point, previous_value
                for _ in range(SOLVER_ITERATIONS):
                    middle = (low + high) / 2
                    middle_value = value_at(middle)
                    if abs(middle_value) < TOLERANCE or (high - low) < TOLERANCE:
                        return middle
                    if (low_value < ZERO) == (middle_value < ZERO):
                        low, low_value = middle, middle_value
                    else:
                        high = middle
                return (low + high) / 2
            previous, previous_value = point, current
    except (DivisionByZero, InvalidOperation):
        return None
    return None


def irr(flows: list[Decimal]) -> Decimal | None:
    if not (any(f > ZERO for f in flows) and any(f < ZERO for f in flows)):
        return None
    return solve_rate(lambda r: npv(r, flows))


def xirr(flows: list[Decimal], dates: list[date]) -> Decimal | None:
    if not (any(f > ZERO for f in flows) and any(f < ZERO for f in flows)):
        return None
    start = dates[0]
    years = [Decimal((d - start).days) / 365 for d in dates]
    return solve_rate(lambda r: sum((cf / (1 + r) ** t for cf, t in zip(flows, years)), ZERO))


def mirr(flows: list[Decimal], finance: Decimal, reinvest: Decimal) -> Decimal | None:
    n = len(flows) - 1
    outflow = sum((cf / (1 + finance) ** t for t, cf in enumerate(flows) if cf < ZERO), ZERO)
    inflow = sum((cf * (1 + reinvest) ** (n - t) for t, cf in enumerate(flows) if cf > ZERO), ZERO)
    if n < 1 or outflow == ZERO or inflow == ZERO:
        return None
    return (inflow / -outflow) ** (ONE / n) - 1


def payback(flows: list[Decimal]) -> Decimal | None:
    cumulative = flows[0]
    if cumulative >= ZERO:
        return ZERO
    for year, flow in enumerate(flows[1:], start=1):
        if cumulative + flow >= ZERO:
            return Decimal(year - 1) + (-cumulative / flow)
        cumulative += flow
    return None


def capital_budget(i: Inputs) -> dict:
    flows = i.series("cash_flows")
    if len(flows) < 2:
        raise ModelError("Enter at least two cash flows, starting with the initial outlay.")
    rate = i.rate("discount_rate")
    finance, reinvest = i.rate("finance_rate", rate), i.rate("reinvest_rate", rate)
    discounted = [cf / (1 + rate) ** t for t, cf in enumerate(flows)]
    invested = -sum((cf for cf in flows if cf < ZERO), ZERO)
    returned = sum((cf for cf in flows if cf > ZERO), ZERO)
    present_in = sum((cf for cf in discounted if cf > ZERO), ZERO)
    present_out = -sum((cf for cf in discounted if cf < ZERO), ZERO)
    summary = [
        figure("Net present value", money(sum(discounted, ZERO))), figure("Internal rate of return", percent(irr(flows)), "percent"),
        figure("Modified IRR", percent(mirr(flows, finance, reinvest)), "percent"), figure("Payback", plain(payback(flows)), "years"),
        figure("Discounted payback", plain(payback(discounted)), "years"), figure("Profitability index", plain(present_in / present_out) if present_out else None, "times"),
        figure("Return on investment", percent((returned - invested) / invested) if invested else None, "percent"),
    ]
    warnings = []
    signs = [cf > ZERO for cf in flows if cf != ZERO]
    if sum(1 for a, b in zip(signs, signs[1:]) if a != b) > 1:
        warnings.append("The cash flows change sign more than once, so more than one IRR may exist. Prefer NPV and MIRR.")
    dates = [d.strip() for d in str(i.values.get("dates") or "").replace("\n", ",").split(",") if d.strip()]
    if dates:
        if len(dates) != len(flows):
            raise ModelError("Give one date for each cash flow, or none.")
        try:
            summary.append(figure("XIRR", percent(xirr(flows, [date.fromisoformat(d) for d in dates])), "percent"))
        except ValueError as exc:
            raise ModelError("Dates must look like 2026-01-31.") from exc
    nopat, capital = i.number("nopat", ZERO), i.number("invested_capital", ZERO)
    if capital > ZERO:
        wacc = i.rate("wacc", rate)
        summary += [figure("Return on invested capital", percent(nopat / capital), "percent"), figure("Economic value added", money(nopat - capital * wacc))]
    running = ZERO
    rows = []
    for t, (cf, pv) in enumerate(zip(flows, discounted)):
        running += pv
        rows.append([str(t), money(cf), money(pv), money(running)])
    return result(summary, [table("Cash flows", ["Year", "Cash flow", "Present value", "Cumulative present value"], rows)], warnings=warnings)


def wacc(i: Inputs) -> dict:
    rf, beta, premium = i.rate("risk_free_rate"), i.number("beta"), i.rate("equity_risk_premium")
    debt_cost, tax = i.rate("pre_tax_cost_of_debt"), i.rate("tax_rate")
    equity, debt = i.number("equity_value"), i.number("debt_value")
    total = equity + debt
    if total <= ZERO:
        raise ModelError("Equity and debt must add to more than zero.")
    cost_of_equity = rf + beta * premium
    after_tax = debt_cost * (1 - tax)
    value = cost_of_equity * equity / total + after_tax * debt / total
    return result([
        figure("Cost of equity (CAPM)", percent(cost_of_equity), "percent"), figure("After-tax cost of debt", percent(after_tax), "percent"),
        figure("Equity weight", percent(equity / total), "percent"), figure("Debt weight", percent(debt / total), "percent"), figure("WACC", percent(value), "percent"),
    ])


def _enterprise(flows: list[Decimal], rate: Decimal, terminal: Decimal) -> tuple[Decimal, Decimal, Decimal]:
    present = sum((cf / (1 + rate) ** (t + 1) for t, cf in enumerate(flows)), ZERO)
    terminal_pv = terminal / (1 + rate) ** len(flows)
    return present + terminal_pv, present, terminal_pv


def dcf(i: Inputs) -> dict:
    flows = i.series("free_cash_flows")
    if not flows:
        raise ModelError("Enter the forecast free cash flows.")
    rate = i.rate("wacc")
    method = i.choice("terminal_method", ("PERPETUITY", "EXIT_MULTIPLE"))
    net_debt, other = i.number("net_debt", ZERO), i.number("minorities_and_preferred", ZERO)
    shares = i.number("shares_outstanding", ZERO)
    growth = i.rate("terminal_growth", ZERO)
    multiple = i.number("exit_multiple", ZERO)
    metric = i.number("terminal_metric", ZERO)

    def terminal(discount: Decimal, g: Decimal) -> Decimal:
        if method == "EXIT_MULTIPLE":
            return metric * multiple
        if discount <= g:
            raise ModelError("WACC must exceed terminal growth, or the value has no finite answer.")
        return flows[-1] * (1 + g) / (discount - g)

    tv = terminal(rate, growth)
    enterprise, present, tv_pv = _enterprise(flows, rate, tv)
    equity = enterprise - net_debt - other
    summary = [
        figure("Enterprise value", money(enterprise)), figure("Equity value", money(equity)), figure("Present value of forecast", money(present)),
        figure("Terminal value", money(tv)), figure("Present value of terminal value", money(tv_pv)),
        figure("Terminal value share of total", percent(tv_pv / enterprise) if enterprise else None, "percent"),
    ]
    if shares > ZERO:
        summary.append(figure("Value per share", money(equity / shares)))
    step_rate, step_growth = i.rate("sensitivity_wacc_step", Decimal("0.01")), i.rate("sensitivity_growth_step", Decimal("0.005"))
    rates = [rate + step_rate * n for n in (-2, -1, 0, 1, 2)]
    growths = [growth + step_growth * n for n in (-2, -1, 0, 1, 2)] if method == "PERPETUITY" else [growth]
    rows, values = [], []
    for r in rates:
        row = [percent(r)]
        for g in growths:
            if r <= ZERO or (method == "PERPETUITY" and r <= g):
                row.append(None)
                continue
            value = _enterprise(flows, r, terminal(r, g))[0] - net_debt - other
            values.append(value)
            row.append(money(value))
        rows.append(row)
    heads = ["WACC / terminal growth"] + [percent(g) + "%" for g in growths] if method == "PERPETUITY" else ["WACC", "Equity value"]
    forecast = [[str(t + 1), money(cf), money(cf / (1 + rate) ** (t + 1))] for t, cf in enumerate(flows)]
    warnings = []
    if enterprise and tv_pv / enterprise > Decimal("0.75"):
        warnings.append("Most of this value sits in the terminal value, so it depends heavily on the terminal assumptions.")
    out = result(summary, [table("Forecast free cash flow", ["Year", "Free cash flow", "Present value"], forecast), table("Equity value sensitivity", heads, rows)], min(values), max(values), warnings)
    out["valuation"] = valuation(enterprise, equity, min(values), max(values), net_debt + other)
    return out


def quantile(values: list[Decimal], q: Decimal) -> Decimal:
    """Linear interpolation between closest ranks, as spreadsheet QUARTILE.INC / PERCENTILE.INC do."""
    ordered = sorted(values)
    position = (len(ordered) - 1) * q
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


QUARTER, HALF, THREE_QUARTERS = Decimal("0.25"), Decimal("0.5"), Decimal("0.75")

# Each multiple: what divides into value, and whether the value it gives is enterprise value or equity value.
MULTIPLES = (
    ("ev_revenue", "EV / Revenue", "enterprise_value", "revenue"),
    ("ev_ebitda", "EV / EBITDA", "enterprise_value", "ebitda"),
    ("ev_ebit", "EV / EBIT", "enterprise_value", "ebit"),
    ("pe", "P / E", "equity_value", "net_income"),
)


def peer_multiples(i: Inputs) -> dict:
    """Trading comparables or precedent transactions. A multiple is used only where both of its figures are given and the
    denominator is positive; a negative-earnings peer says nothing about value on that basis. Implied values apply the
    peers' quartiles to the target's own figures; equity multiples (P/E) are bridged to enterprise value with net debt."""
    net_debt = i.number("net_debt", ZERO)
    shares = i.number("shares_outstanding", ZERO)
    target = {key: i.number(f"target_{key}", ZERO) for key in ("revenue", "ebitda", "ebit", "net_income")}
    target_ev = i.number("target_enterprise_value", ZERO)

    def optional(row: dict, key: str) -> Decimal | None:
        text = str(row.get(key) or "").strip()
        if not text:
            return None
        return i.row_number(row, key)

    peers, values = [], {code: [] for code, *_ in MULTIPLES}
    for row in i.rows("peers"):
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        figures = {k: optional(row, k) for k in ("enterprise_value", "equity_value", "revenue", "ebitda", "ebit", "net_income")}
        multiples_of = {}
        for code, _, numerator, denominator in MULTIPLES:
            top, bottom = figures[numerator], figures[denominator]
            multiples_of[code] = top / bottom if top is not None and bottom is not None and bottom > ZERO and top > ZERO else None
            if multiples_of[code] is not None:
                values[code].append(multiples_of[code])
        has_revenue = figures["revenue"] is not None and figures["revenue"] > ZERO
        margin = figures["ebitda"] / figures["revenue"] if figures["ebitda"] is not None and has_revenue else None
        # Net margin only where both figures were given; a missing net income is not a zero margin.
        net_margin = figures["net_income"] / figures["revenue"] if figures["net_income"] is not None and has_revenue else None
        peers.append({
            "name": name, **{k: str(row.get(k) or "") for k in ("ticker", "acquirer", "date", "deal_type", "sector", "region")},
            **{k: money(v) for k, v in figures.items()}, **{k: plain(v) for k, v in multiples_of.items()},
            "ebitda_margin": percent(margin), "net_margin": percent(net_margin),
        })
    if not peers:
        raise ModelError("Add at least one peer with a name.")
    if not any(values.values()):
        raise ModelError("No peer has the figures for any multiple. Give enterprise value with revenue or EBITDA, or equity value with net income.")

    stats, implied, medians = [], [], {}
    basis: list = []  # (code, label, median multiple, target metric, amount added to reach enterprise value) for the sensitivity
    for code, label, numerator, denominator in MULTIPLES:
        found = values[code]
        if not found:
            continue
        q1, median, q3 = quantile(found, QUARTER), quantile(found, HALF), quantile(found, THREE_QUARTERS)
        medians[code] = median
        stats.append({"code": code, "label": label, "count": len(found), "min": plain(min(found)), "q1": plain(q1), "median": plain(median), "q3": plain(q3),
                      "max": plain(max(found)), "mean": plain(sum(found, ZERO) / len(found))})
        metric = target[denominator]
        if metric <= ZERO:
            continue
        # Equity multiples give equity value; enterprise value adds net debt back.
        to_ev = (lambda m, k=metric: m * k + net_debt) if numerator == "equity_value" else (lambda m, k=metric: m * k)
        implied.append({"code": code, "label": label, "metric": money(metric), "multiple": plain(median), "low": to_ev(q1), "mid": to_ev(median), "high": to_ev(q3)})
        # Bound now: a stored lambda would read the loop variable metric after the loop has moved on.
        basis.append((code, label, median, metric, net_debt if numerator == "equity_value" else ZERO))
    if not implied:
        raise ModelError("Enter at least one of the target's revenue, EBITDA, EBIT or net income above zero to value it.")

    count = Decimal(len(implied))
    ev_low = sum((x["low"] for x in implied), ZERO) / count
    ev_mid = sum((x["mid"] for x in implied), ZERO) / count
    # Sensitivity: each median multiple moved by the configured percentages (valuation_sensitivity_shifts). Equity is
    # enterprise value less net debt, shown negative when it is; nothing is floored at zero.
    shifts = [Decimal(str(s).strip()) for s in (i.values.get("sensitivity_shifts") or []) if str(s).strip()]
    sensitivity = None
    if shifts:
        def cell(ev: Decimal) -> dict:
            eq = ev - net_debt
            return {"enterprise_value": money(ev), "equity_value": money(eq), "per_share": money(eq / shares) if shares > ZERO else None}
        sensitivity = {
            "shifts": [plain(s) for s in shifts],
            "rows": [{"code": c, "label": lb, "multiple": plain(m), "cells": [cell(m * (ONE + s / HUNDRED) * mt + add) for s in shifts]} for c, lb, m, mt, add in basis],
            "composite": [cell(sum((m * (ONE + s / HUNDRED) * mt + add for _, _, m, mt, add in basis), ZERO) / count) for s in shifts],
        }
    ev_high = sum((x["high"] for x in implied), ZERO) / count
    equity = ev_mid - net_debt
    comparison = []
    if target_ev > ZERO:
        for s in stats:
            denominator = next(d for c, _, n, d in MULTIPLES if c == s["code"])
            metric = target[denominator]
            own = (target_ev - net_debt if s["code"] == "pe" else target_ev) / metric if metric > ZERO else None
            comparison.append({"code": s["code"], "label": s["label"], "target": plain(own), "median": s["median"], "mean": s["mean"],
                               "vs_median": percent(own / medians[s["code"]] - 1) if own is not None else None})

    summary = [
        figure("Peers", str(len(peers)), "number"), figure("Implied enterprise value", money(ev_mid)), figure("Implied equity value", money(equity)),
        figure("Enterprise value range low", money(ev_low)), figure("Enterprise value range high", money(ev_high)),
    ] + [figure(f"Median {s['label']}", s["median"], "times") for s in stats]
    if shares > ZERO:
        summary.append(figure("Implied value per share", money(equity / shares)))
    out = result(
        summary,
        [table("Peers. Figures you entered, not a market feed.", ["Name"] + [label for _, label, *_ in MULTIPLES],
               [[p["name"]] + [p[code] for code, *_ in MULTIPLES] for p in peers]),
         table("Implied enterprise value", ["Multiple", "Median", "25th percentile", "Median value", "75th percentile"],
               [[x["label"], x["multiple"], money(x["low"]), money(x["mid"]), money(x["high"])] for x in implied])],
        ev_low - net_debt, ev_high - net_debt,
    )
    out["detail"] = {
        "peers": peers, "stats": stats, "net_debt": money(net_debt), "comparison": comparison, "sensitivity": sensitivity,
        "implied": [{**x, "low": money(x["low"]), "mid": money(x["mid"]), "high": money(x["high"])} for x in implied],
        "enterprise_value": {"low": money(ev_low), "mid": money(ev_mid), "high": money(ev_high)},
        "equity_value": {"low": money(ev_low - net_debt), "mid": money(equity), "high": money(ev_high - net_debt)},
        "per_share": money(equity / shares) if shares > ZERO else None,
        "target": {k: money(v) if v > ZERO else None for k, v in target.items()} | {"enterprise_value": money(target_ev) if target_ev > ZERO else None},
    }
    out["valuation"] = valuation(ev_mid, equity, ev_low - net_debt, ev_high - net_debt, net_debt)
    return out


def _lbo_case(base: dict, growths: list[Decimal], exit_multiple: Decimal) -> dict:
    """One run of the buyout. Interest is charged on each tranche's opening balance, so the model has no circular reference.
    PIK interest is added to the tranche's principal instead of being paid, and is deductible for tax like cash interest.
    Taxable losses carry forward against later profits. Free cash flow first meets scheduled amortisation; the revolver is
    repaid next from cash above the minimum balance, or drawn when cash would fall below it; the cash sweep then prepays
    tranches in the order given. Of the cash still held above the minimum, the distribution rate is paid to equity."""
    tranches, revolver, floor = base["tranches"], base["revolver"], base["min_cash"]
    balances = [t["amount"] for t in tranches]
    drawn, cash, losses, previous, years = ZERO, base["cash"], ZERO, base["ebitda"], []
    shortfall = False
    for year, growth in enumerate(growths, start=1):
        ebitda = previous * (1 + growth)
        da = ebitda * base["da_rate"]
        ebit = ebitda - da
        opening, opening_drawn = list(balances), drawn
        interest_by = [b * t["rate"] for b, t in zip(opening, tranches)]
        pik_by = [b * t["pik"] for b, t in zip(opening, tranches)]
        revolver_interest = opening_drawn * revolver["rate"]
        commitment_fee = (revolver["size"] - opening_drawn) * revolver["fee"]
        cash_interest = sum(interest_by, ZERO) + revolver_interest + commitment_fee
        pik = sum(pik_by, ZERO)
        pre_tax = ebit - cash_interest - pik
        if pre_tax < ZERO:
            losses += -pre_tax
            taxable = ZERO
        else:
            relief = min(losses, pre_tax)
            losses -= relief
            taxable = pre_tax - relief
        tax = taxable * base["tax_rate"]
        capex = ebitda * base["capex_rate"]
        working_capital = (ebitda - previous) * base["nwc_rate"]
        levered = ebitda - cash_interest - tax - capex - working_capital
        unlevered = ebitda - max(ebit, ZERO) * base["tax_rate"] - capex - working_capital
        scheduled = [min(b, t["amount"] * t["amortisation"]) for b, t in zip(opening, tranches)]
        balances = [b - s + p for b, s, p in zip(opening, scheduled, pik_by)]
        mandatory = sum(scheduled, ZERO)
        available = cash + levered - mandatory
        revolver_repaid = min(opening_drawn, max(available - floor, ZERO))
        available -= revolver_repaid
        revolver_drawn = min(max(floor - available, ZERO), revolver["size"] - opening_drawn)
        available += revolver_drawn
        drawn = opening_drawn - revolver_repaid + revolver_drawn
        if available < floor:
            shortfall = True
        # The sweep takes a share of this year's free cash left after repayments, never cash below the minimum.
        sweep_pool = max(levered - mandatory - revolver_repaid, ZERO) * base["sweep"]
        sweep_pool = min(sweep_pool, max(available - floor, ZERO))
        swept = []
        for k, b in enumerate(balances):
            paid = min(b, sweep_pool)
            balances[k] = b - paid
            sweep_pool -= paid
            swept.append(paid)
        prepaid = sum(swept, ZERO)
        cash = available - prepaid
        distribution = max(cash - floor, ZERO) * base["distribution"]
        cash -= distribution
        years.append({
            "year": year, "growth": growth, "ebitda": ebitda, "da": da, "ebit": ebit, "interest": cash_interest + pik, "cash_interest": cash_interest, "pik": pik,
            "tax": tax, "capex": capex, "working_capital": working_capital, "levered_fcf": levered, "unlevered_fcf": unlevered, "mandatory": mandatory, "prepaid": prepaid,
            "opening_debt": sum(opening, ZERO) + opening_drawn, "closing_debt": sum(balances, ZERO) + drawn, "cash": cash, "distribution": distribution,
            "revolver": {"opening": opening_drawn, "interest": revolver_interest, "fee": commitment_fee, "drawn": revolver_drawn, "repaid": revolver_repaid, "closing": drawn},
            "tranches": [{"name": t["name"], "opening": o, "interest": n, "pik": p, "repaid": s + w, "closing": c}
                         for t, o, n, p, s, w, c in zip(tranches, opening, interest_by, pik_by, scheduled, swept, balances)],
        })
        previous = ebitda
    exit_ebitda = previous
    exit_ev = exit_ebitda * exit_multiple
    net_debt = sum(balances, ZERO) + drawn - cash
    exit_equity = exit_ev - net_debt
    equity = base["equity"]
    distributions = sum((y["distribution"] for y in years), ZERO)
    # Equity cash flows: paid in at entry, distributions each year, exit equity in the last year. IRR is solved on this series.
    flows = [-equity] + [y["distribution"] for y in years]
    flows[-1] += exit_equity
    moic = (exit_equity + distributions) / equity if exit_equity > ZERO else None
    irr_value = irr(flows) if moic is not None else None
    return {"years": years, "exit_ebitda": exit_ebitda, "exit_ev": exit_ev, "net_debt": net_debt, "exit_equity": exit_equity, "distributions": distributions,
            "flows": flows, "moic": moic, "irr": irr_value, "shortfall": shortfall, "equity": equity}


def _lbo_structure(base: dict, ebitda: Decimal, entry_multiple: Decimal, scale: Decimal = ONE) -> dict | None:
    """The same deal bought at another entry multiple or with every tranche scaled. None when no sponsor equity is left."""
    tranches = [{**t, "amount": t["amount"] * scale} for t in base["tranches"]]
    price = ebitda * entry_multiple
    equity = price + price * base["fees_rate"] + base["cash"] - sum((t["amount"] for t in tranches), ZERO)
    return {**base, "tranches": tranches, "equity": equity} if equity > ZERO else None


def lbo(i: Inputs) -> dict:
    ebitda, entry = i.number("entry_ebitda"), i.number("entry_multiple")
    if ebitda <= ZERO or entry <= ZERO:
        raise ModelError("Entry EBITDA and the entry multiple must be above zero.")
    years = i.integer("holding_years", high=15)
    growth_input = i.series("ebitda_growth")
    if len(growth_input) == 1:
        growths = [growth_input[0] / HUNDRED] * years
    elif len(growth_input) == years:
        growths = [g / HUNDRED for g in growth_input]
    else:
        raise ModelError("Give one EBITDA growth rate, or one for each year held.")

    def optional_rate(row: dict, key: str) -> Decimal:
        text = str(row.get(key) or "").strip()
        return i.row_number(row, key) / HUNDRED if text else ZERO

    tranches = []
    for row in i.rows("tranches"):
        multiple = i.row_number(row, "multiple")
        rate = i.row_number(row, "rate") / HUNDRED
        pik = optional_rate(row, "pik_rate")
        amortisation = optional_rate(row, "amortisation")
        if multiple < ZERO or rate < ZERO or pik < ZERO or not ZERO <= amortisation <= ONE:
            raise ModelError(f"Check the figures on tranche {row.get('name', '')}.")
        tranches.append({"name": str(row.get("name") or f"Tranche {len(tranches) + 1}"), "multiple": multiple, "amount": ebitda * multiple, "rate": rate,
                         "pik": pik, "amortisation": amortisation})
    revolver = {"size": i.number("revolver_size", ZERO), "rate": i.rate("revolver_rate", ZERO), "fee": i.rate("revolver_fee", ZERO)}
    min_cash = i.number("minimum_cash", ZERO)
    distribution = i.rate("distribution_rate", ZERO)
    if min(revolver.values()) < ZERO or min_cash < ZERO:
        raise ModelError("The revolver and the minimum cash balance cannot be negative.")
    if not ZERO <= distribution <= ONE:
        raise ModelError("distribution_rate must be from 0 to 100.")
    fees_rate = i.rate("fees_rate", ZERO)
    price = ebitda * entry
    fee = price * fees_rate
    # The minimum cash balance is funded at closing, so it is a use of funds and comes back at exit as cash held.
    uses = price + fee + min_cash
    debt = sum((t["amount"] for t in tranches), ZERO)
    equity = uses - debt
    if equity <= ZERO:
        raise ModelError("Debt exceeds the uses, so no sponsor equity is left.")
    exit_multiple = i.number("exit_multiple")
    base = {
        "ebitda": ebitda, "tranches": tranches, "equity": equity, "cash": min_cash, "min_cash": min_cash, "revolver": revolver, "fees_rate": fees_rate,
        "da_rate": i.rate("da_rate", ZERO), "capex_rate": i.rate("capex_rate", ZERO), "nwc_rate": i.rate("nwc_rate", ZERO), "tax_rate": i.rate("tax_rate", ZERO),
        "sweep": i.rate("cash_sweep", ONE), "distribution": distribution,
    }
    case = _lbo_case(base, growths, exit_multiple)
    rows = case["years"]
    warnings = ["Interest is charged on opening balances, so the model has no circular reference, and held cash earns nothing."]
    if any(t["pik"] for t in tranches):
        warnings.append("PIK interest is added to principal instead of being paid in cash, and is treated as deductible for tax.")
    if case["shortfall"]:
        warnings.append("In at least one year free cash flow does not cover scheduled repayments and the minimum cash balance, and no undrawn revolver is left, so cash falls below the minimum: more funding would be needed.")
    if case["moic"] is None:
        warnings.append("Exit equity is not positive, so no return can be stated.")

    # Scenarios replace growth and exit multiple only; the capital structure stays as entered.
    scenarios = [{"name": "Base case", "growth": None, "exit_multiple": exit_multiple, "case": case}]
    for row in i.values.get("scenarios") or []:
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        g = i.row_number(row, "ebitda_growth") / HUNDRED
        m = i.row_number(row, "exit_multiple")
        scenarios.append({"name": name, "growth": g, "exit_multiple": m, "case": _lbo_case(base, [g] * years, m)})

    multiple_step = i.number("sensitivity_multiple_step", ONE)
    growth_step = i.rate("sensitivity_growth_step", Decimal("0.02"))
    leverage_step = i.number("sensitivity_leverage_step", HALF)
    steps = (-2, -1, 0, 1, 2)
    grid_multiples = [exit_multiple + multiple_step * n for n in steps]
    grid_shifts = [growth_step * n for n in steps]
    grid = [[_lbo_case(base, [g + s for g in growths], m)["irr"] if m > ZERO else None for s in grid_shifts] for m in grid_multiples]

    def irr_of(structure: dict | None, exit_at: Decimal, path: list[Decimal]) -> Decimal | None:
        return _lbo_case(structure, path, exit_at)["irr"] if structure is not None and exit_at > ZERO else None

    # Entry against exit multiple: the price, fees and so the equity change with the entry multiple; the debt does not.
    entry_multiples = [entry + multiple_step * n for n in steps]
    entry_exit = [[irr_of(_lbo_structure(base, ebitda, e), m, growths) if e > ZERO else None for m in grid_multiples] for e in entry_multiples]
    # Entry leverage against exit year: every tranche is scaled to the leverage shown; years past the holding period repeat its last growth rate.
    leverage = debt / ebitda
    first_year = max(1, min(years - 2, 11))
    exit_years = list(range(first_year, first_year + 5))
    path = growths + [growths[-1]] * (exit_years[-1] - years)
    leverages = [leverage + leverage_step * n for n in steps] if debt > ZERO else [leverage]
    leverage_grid = [[irr_of(_lbo_structure(base, ebitda, entry, lv / leverage) if debt > ZERO else base, exit_multiple, path[:y]) if lv >= ZERO else None for y in exit_years]
                     for lv in leverages]

    # The value bridge: exit equity less equity invested, plus distributions, split into its parts so they sum exactly.
    entry_net_debt = debt - min_cash
    growth_contribution = (case["exit_ebitda"] - ebitda) * entry
    multiple_contribution = (exit_multiple - entry) * case["exit_ebitda"]
    deleveraging = entry_net_debt - case["net_debt"]
    gain = case["exit_equity"] - equity + case["distributions"]
    cagr = (case["exit_ebitda"] / ebitda) ** (ONE / years) - 1
    flows = case["flows"]
    back = payback(flows)

    # Revenue is optional and descriptive: EBITDA drives the model, revenue shows the margin it implies.
    revenue0 = i.number("entry_revenue", ZERO)
    revenue_input = [g / HUNDRED for g in i.series("revenue_growth")] if i.values.get("revenue_growth") else []
    if revenue_input and len(revenue_input) not in (1, years):
        raise ModelError("Give one revenue growth rate, or one for each year held.")
    revenue_growths = (revenue_input * years if len(revenue_input) == 1 else revenue_input) or growths
    revenues, running = [], revenue0
    for g in revenue_growths:
        running = running * (1 + g)
        revenues.append(running if revenue0 > ZERO else None)

    # Covenants test each year end: net debt over EBITDA against a maximum, EBITDA over cash interest against a minimum.
    # Headroom is how far EBITDA could fall before the covenant breaks.
    max_leverage, min_cover = i.number("max_net_leverage", ZERO), i.number("min_interest_cover", ZERO)
    covenants = []
    for r in rows:
        net = r["closing_debt"] - r["cash"]
        actual_leverage = net / r["ebitda"] if r["ebitda"] > ZERO else None
        cover = r["ebitda"] / r["cash_interest"] if r["cash_interest"] > ZERO else None
        covenants.append({
            "year": r["year"], "net_leverage": plain(actual_leverage), "interest_cover": plain(cover),
            "leverage_headroom": percent(ONE - actual_leverage / max_leverage) if max_leverage > ZERO and actual_leverage is not None else None,
            "leverage_breach": max_leverage > ZERO and (actual_leverage > max_leverage if actual_leverage is not None else net > ZERO),
            "cover_headroom": percent(ONE - min_cover / cover) if min_cover > ZERO and cover is not None and cover > ZERO else None,
            "cover_breach": min_cover > ZERO and cover is not None and cover < min_cover,
        })
    for key, label in (("leverage_breach", "net leverage"), ("cover_breach", "interest cover")):
        breached = [str(c["year"]) for c in covenants if c[key]]
        if breached:
            warnings.append(f"The {label} covenant is breached in year {', '.join(breached)}.")

    def x(value):
        return plain(value) if value is not None else None

    peak_revolver = max((r["revolver"]["closing"] for r in rows), default=ZERO)
    summary = [
        figure("Sponsor equity", money(equity)), figure("Exit equity", money(case["exit_equity"])), figure("Money multiple", x(case["moic"]), "times"),
        figure("Sponsor IRR", percent(case["irr"]), "percent"), figure("Exit enterprise value", money(case["exit_ev"])), figure("Debt at exit", money(rows[-1]["closing_debt"])),
        figure("Entry leverage", plain(leverage), "times"), figure("Exit leverage", plain(case["net_debt"] / case["exit_ebitda"]) if case["exit_ebitda"] > ZERO else None, "times"),
        figure("Distributions to equity", money(case["distributions"])), figure("Payback", plain(back), "years"),
    ]
    if revolver["size"] > ZERO:
        summary.append(figure("Peak revolver drawn", money(peak_revolver)))
    uses_rows = [{"name": "Purchase enterprise value", "amount": money(price), "share": percent(price / uses)}, {"name": "Transaction fees", "amount": money(fee), "share": percent(fee / uses)}]
    if min_cash > ZERO:
        uses_rows.append({"name": "Cash to balance sheet", "amount": money(min_cash), "share": percent(min_cash / uses)})
    detail = {
        "entry": {"ebitda": money(ebitda), "multiple": plain(entry), "price": money(price), "fees": money(fee), "cash": money(min_cash), "uses": money(uses), "debt": money(debt),
                  "equity": money(equity), "equity_share": percent(equity / uses), "leverage": plain(leverage), "net_debt": money(entry_net_debt),
                  "revenue": money(revenue0) if revenue0 > ZERO else None, "ev_revenue": plain(price / revenue0) if revenue0 > ZERO else None},
        "uses": uses_rows,
        "sources": [{"name": t["name"], "amount": money(t["amount"]), "multiple": plain(t["multiple"]), "rate": percent(t["rate"]), "pik_rate": percent(t["pik"]),
                     "amortisation": percent(t["amortisation"]), "share": percent(t["amount"] / uses)} for t in tranches]
        + [{"name": "Sponsor equity", "amount": money(equity), "multiple": plain(equity / ebitda), "rate": None, "pik_rate": None, "amortisation": None, "share": percent(equity / uses)}],
        "revolver": {"size": money(revolver["size"]), "rate": percent(revolver["rate"]), "fee": percent(revolver["fee"]), "peak": money(peak_revolver),
                     "closing": money(rows[-1]["revolver"]["closing"])} if revolver["size"] > ZERO else None,
        "minimum_cash": money(min_cash), "distribution_rate": percent(distribution),
        "exit": {"ebitda": money(case["exit_ebitda"]), "multiple": plain(exit_multiple), "enterprise_value": money(case["exit_ev"]), "net_debt": money(case["net_debt"]),
                 "equity": money(case["exit_equity"]), "moic": x(case["moic"]), "irr": percent(case["irr"]), "years": years, "ebitda_cagr": percent(cagr),
                 "distributions": money(case["distributions"]), "total_returned": money(case["exit_equity"] + case["distributions"]), "payback": plain(back),
                 # Cash generated over the hold, and how much of the EBITDA it represents (levered FCF ÷ EBITDA, summed).
                 "total_levered_fcf": money(sum((r["levered_fcf"] for r in rows), ZERO)),
                 "fcf_conversion": percent(sum((r["levered_fcf"] for r in rows), ZERO) / sum((r["ebitda"] for r in rows), ZERO))
                 if sum((r["ebitda"] for r in rows), ZERO) > ZERO else None,
                 "revenue": money(revenues[-1]) if revenues[-1] is not None else None},
        "years": [{
            "year": r["year"], "growth": percent(r["growth"]), "ebitda": money(r["ebitda"]), "da": money(r["da"]), "ebit": money(r["ebit"]), "interest": money(r["interest"]),
            "cash_interest": money(r["cash_interest"]), "pik": money(r["pik"]),
            "tax": money(r["tax"]), "capex": money(r["capex"]), "working_capital": money(r["working_capital"]), "levered_fcf": money(r["levered_fcf"]),
            "unlevered_fcf": money(r["unlevered_fcf"]), "mandatory": money(r["mandatory"]), "prepaid": money(r["prepaid"]), "opening_debt": money(r["opening_debt"]),
            "closing_debt": money(r["closing_debt"]), "cash": money(r["cash"]), "enterprise_value": money(r["ebitda"] * exit_multiple),
            # Worked out here so no screen has to subtract or add amounts itself.
            "net_debt": money(r["closing_debt"] - r["cash"]), "debt_repaid": money(r["mandatory"] + r["prepaid"]),
            "leverage": plain((r["closing_debt"] - r["cash"]) / r["ebitda"]) if r["ebitda"] > ZERO else None,
            "distribution": money(r["distribution"]), "cash_on_cash": percent(r["distribution"] / equity),
            "revenue": money(rev), "ebitda_margin": percent(r["ebitda"] / rev) if rev else None,
            "revolver": {k: money(v) for k, v in r["revolver"].items()},
            "tranches": [{k: (v if k == "name" else money(v)) for k, v in t.items()} for t in r["tranches"]],
        } for r, rev in zip(rows, revenues)],
        "equity_flows": [money(f) for f in flows],
        "bridge": [{"label": "EBITDA growth", "value": money(growth_contribution)}, {"label": "Multiple expansion", "value": money(multiple_contribution)},
                   {"label": "Debt paydown and cash", "value": money(deleveraging)}, {"label": "Distributions", "value": money(case["distributions"])},
                   {"label": "Fees", "value": money(-fee)}],
        "gain": money(gain),
        "covenants": {"max_net_leverage": plain(max_leverage) if max_leverage > ZERO else None, "min_interest_cover": plain(min_cover) if min_cover > ZERO else None,
                      "years": covenants},
        "scenarios": [{"name": s["name"], "ebitda_cagr": percent((s["case"]["exit_ebitda"] / ebitda) ** (ONE / years) - 1), "exit_multiple": plain(s["exit_multiple"]),
                       "exit_ev": money(s["case"]["exit_ev"]), "net_debt": money(s["case"]["net_debt"]), "distributions": money(s["case"]["distributions"]),
                       "exit_equity": money(s["case"]["exit_equity"]), "irr": percent(s["case"]["irr"]), "moic": x(s["case"]["moic"])} for s in scenarios],
        "sensitivity": {"exit_multiples": [plain(m) for m in grid_multiples], "growth_shifts": [percent(s) for s in grid_shifts], "irr": [[percent(v) for v in row] for row in grid]},
        "entry_exit": {"entry_multiples": [plain(e) for e in entry_multiples], "exit_multiples": [plain(m) for m in grid_multiples], "irr": [[percent(v) for v in row] for row in entry_exit]},
        "leverage_years": {"leverages": [plain(lv) for lv in leverages], "exit_years": exit_years, "base_row": leverages.index(leverage), "base_column": exit_years.index(years),
                           "irr": [[percent(v) for v in row] for row in leverage_grid]},
    }
    tables = [
        table("Sources and uses", ["Item", "Amount"], [["Purchase price", money(price)], ["Fees", money(fee)]] + ([["Cash to balance sheet", money(min_cash)]] if min_cash > ZERO else [])
              + [["Total uses", money(uses)]] + [[t["name"], money(t["amount"])] for t in tranches] + [["Sponsor equity", money(equity)], ["Total sources", money(debt + equity)]]),
        table("Debt schedule", ["Year", "EBITDA", "Opening debt", "Cash interest", "PIK interest", "Tax", "Free cash flow", "Repaid", "Revolver", "Closing debt", "Cash held", "Distribution"],
              [[str(r["year"]), money(r["ebitda"]), money(r["opening_debt"]), money(r["cash_interest"]), money(r["pik"]), money(r["tax"]), money(r["levered_fcf"]),
                money(r["mandatory"] + r["prepaid"]), money(r["revolver"]["closing"]), money(r["closing_debt"]), money(r["cash"]), money(r["distribution"])] for r in rows]),
    ]
    out = result(summary, tables, warnings=warnings)
    out["detail"] = detail
    return out


def merger(i: Inputs) -> dict:
    income, shares, target_income = i.number("acquirer_net_income"), i.number("acquirer_shares"), i.number("target_net_income")
    offer, stock, price = i.number("offer_value"), i.rate("stock_share"), i.number("acquirer_share_price")
    debt_rate, tax, synergy = i.rate("cost_of_debt"), i.rate("tax_rate"), i.number("pre_tax_synergies", ZERO)
    # One-off costs of combining the businesses in the first year, before tax; optional, and none if not entered.
    integration = i.number("integration_costs", ZERO)
    if shares <= ZERO or price <= ZERO:
        raise ModelError("Shares and share price must be above zero.")
    issued = offer * stock / price
    borrowed = offer * (1 - stock)
    finance = borrowed * debt_rate * (1 - tax)
    combined = income + target_income + synergy * (1 - tax) - finance - integration * (1 - tax)
    before, after = income / shares, combined / (shares + issued)
    change = (after - before) / before if before else None
    needed = None if 1 - tax == ZERO else ((before * (shares + issued)) - (income + target_income - finance - integration * (1 - tax))) / (1 - tax)
    return result(
        [figure("Earnings per share before", plain(before, 4), "number"), figure("Earnings per share after", plain(after, 4), "number"), figure("Accretion or dilution", percent(change), "percent"),
         figure("New shares issued", plain(issued), "number"), figure("New debt", money(borrowed)), figure("Synergies needed to break even", money(max(needed, ZERO)))],
        [table("Combined earnings", ["Item", "Amount"], [["Acquirer net income", money(income)], ["Target net income", money(target_income)], ["After-tax synergies", money(synergy * (1 - tax))], ["After-tax financing cost", money(-finance)], ["After-tax integration costs", money(-integration * (1 - tax))], ["Combined net income", money(combined)]])],
    )


def sotp(i: Inputs) -> dict:
    rows = i.rows("segments")
    net_debt, shares = i.number("net_debt", ZERO), i.number("shares_outstanding", ZERO)
    lines, total = [], ZERO
    for row in rows:
        metric, multiple = i.row_number(row, "metric"), i.row_number(row, "multiple")
        value = metric * multiple
        total += value
        lines.append([str(row.get("name", "")), money(metric), plain(multiple), money(value)])
    equity = total - net_debt
    summary = [figure("Enterprise value", money(total)), figure("Equity value", money(equity))]
    if shares > ZERO:
        summary.append(figure("Value per share", money(equity / shares)))
    out = result(summary, [table("Segments", ["Segment", "Metric", "Multiple", "Value"], lines)], equity, equity)
    out["valuation"] = valuation(total, equity, equity, equity, net_debt)
    return out


def equity_value(i: Inputs) -> dict:
    dividend, growth, cost = i.number("next_dividend"), i.rate("dividend_growth"), i.rate("cost_of_equity")
    earnings, multiple = i.number("earnings_per_share", ZERO), i.number("target_pe", ZERO)
    if cost <= growth:
        raise ModelError("Cost of equity must exceed dividend growth.")
    gordon = dividend / (cost - growth)
    earnings_value = earnings * multiple
    summary = [figure("Dividend discount value per share", money(gordon))]
    low, high = gordon, gordon
    if earnings_value > ZERO:
        summary.append(figure("Earnings multiple value per share", money(earnings_value)))
        low, high = min(gordon, earnings_value), max(gordon, earnings_value)
    if earnings > ZERO:
        summary.append(figure("Dividend payout ratio", percent(dividend / earnings), "percent"))
    return result(summary, low=low, high=high)


def _stdev(values: list[Decimal], mean: Decimal) -> Decimal:
    return (sum(((v - mean) ** 2 for v in values), ZERO) / (len(values) - 1)).sqrt()


def portfolio(i: Inputs) -> dict:
    returns, benchmark = i.series("portfolio_returns"), i.series("benchmark_returns")
    if len(returns) < 2 or len(returns) != len(benchmark):
        raise ModelError("Enter at least two returns, with the same number for the portfolio and the benchmark.")
    rf = i.number("risk_free_return", ZERO)
    n = len(returns)
    mean, market = sum(returns, ZERO) / n, sum(benchmark, ZERO) / n
    deviation = _stdev(returns, mean)
    covariance = sum(((r - mean) * (b - market) for r, b in zip(returns, benchmark)), ZERO) / (n - 1)
    variance = sum(((b - market) ** 2 for b in benchmark), ZERO) / (n - 1)
    beta = covariance / variance if variance else None
    downside = (sum((min(r - rf, ZERO) ** 2 for r in returns), ZERO) / n).sqrt()
    excess = mean - rf
    rows = []
    allocation = i.values.get("holdings")
    tables = []
    if isinstance(allocation, list) and allocation:
        values = [i.row_number(row, "value") for row in allocation]
        total = sum(values, ZERO)
        if total > ZERO:
            rows = [[str(row.get("name", "")), money(v), percent(v / total)] for row, v in zip(allocation, values)]
            tables.append(table("Allocation", ["Holding", "Value", "Weight %"], rows))
    return result(
        [figure("Mean return", plain(mean, 4), "percent"), figure("Standard deviation", plain(deviation, 4), "percent"), figure("Beta", plain(beta, 4), "number"),
         figure("Jensen's alpha", None if beta is None else plain(mean - (rf + beta * (market - rf)), 4), "percent"), figure("Sharpe ratio", plain(excess / deviation, 4) if deviation else None, "number"),
         figure("Sortino ratio", plain(excess / downside, 4) if downside else None, "number"), figure("Treynor ratio", plain(excess / beta, 4) if beta else None, "number")],
        tables,
    )


def _project(p: dict, growths: list[Decimal], opex: Decimal) -> list[dict]:
    """One run of the integrated model. Interest is on opening debt, tax losses carry forward, working capital follows
    the days given (receivables on revenue, inventory and payables on cost of sales), and cash takes whatever is left."""
    days = Decimal(365)
    revenue, cash, ppe, debt = p["revenue"], p["cash"], p["ppe"], p["debt"]
    ar, inv, ap = p["ar"], p["inv"], p["ap"]
    equity = cash + ppe + ar + inv - ap - debt
    losses, out = ZERO, []
    for growth in growths:
        revenue *= 1 + growth
        cost = revenue * p["cogs"]
        operating = revenue * opex
        charge = ppe * p["depreciation"]
        finance = debt * p["interest"]
        before_tax = revenue - cost - operating - charge - finance
        if before_tax < ZERO:
            losses += -before_tax
            taxable = ZERO
        else:
            relief = min(losses, before_tax)
            losses -= relief
            taxable = before_tax - relief
        tax_charge = taxable * p["tax"]
        income = before_tax - tax_charge
        new_ar, new_inv, new_ap = revenue * p["ar_days"] / days, cost * p["inv_days"] / days, cost * p["ap_days"] / days
        operations = income + charge - (new_ar - ar) - (new_inv - inv) + (new_ap - ap)
        spend = revenue * p["capex"]
        paid = min(p["repay"], debt)
        dividend = max(income, ZERO) * p["payout"]
        opening_cash = cash
        cash += operations - spend - paid - dividend
        ppe += spend - charge
        # The direct-method view of the same cash: receipts less each kind of payment, which reconciles to the change in cash.
        receipts = revenue - (new_ar - ar)
        suppliers = cost + (new_inv - inv) - (new_ap - ap)
        ar, inv, ap = new_ar, new_inv, new_ap
        debt -= paid
        equity += income - dividend
        out.append({
            "revenue": revenue, "cogs": cost, "gross_profit": revenue - cost, "opex": operating, "ebitda": revenue - cost - operating, "depreciation": charge,
            "ebit": revenue - cost - operating - charge, "interest": finance, "pre_tax": before_tax, "tax": tax_charge, "net_income": income,
            "operating_cf": operations, "investing_cf": -spend, "financing_cf": -paid - dividend, "net_cf": operations - spend - paid - dividend,
            "capex": spend, "free_cash_flow": operations - spend, "debt_repaid": paid, "dividends": dividend, "receipts": receipts, "paid_suppliers": suppliers,
            "paid_operating": operating, "paid_interest": finance, "paid_tax": tax_charge, "opening_cash": opening_cash, "closing_cash": cash,
            "fixed_assets": ppe, "receivables": ar, "inventory": inv, "payables": ap, "debt": debt, "equity": equity,
            "check": cash + ppe + ar + inv - (ap + debt + equity), "losses_carried": losses,
        })
    return out


def projection(i: Inputs) -> dict:
    years = i.integer("years", high=15)
    growth_input = i.series("revenue_growth")
    if len(growth_input) == 1:
        growths = [growth_input[0] / HUNDRED] * years
    elif len(growth_input) == years:
        growths = [g / HUNDRED for g in growth_input]
    else:
        raise ModelError("Give one revenue growth rate, or one for each year.")
    p = {
        "revenue": i.number("base_revenue"), "cogs": i.rate("cost_of_sales_rate"), "tax": i.rate("tax_rate"), "capex": i.rate("capex_rate"),
        "depreciation": i.rate("depreciation_rate"), "interest": i.rate("interest_rate"), "payout": i.rate("dividend_payout", ZERO),
        "ar_days": i.number("receivable_days"), "inv_days": i.number("inventory_days"), "ap_days": i.number("payable_days"),
        "cash": i.number("opening_cash"), "ppe": i.number("opening_fixed_assets"), "debt": i.number("opening_debt"), "repay": i.number("annual_debt_repayment", ZERO),
        "ar": i.number("opening_receivables"), "inv": i.number("opening_inventory"), "ap": i.number("opening_payables"),
    }
    opex = i.rate("operating_cost_rate")
    shares = i.number("shares_outstanding", ZERO)
    first = i.integer("first_year", default=0, low=0, high=9999)
    label = (lambda n: f"FY{first + n - 1}") if first else (lambda n: f"Year {n}")
    rows = _project(p, growths, opex)
    balanced = all(abs(r["check"]) < Decimal("0.01") for r in rows)
    last, base = rows[-1], p["revenue"]
    peak = max(rows, key=lambda r: r["closing_cash"])
    low = min(rows, key=lambda r: r["closing_cash"])

    def margin(part: Decimal, whole: Decimal) -> str | None:
        return percent(part / whole) if whole else None

    def cagr(end: Decimal, start: Decimal) -> str | None:
        return percent((end / start) ** (ONE / years) - 1) if start > ZERO and end > ZERO else None

    mix = []
    for row in i.values.get("revenue_mix") or []:
        name = str(row.get("name") or "").strip()
        if name:
            mix.append((name, i.row_number(row, "share") / HUNDRED))
    if mix and sum((s for _, s in mix), ZERO) != ONE:
        raise ModelError("The revenue mix shares must add to 100.")
    scenarios = [("Base case", growths, opex)]
    for row in i.values.get("scenarios") or []:
        name = str(row.get("name") or "").strip()
        if name:
            cost_text = str(row.get("operating_cost_rate") or "").strip()
            scenarios.append((name, [i.row_number(row, "revenue_growth") / HUNDRED] * years, Decimal(cost_text) / HUNDRED if cost_text else opex))
    scenario_rows = []
    for name, g, o in scenarios:
        run_rows = rows if name == "Base case" else _project(p, g, o)
        end = run_rows[-1]
        scenario_rows.append({"name": name, "revenue_cagr": cagr(end["revenue"], base), "final_revenue": money(end["revenue"]), "final_net_income": money(end["net_income"]),
                              "closing_cash": money(end["closing_cash"]), "net_cash_flow": money(sum((r["net_cf"] for r in run_rows), ZERO)),
                              "cash": [money(r["closing_cash"]) for r in run_rows]})

    total = lambda key: sum((r[key] for r in rows), ZERO)
    inflows = total("receipts")
    outflows = sum((total(k) for k in ("paid_suppliers", "paid_operating", "paid_interest", "paid_tax", "capex", "debt_repaid", "dividends")), ZERO)
    detail = {
        "years": [{
            "label": label(n), **{k: money(v) for k, v in r.items()},
            "gross_margin": margin(r["gross_profit"], r["revenue"]), "ebitda_margin": margin(r["ebitda"], r["revenue"]), "net_margin": margin(r["net_income"], r["revenue"]),
            "eps": plain(r["net_income"] / shares, 4) if shares > ZERO else None,
            "total_expenses": money(r["revenue"] - r["net_income"]),
            "inflows": money(r["receipts"]),
            "outflows": money(r["paid_suppliers"] + r["paid_operating"] + r["paid_interest"] + r["paid_tax"] + r["capex"] + r["debt_repaid"] + r["dividends"]),
        } for n, r in enumerate(rows, start=1)],
        "base": {"revenue": money(base), "cash": money(p["cash"]), "label": label(0) if first else "Base year"},
        "growth": {key: cagr(last[key], rows[0][key]) if years > 1 else None for key in ("revenue", "net_income", "operating_cf", "ebitda")} | {"revenue_from_base": cagr(last["revenue"], base)},
        "change_vs_first": {key: margin(last[key] - rows[0][key], abs(rows[0][key])) for key in ("revenue", "net_income", "operating_cf", "closing_cash")},
        "totals": {"inflows": money(inflows), "outflows": money(outflows), "net": money(inflows - outflows), "operating": money(total("operating_cf")),
                   "investing": money(total("investing_cf")), "financing": money(total("financing_cf"))},
        "cash_growth": margin(last["closing_cash"] - p["cash"], abs(p["cash"])),
        # Percentage points between the first and last EBITDA margins; none when either year has no revenue.
        "ebitda_margin_change_pp": plain((last["ebitda"] / last["revenue"] - rows[0]["ebitda"] / rows[0]["revenue"]) * HUNDRED)
            if last["revenue"] != ZERO and rows[0]["revenue"] != ZERO else None,
        "peak_cash": {"value": money(peak["closing_cash"]), "label": label(rows.index(peak) + 1)},
        "lowest_cash": {"value": money(low["closing_cash"]), "label": label(rows.index(low) + 1)},
        "mix": [{"name": n, "share": percent(s), "revenue": money(last["revenue"] * s)} for n, s in mix],
        "scenarios": scenario_rows, "balanced": balanced,
        "assumptions": {"cost_of_sales_rate": percent(p["cogs"]), "operating_cost_rate": percent(opex), "tax_rate": percent(p["tax"]), "capex_rate": percent(p["capex"]),
                        "depreciation_rate": percent(p["depreciation"]), "interest_rate": percent(p["interest"]), "receivable_days": plain(p["ar_days"]),
                        "inventory_days": plain(p["inv_days"]), "payable_days": plain(p["ap_days"]), "growth": [percent(g) for g in growths]},
    }
    warnings = [] if balanced else ["The projected balance sheet does not balance."]
    if low["closing_cash"] < ZERO:
        warnings.append(f"Projected cash goes negative in {label(rows.index(low) + 1)}, so this plan needs funding.")
    if last["losses_carried"] > ZERO:
        warnings.append("Tax losses remain unused at the end of the projection.")
    summary = [figure("Final-year revenue", money(last["revenue"])), figure("Final-year net income", money(last["net_income"])), figure("Closing cash", money(last["closing_cash"])),
               figure("Balance check", "Balanced" if balanced else "Out of balance", "text")]
    pl = [[label(n), money(r["revenue"]), money(r["gross_profit"]), money(r["ebitda"]), money(r["net_income"])] for n, r in enumerate(rows, start=1)]
    bs = [[label(n), money(r["closing_cash"]), money(r["fixed_assets"]), money(r["receivables"] + r["inventory"]), money(r["payables"]), money(r["debt"]), money(r["equity"]), money(r["check"])]
          for n, r in enumerate(rows, start=1)]
    cf = [[label(n), money(r["operating_cf"]), money(r["investing_cf"]), money(r["financing_cf"]), money(r["net_cf"])] for n, r in enumerate(rows, start=1)]
    out = result(summary, [table("Income statement", ["Period", "Revenue", "Gross profit", "EBITDA", "Net income"], pl),
                           table("Balance sheet", ["Period", "Cash", "Fixed assets", "Receivables and inventory", "Payables", "Debt", "Equity", "Check"], bs),
                           table("Cash flow", ["Period", "Operating", "Investing", "Financing", "Net"], cf)], warnings=warnings)
    out["detail"] = detail
    return out


def earnout(i: Inputs) -> dict:
    target, rate, multiple, cap = i.series("forecast_metric"), i.rate("discount_rate"), i.number("payout_rate"), i.number("cap", ZERO)
    threshold = i.number("threshold")
    rows, total, present = [], ZERO, ZERO
    for year, value in enumerate(target, start=1):
        earned = max(value - threshold, ZERO) * multiple / HUNDRED
        if cap > ZERO:
            earned = min(earned, max(cap - total, ZERO))
        total += earned
        pv = earned / (1 + rate) ** year
        present += pv
        rows.append([str(year), money(value), money(earned), money(pv)])
    return result([figure("Total earnout", money(total)), figure("Present value", money(present))], [table("Earnout by year", ["Year", "Metric", "Earned", "Present value"], rows)])


def purchase_price(i: Inputs) -> dict:
    consideration, liabilities = i.number("consideration"), i.number("liabilities_assumed", ZERO)
    rows = i.rows("assets")
    lines, assets = [], ZERO
    for row in rows:
        value = i.row_number(row, "fair_value")
        assets += value
        lines.append([str(row.get("name", "")), money(value)])
    net = assets - liabilities
    goodwill = consideration - net
    return result(
        [figure("Net identifiable assets", money(net)), figure("Goodwill" if goodwill >= ZERO else "Bargain purchase gain", money(abs(goodwill)))],
        [table("Purchase price allocation", ["Asset", "Fair value"], lines + [["Liabilities assumed", money(-liabilities)], ["Consideration", money(consideration)]])],
    )


Z_SCORES = {Decimal(90): Decimal("1.2816"), Decimal(95): Decimal("1.6449"), Decimal(99): Decimal("2.3263")}


def value_at_risk(i: Inputs) -> dict:
    """Both methods read only the return series supplied. Historical takes the observed quantile, parametric assumes normal returns."""
    returns, position, confidence = i.series("returns"), i.number("position_value"), i.number("confidence")
    if len(returns) < 2:
        raise ModelError("Enter at least two returns.")
    if confidence not in Z_SCORES:
        raise ModelError("Confidence must be 90, 95 or 99.")
    ordered = sorted(returns)
    index = int((1 - confidence / HUNDRED) * len(ordered))
    historical = max(-ordered[index] / HUNDRED * position, ZERO)
    mean = sum(returns, ZERO) / len(returns)
    deviation = _stdev(returns, mean)
    parametric = max((Z_SCORES[confidence] * deviation - mean) / HUNDRED * position, ZERO)
    tail = ordered[: index + 1]
    expected_shortfall = max(-(sum(tail, ZERO) / len(tail)) / HUNDRED * position, ZERO)
    return result(
        [figure("Historical value at risk", money(historical)), figure("Parametric value at risk", money(parametric)), figure("Expected shortfall", money(expected_shortfall)),
         figure("Mean return", plain(mean, 4), "percent"), figure("Standard deviation", plain(deviation, 4), "percent"), figure("Observations", str(len(returns)), "number")],
        warnings=["Modelled from the returns entered here for one period ahead. No market data feed is connected."],
    )


def cap_structure(i: Inputs) -> dict:
    """Hamada beta unlevering/relevering & optimal WACC capital structure curve (C02)."""
    debt = i.number("total_debt")
    book_eq = i.number("book_equity")
    mkt_eq = i.number("market_equity")
    rf = i.rate("risk_free_rate")
    beta_l = i.number("levered_beta")
    erp = i.rate("equity_risk_premium")
    size_prem = i.rate("size_premium", ZERO)
    tax = i.rate("tax_rate")
    if book_eq <= ZERO or mkt_eq <= ZERO or (debt + mkt_eq) <= ZERO:
        raise ModelError("Book equity, market equity and total capital must be positive.")

    mkt_dv = debt / (debt + mkt_eq)
    mkt_de = debt / mkt_eq
    book_dv = debt / (debt + book_eq)
    book_de = debt / book_eq
    beta_u = beta_l / (ONE + (ONE - tax) * mkt_de)

    raw_sched = i.values.get("kd_schedule")
    if isinstance(raw_sched, list) and raw_sched:
        schedule = [(i.row_number(r, "debt_pct"), i.row_number(r, "kd") / HUNDRED) for r in raw_sched]
    else:
        schedule = [
            (Decimal(0), Decimal("0.04")),
            (Decimal(10), Decimal("0.045")),
            (Decimal(20), Decimal("0.05")),
            (Decimal(30), Decimal("0.0575")),
            (Decimal(40), Decimal("0.07")),
            (Decimal(50), Decimal("0.085")),
            (Decimal(60), Decimal("0.105")),
        ]

    curve_rows: list[list[str | None]] = []
    min_wacc: Decimal | None = None
    optimal_dv = ZERO
    for w_pct, kd in schedule:
        wd = w_pct / HUNDRED
        de = wd / (ONE - wd) if wd < ONE else ZERO
        bl = beta_u * (ONE + (ONE - tax) * de)
        ke = rf + bl * erp + size_prem
        w_pt = (ONE - wd) * ke + wd * kd * (ONE - tax)
        if min_wacc is None or w_pt < min_wacc:
            min_wacc = w_pt
            optimal_dv = wd
        curve_rows.append([percent(wd), plain(de, 4), plain(bl, 4), percent(ke), percent(kd), percent(w_pt)])

    rec = "Room to add leverage" if optimal_dv > mkt_dv else ("Reduce leverage" if optimal_dv < mkt_dv else "At optimal leverage")
    return result(
        [
            figure("Book Debt / Equity", plain(book_de, 4), "multiple"),
            figure("Book Debt / Capital", percent(book_dv), "percent"),
            figure("Market Debt / Equity", plain(mkt_de, 4), "multiple"),
            figure("Market Debt / Capital", percent(mkt_dv), "percent"),
            figure("Unlevered beta (βU)", plain(beta_u, 4), "multiple"),
            figure("Optimal Debt / Capital", percent(optimal_dv), "percent"),
            figure("Minimum WACC", percent(min_wacc), "percent"),
            figure("Recommendation", rec, "text"),
        ],
        [table("Capital structure WACC curve", ["Debt / Capital %", "D/E (x)", "Levered β", "Cost of equity", "Pre-tax Kd", "WACC"], curve_rows)],
    )


def debt_financing(i: Inputs) -> dict:
    """Debt capacity headroom & Debt-vs-Equity EBIT-EPS indifference analysis (C05)."""
    ebitda = i.number("ebitda")
    cur_debt = i.number("total_debt")
    max_mult = i.number("max_debt_ebitda")
    new_cap = i.number("new_capital_needed")
    new_kd = i.rate("new_debt_rate")
    issue_price = i.number("equity_issue_price")
    existing_ebit = i.number("existing_ebit")
    roic_new = i.rate("return_on_new_capital")
    existing_int = i.number("existing_interest")
    existing_shares = i.number("existing_shares")
    tax = i.rate("tax_rate")
    if issue_price <= ZERO or existing_shares <= ZERO:
        raise ModelError("Equity issue price and existing shares must be positive.")

    capacity = max_mult * ebitda
    headroom = capacity - cur_debt
    expected_ebit = existing_ebit + roic_new * new_cap
    int_debt = existing_int + new_cap * new_kd
    new_shares = new_cap / issue_price
    shares_equity = existing_shares + new_shares
    eps_debt = (expected_ebit - int_debt) * (ONE - tax) / existing_shares
    eps_equity = (expected_ebit - existing_int) * (ONE - tax) / shares_equity
    indiff_ebit = (int_debt * shares_equity - existing_int * existing_shares) / (shares_equity - existing_shares)
    pref = "Debt" if eps_debt >= eps_equity else "Equity"

    grid_rows: list[list[str | None]] = []
    # EBIT levels as percentages of expected EBIT, from the platform setting ebit_eps_grid_steps; none, no grid.
    for mult in (Decimal(str(s).strip()) / HUNDRED for s in (i.values.get("ebit_grid_steps") or []) if str(s).strip()):
        ebit_pt = expected_ebit * mult
        ed = (ebit_pt - int_debt) * (ONE - tax) / existing_shares
        ee = (ebit_pt - existing_int) * (ONE - tax) / shares_equity
        grid_rows.append([money(ebit_pt), plain(ed, 4), plain(ee, 4)])

    return result(
        [
            figure("Debt capacity", money(capacity)),
            figure("Incremental debt headroom", money(headroom)),
            figure("Expected EBIT", money(expected_ebit)),
            figure("EPS — Debt option", plain(eps_debt, 4), "multiple"),
            figure("EPS — Equity option", plain(eps_equity, 4), "multiple"),
            figure("Indifference EBIT", money(indiff_ebit)),
            figure("Preferred option", pref, "text"),
        ],
        [table("EBIT-EPS indifference schedule", ["EBIT", "EPS (Debt)", "EPS (Equity)"], grid_rows)],
    )


def eva_analysis(i: Inputs) -> dict:
    """Economic Value Added (EVA), ROIC vs WACC spread & Market Value Added (C06)."""
    # NOPAT and invested capital may be entered directly; otherwise they are built from EBIT and tax, and from debt,
    # equity, cash and short-term investments. Nothing missing is taken as zero.
    given = lambda key: i._text(key) is not None
    nopat = i.number("nopat") if given("nopat") else i.number("ebit") * (ONE - i.rate("tax_rate"))
    book_eq = i.number("book_equity") if given("book_equity") else None
    if given("invested_capital"):
        invested = i.number("invested_capital")
    else:
        if book_eq is None:
            raise ModelError("book_equity is required unless invested_capital is entered.")
        invested = i.number("total_debt") + book_eq - i.number("cash") - i.number("short_term_investments", ZERO)
    wacc_rate = i.rate("wacc")
    ni = i.number("net_income") if given("net_income") else None
    ta = i.number("total_assets") if given("total_assets") else None
    mcap = i.number("market_cap") if given("market_cap") else None
    if invested <= ZERO:
        raise ModelError("Invested capital (Debt + Equity - Cash - STI) must be positive.")
    roic = nopat / invested
    cap_charge = wacc_rate * invested
    eva = nopat - cap_charge
    spread = roic - wacc_rate
    roe = ni / book_eq if ni is not None and book_eq is not None and book_eq > ZERO else None
    roa = ni / ta if ni is not None and ta is not None and ta > ZERO else None
    mva = mcap - book_eq if mcap is not None and book_eq is not None and mcap > ZERO else None
    return result([
        figure("NOPAT", money(nopat)),
        figure("Invested capital", money(invested)),
        figure("ROIC", percent(roic), "percent"),
        figure("Capital charge (WACC × IC)", money(cap_charge)),
        figure("Economic value added (EVA)", money(eva)),
        figure("Economic spread (ROIC − WACC)", percent(spread), "percent"),
        figure("Return on equity", percent(roe), "percent"),
        figure("Return on assets", percent(roa), "percent"),
        figure("Market value added (MVA)", money(mva)),
    ])


MODELS = {
    "VAR": value_at_risk, "CAPITAL_BUDGET": capital_budget, "WACC": wacc, "DCF": dcf, "PEERS": peer_multiples, "LBO": lbo, "MERGER": merger, "SOTP": sotp, "EQUITY": equity_value,
    "PORTFOLIO": portfolio, "PROJECTION": projection, "EARNOUT": earnout, "PPA": purchase_price,
    "CAPITAL_STRUCTURE": cap_structure, "DEBT_FINANCING": debt_financing, "EVA": eva_analysis,
}


class ModelRequest(BaseModel):
    engine: str
    assumptions: dict[str, Any]


class BlendMethod(BaseModel):
    key: str
    enterprise_value: Decimal
    equity_value: Decimal
    low: Decimal
    high: Decimal
    bridge: Decimal
    weight: Decimal | None = None


class BlendRequest(BaseModel):
    methods: list[BlendMethod]
    offer: Decimal | None = None
    # The target's own figures, such as EBITDA and revenue, to state the blended value as multiples of them.
    metrics: dict[str, Decimal] = {}
    shares: Decimal | None = None
    # Median EV / EBITDA of the comparable companies, to state the blend against it.
    peer_ebitda_median: Decimal | None = None


@router.post("/v1/corporate/blend")
def blend(req: BlendRequest) -> dict:
    """Weighted average of the methods' values. With no weights set every method counts equally; once any weight is set
    they must add to 100. Ranges blend the same way, as enterprise value (equity range plus each method's own bridge)."""
    if not req.methods:
        return {"valid": False, "message": "No valuation has been saved yet."}
    given = [m.weight for m in req.methods if m.weight is not None]
    if given:
        weights = [(m.weight or ZERO) / HUNDRED for m in req.methods]
        if sum(weights, ZERO) != ONE:
            return {"valid": False, "message": f"The weights add to {format(sum(weights, ZERO) * HUNDRED, 'f')}%, not 100%."}
    else:
        weights = [ONE / len(req.methods)] * len(req.methods)
    blended = {
        "enterprise_value": sum((w * m.enterprise_value for w, m in zip(weights, req.methods)), ZERO),
        "equity_value": sum((w * m.equity_value for w, m in zip(weights, req.methods)), ZERO),
        "low": sum((w * (m.low + m.bridge) for w, m in zip(weights, req.methods)), ZERO),
        "high": sum((w * (m.high + m.bridge) for w, m in zip(weights, req.methods)), ZERO),
    }
    offer = None
    if req.offer is not None and req.offer > ZERO:
        position = "BELOW" if req.offer < blended["low"] else "ABOVE" if req.offer > blended["high"] else "WITHIN"
        offer = {"value": money(req.offer), "position": position,
                 "premium": percent(req.offer / blended["enterprise_value"] - 1) if blended["enterprise_value"] else None}
    evs = [m.enterprise_value for m in req.methods]
    return {
        "valid": True, "equal_weights": not given,
        "methods": [{"key": m.key, "weight": percent(w), "enterprise_value": money(m.enterprise_value), "equity_value": money(m.equity_value),
                     "low": money(m.low + m.bridge), "high": money(m.high + m.bridge), "weighted_enterprise_value": money(w * m.enterprise_value)}
                    for w, m in zip(weights, req.methods)],
        # bridge: what separates the blended enterprise value from the blended equity value (net debt and other claims).
        "blended": {k: money(v) for k, v in blended.items()} | {"bridge": money(blended["enterprise_value"] - blended["equity_value"])},
        "spread": {"lowest": money(min(evs)), "highest": money(max(evs)),
                   "low_pct": percent(blended["low"] / blended["enterprise_value"] - 1) if blended["enterprise_value"] else None,
                   "high_pct": percent(blended["high"] / blended["enterprise_value"] - 1) if blended["enterprise_value"] else None},
        "offer": offer,
        "implied_multiples": {k: plain(blended["enterprise_value"] / v) for k, v in req.metrics.items() if v > ZERO},
        "per_share": money(blended["equity_value"] / req.shares) if req.shares and req.shares > ZERO else None,
        "vs_peer_ebitda_median": percent(blended["enterprise_value"] / req.metrics["ebitda"] / req.peer_ebitda_median - 1)
            if req.peer_ebitda_median and req.peer_ebitda_median > ZERO and req.metrics.get("ebitda", ZERO) > ZERO else None,
    }


class BootstrapRequest(BaseModel):
    # Ledger measures for the range (None when the ledger cannot give one) and the company's capital-market
    # assumptions (fractions: 0.04 is 4%). forecast_years comes from the platform setting dcf_bootstrap_years.
    measures: dict[str, Decimal | None]
    assumptions: dict[str, Decimal | None]
    forecast_years: int


@router.post("/v1/corporate/bootstrap")
def bootstrap(req: BootstrapRequest) -> dict:
    """Assumptions for the WACC, capital structure, EVA and DCF models, drawn from the ledger and the company's own
    capital-market assumptions. A model whose inputs are missing is skipped with the reason; nothing is set to zero
    in place of a missing figure, and the WACC used downstream is the WACC model's own result."""
    m, a = req.measures, req.assumptions
    models: list[dict] = []
    skipped: list[dict] = []

    def missing(source: dict, keys: tuple[str, ...]) -> list[str]:
        return [k for k in keys if source.get(k) is None]

    def skip(kind: str, reason: str) -> None:
        skipped.append({"kind": kind, "reason": reason})

    debt, cash, sti = m.get("total_debt"), m.get("cash"), m.get("short_term_investments")
    pbt, tax, interest = m.get("profit_before_tax"), m.get("tax"), m.get("finance_cost")
    market_cap = a["share_price"] * a["shares_outstanding"] if a.get("share_price") is not None and a.get("shares_outstanding") is not None else None
    tax_pct = tax / pbt * HUNDRED if pbt is not None and tax is not None and pbt > ZERO else None
    # With no debt its cost does not enter the WACC; with debt but no finance cost the cost is unknown.
    debt_cost_pct = None if debt is None else ZERO if debt == ZERO else (interest / debt * HUNDRED if interest is not None else None)
    rf = a["risk_free_rate"] * HUNDRED if a.get("risk_free_rate") is not None else None
    erp = a["equity_risk_premium"] * HUNDRED if a.get("equity_risk_premium") is not None else None

    wacc_value = None
    wacc_in = {"risk_free_rate": rf, "beta": a.get("equity_beta"), "equity_risk_premium": erp, "pre_tax_cost_of_debt": debt_cost_pct,
               "tax_rate": tax_pct if debt else (tax_pct if tax_pct is not None else ZERO), "equity_value": market_cap, "debt_value": debt}
    gaps = [k for k, v in wacc_in.items() if v is None]
    if gaps:
        skip("wacc", "Missing: " + ", ".join(gaps) + ".")
    else:
        plain_in = {k: format(v, "f") for k, v in wacc_in.items()}
        try:
            out = wacc(Inputs(plain_in))
            wacc_value = Decimal(next(f["value"] for f in out["summary"] if f["label"] == "WACC"))
            models.append({"kind": "wacc", "assumptions": plain_in})
        except ModelError as e:
            skip("wacc", str(e))

    book_eq = m.get("total_equity")
    if None in (debt, book_eq, market_cap, rf, a.get("equity_beta"), erp, tax_pct):
        skip("capital-structure", "Needs debt, book equity, market capitalisation, the CAPM inputs and a tax rate (profit before tax above zero).")
    elif book_eq <= ZERO or market_cap <= ZERO:
        skip("capital-structure", "Book equity and market capitalisation must be above zero.")
    else:
        models.append({"kind": "capital-structure", "assumptions": {k: format(v, "f") for k, v in {
            "total_debt": debt, "book_equity": book_eq, "market_equity": market_cap, "risk_free_rate": rf,
            "levered_beta": a["equity_beta"], "equity_risk_premium": erp, "tax_rate": tax_pct}.items()}})

    eva_in = {"ebit": m.get("ebit"), "tax_rate": tax_pct, "total_debt": debt, "book_equity": book_eq, "cash": cash, "short_term_investments": sti,
              "wacc": wacc_value, "net_income": m.get("net_income"), "total_assets": m.get("total_assets"), "market_cap": market_cap}
    gaps = [k for k, v in eva_in.items() if v is None]
    if gaps:
        skip("eva", "Missing: " + ", ".join(gaps) + ".")
    elif debt + book_eq - cash - sti <= ZERO:
        skip("eva", "Invested capital (debt plus equity less cash) is not above zero.")
    else:
        models.append({"kind": "eva", "assumptions": {k: format(v, "f") for k, v in eva_in.items()}})

    keys = ("revenue", "cogs", "opex", "depreciation", "receivables", "inventory", "payables")
    gaps = missing(m, keys) + missing(a, ("revenue_growth_y1", "capex_pct_revenue", "terminal_growth_rate"))
    if gaps or wacc_value is None or tax_pct is None:
        skip("dcf", "Missing: " + ", ".join(gaps + (["WACC"] if wacc_value is None else []) + (["tax rate"] if tax_pct is None else [])) + ".")
    elif m["revenue"] <= ZERO:
        skip("dcf", "Revenue must be above zero.")
    elif wacc_value <= a["terminal_growth_rate"] * HUNDRED:
        skip("dcf", "WACC must exceed the terminal growth rate.")
    else:
        rev = m["revenue"]
        margin = (rev - m["cogs"] - m["opex"]) / rev
        da_share, nwc_share = m["depreciation"] / rev, (m["receivables"] + m["inventory"] - m["payables"]) / rev
        g1, fade, term = a["revenue_growth_y1"], a.get("growth_fade_pp") or ZERO, a["terminal_growth_rate"]
        capex_share, tax_rate = a["capex_pct_revenue"], tax_pct / HUNDRED
        flows, prev_rev, prev_g = [], rev, g1
        for year in range(1, req.forecast_years + 1):
            g = g1 if year == 1 else max(term, prev_g - fade)
            r = prev_rev * (ONE + g)
            ebit = r * margin - r * da_share
            flows.append(ebit * (ONE - tax_rate) + r * da_share - r * capex_share - (r - prev_rev) * nwc_share)
            prev_rev, prev_g = r, g
        net_debt = debt - cash - sti if None not in (debt, cash, sti) else None
        if net_debt is None or a.get("shares_outstanding") is None:
            skip("dcf", "Needs debt, cash and shares outstanding.")
        else:
            models.append({"kind": "dcf", "assumptions": {
                "wacc": format(wacc_value, "f"), "terminal_method": "PERPETUITY", "terminal_growth": format(term * HUNDRED, "f"),
                "net_debt": format(net_debt, "f"), "shares_outstanding": format(a["shares_outstanding"], "f"),
                "free_cash_flows": ", ".join(to_storage(f) for f in flows)}})
    return {"models": models, "skipped": skipped}


class HistoryYear(BaseModel):
    label: str
    # Twelve-month ledger measures ending at this year's last month (revenue, cogs, opex, cash, receivables, ...).
    measures: dict[str, Decimal | None]


class ProjectionHistoryRequest(BaseModel):
    # Completed financial years, oldest first; each is twelve posted months.
    years: list[HistoryYear]
    # Company assumptions as stored (fractions): dividend_payout_ratio, shares_outstanding.
    assumptions: dict[str, Decimal | None]
    forecast_years: int
    # How many of the most recent years the cost, tax and capital-spending ratios are averaged over.
    rate_window: int
    # The first forecast financial year's label number (2027 for FY2027), when the base is a year end.
    first_year: int | None = None


@router.post("/v1/corporate/projection-from-history")
def projection_from_history(req: ProjectionHistoryRequest) -> dict:
    """Assumptions for the three-statement projection, each read from the company's completed financial years, with the
    method and the yearly figures behind it. Ratios are revenue-weighted over the most recent years (a sum over a sum, so
    one unusual year does not dominate); growth is the compound rate across the whole history; working-capital days are
    the latest year's, since they describe current terms. The method is tested walk-forward: each past year is forecast
    from the years before it alone and compared with what was posted, against a naive no-growth forecast. Nothing missing
    is set to zero: a driver the ledger cannot give is reported as missing."""
    days = Decimal(365)  # The projection engine works on a 365-day year; the days here are read on the same basis.
    ys = [y for y in req.years if (y.measures.get("revenue") or ZERO) > ZERO]
    if len(ys) < 2:
        return {"status": "INCOMPLETE", "reason": f"At least two completed financial years with revenue are needed to read a growth trend; the ledger has {len(ys)}."}

    def m(y: HistoryYear, key: str) -> Decimal | None:
        v = y.measures.get(key)
        return None if v is None else Decimal(v)

    n = len(ys)
    rev = [m(y, "revenue") for y in ys]
    window = ys[-min(max(req.rate_window, 1), n):]
    w_labels = f"{window[0].label}–{window[-1].label}" if len(window) > 1 else window[0].label
    missing: list[str] = []
    basis: list[dict] = []

    def per_year(fn) -> list[str | None]:
        out = []
        for k, y in enumerate(ys):
            try:
                v = fn(k, y)
            except (TypeError, DivisionByZero, InvalidOperation):
                v = None
            out.append(None if v is None else plain(v * HUNDRED if isinstance(v, Decimal) else v))
        return out

    def weighted(num: str, den: str, rows: list[HistoryYear]) -> Decimal | None:
        pairs = [(m(y, num), m(y, den)) for y in rows]
        pairs = [(a, b) for a, b in pairs if a is not None and b is not None]
        total = sum((b for _, b in pairs), ZERO)
        return sum((a for a, _ in pairs), ZERO) / total if pairs and total > ZERO else None

    def add(key: str, label: str, value: Decimal | None, unit: str, method: str, history: list[str | None] | None = None) -> None:
        basis.append({"key": key, "label": label, "value": None if value is None else plain(value), "unit": unit, "method": method, "history": history})
        if value is None:
            missing.append(label)

    # Revenue growth: compound annual rate first year to last; the weakest and strongest single years bound the scenarios.
    yoy = [rev[k] / rev[k - 1] - ONE for k in range(1, n)]
    cagr = (rev[-1] / rev[0]) ** (ONE / Decimal(n - 1)) - ONE
    add("revenue_growth", "Revenue growth", cagr * HUNDRED, "%",
        f"Compound annual growth of revenue from {ys[0].label} to {ys[-1].label} ({n - 1} year{'s' if n > 2 else ''})",
        [None] + [plain(g * HUNDRED) for g in yoy])

    cogs_rate = weighted("cogs", "revenue", window)
    add("cost_of_sales_rate", "Cost of sales % of revenue", None if cogs_rate is None else cogs_rate * HUNDRED, "%",
        f"Cost of sales ÷ revenue, {w_labels}, revenue-weighted", per_year(lambda k, y: m(y, "cogs") / m(y, "revenue")))
    opex_rate = weighted("opex", "revenue", window)
    add("operating_cost_rate", "Operating costs % of revenue", None if opex_rate is None else opex_rate * HUNDRED, "%",
        f"Operating expenses (before depreciation) ÷ revenue, {w_labels}, revenue-weighted", per_year(lambda k, y: m(y, "opex") / m(y, "revenue")))

    taxed = [y for y in window if (m(y, "profit_before_tax") or ZERO) > ZERO and m(y, "tax") is not None]
    tax_rate = weighted("tax", "profit_before_tax", taxed) if taxed else None
    add("tax_rate", "Tax rate %", None if tax_rate is None else tax_rate * HUNDRED, "%",
        f"Tax charge ÷ profit before tax, {w_labels} (profitable years only)",
        per_year(lambda k, y: m(y, "tax") / m(y, "profit_before_tax") if (m(y, "profit_before_tax") or ZERO) > ZERO else None))

    # Capital spending is the cash invested: operating cash flow less free cash flow (which is after investing).
    def capex_of(y: HistoryYear) -> Decimal | None:
        ocf, fcf = m(y, "operating_cash_flow"), m(y, "free_cash_flow")
        return None if ocf is None or fcf is None else max(ocf - fcf, ZERO)
    spent = [(capex_of(y), m(y, "revenue")) for y in window]
    spent = [(c, r) for c, r in spent if c is not None]
    capex_rate = sum((c for c, _ in spent), ZERO) / sum((r for _, r in spent), ZERO) if spent else None
    add("capex_rate", "Capital spending % of revenue", None if capex_rate is None else capex_rate * HUNDRED, "%",
        f"Net investing outflow (operating cash flow − free cash flow) ÷ revenue, {w_labels}",
        per_year(lambda k, y: capex_of(y) / m(y, "revenue") if capex_of(y) is not None else None))

    # Depreciation and interest are charged on the opening balance, as the engine charges them.
    def on_opening(charge: str, balance: str, rows: range) -> Decimal | None:
        pairs = [(m(ys[k], charge), m(ys[k - 1], balance)) for k in rows]
        pairs = [(c, b) for c, b in pairs if c is not None and b is not None and b > ZERO]
        total = sum((b for _, b in pairs), ZERO)
        return sum((c for c, _ in pairs), ZERO) / total if pairs and total > ZERO else None
    recent = range(max(1, n - len(window)), n)
    dep_rate = on_opening("depreciation", "non_current_assets", recent)
    add("depreciation_rate", "Depreciation % of opening fixed assets", None if dep_rate is None else dep_rate * HUNDRED, "%",
        "Depreciation ÷ fixed assets at the start of the year, recent years",
        per_year(lambda k, y: m(y, "depreciation") / m(ys[k - 1], "non_current_assets") if k and (m(ys[k - 1], "non_current_assets") or ZERO) > ZERO else None))
    debts = [m(y, "total_debt") for y in ys]
    if all(d is not None and d == ZERO for d in debts):
        int_rate, int_method = ZERO, "No debt in any year, so no interest cost"
    else:
        int_rate, int_method = on_opening("finance_cost", "total_debt", recent), "Finance costs ÷ debt at the start of the year, recent years"
    add("interest_rate", "Interest rate % on opening debt", None if int_rate is None else int_rate * HUNDRED, "%", int_method,
        per_year(lambda k, y: m(y, "finance_cost") / m(ys[k - 1], "total_debt") if k and (m(ys[k - 1], "total_debt") or ZERO) > ZERO else None))

    last = ys[-1]

    def days_of(balance: str, base: str) -> Decimal | None:
        b, d = m(last, balance), m(last, base)
        return b / d * days if b is not None and d is not None and d > ZERO else None
    for key, label, bal, base, word in (("receivable_days", "Receivable days", "receivables", "revenue", "revenue"),
                                        ("inventory_days", "Inventory days", "inventory", "cogs", "cost of sales"),
                                        ("payable_days", "Payable days", "payables", "cogs", "cost of sales")):
        add(key, label, days_of(bal, base), "days", f"{last.label} closing {bal} ÷ {word} × 365 (current terms)",
            [None if m(y, bal) is None or not m(y, base) else plain(m(y, bal) / m(y, base) * days) for y in ys])

    # Debt repayment: the average yearly fall in debt over the history; none when debt has not fallen.
    first_debt, last_debt = debts[0], debts[-1]
    repay = (first_debt - last_debt) / Decimal(n - 1) if first_debt is not None and last_debt is not None and first_debt > last_debt else ZERO
    add("annual_debt_repayment", "Annual debt repayment", repay, "amount",
        f"Average yearly reduction in debt, {ys[0].label}–{last.label}" if repay > ZERO else "Debt has not fallen over the history, so no scheduled repayment is assumed")

    openings = {"opening_cash": ("cash", "Opening cash"), "opening_receivables": ("receivables", "Opening receivables"),
                "opening_inventory": ("inventory", "Opening inventory"), "opening_fixed_assets": ("non_current_assets", "Opening fixed assets"),
                "opening_payables": ("payables", "Opening payables"), "opening_debt": ("total_debt", "Opening debt")}
    for key, (measure, label) in openings.items():
        add(key, label, m(last, measure), "amount", f"Closing balance at the end of {last.label}")
    add("base_revenue", "Base-year revenue", rev[-1], "amount", f"Revenue for {last.label}")

    payout = req.assumptions.get("dividend_payout_ratio")
    shares = req.assumptions.get("shares_outstanding")
    basis.append({"key": "dividend_payout", "label": "Dividend payout %", "value": None if payout is None else plain(Decimal(payout) * HUNDRED), "unit": "%",
                  "method": "Company setting" if payout is not None else "Not set in Company Settings, so no dividends are assumed", "history": None})

    # Walk-forward test: each year from the third is forecast from the years before it only.
    tests = []
    for k in range(2, n):
        g = (rev[k - 1] / rev[0]) ** (ONE / Decimal(k - 1)) - ONE
        predicted = rev[k - 1] * (ONE + g)
        tests.append({"label": ys[k].label, "actual": money(rev[k]), "forecast": money(predicted), "naive": money(rev[k - 1]),
                      "error_pct": percent((predicted - rev[k]) / rev[k]), "naive_error_pct": percent((rev[k - 1] - rev[k]) / rev[k])})
    mape = sum((abs(Decimal(t["error_pct"])) for t in tests), ZERO) / len(tests) if tests else None
    naive_mape = sum((abs(Decimal(t["naive_error_pct"])) for t in tests), ZERO) / len(tests) if tests else None

    history = [{
        "label": y.label, "revenue": money(m(y, "revenue")),
        **{k: (money(m(y, k)) if m(y, k) is not None else None) for k in ("gross_profit", "ebitda", "net_income", "operating_cash_flow", "free_cash_flow", "cash", "total_debt")},
        "growth": None if not k else percent(yoy[k - 1]),
        "net_margin": percent(m(y, "net_income") / m(y, "revenue")) if m(y, "net_income") is not None else None,
        "ebitda_margin": percent(m(y, "ebitda") / m(y, "revenue")) if m(y, "ebitda") is not None else None,
    } for k, y in enumerate(ys)]

    # Company assumptions the ledger can support, stored as the company settings store them (fractions: 0.15 is 15%).
    # Market and judgement inputs (share price, beta, risk-free rate, terminal growth, materiality, cash policy) are
    # not suggested: the ledger cannot speak for them.
    suggested: list[dict] = []

    def suggest(key: str, value: Decimal | None, method: str, places: int = 6) -> None:
        if value is not None:
            suggested.append({"key": key, "value": plain(value, places), "method": method})

    suggest("revenue_growth_y1", cagr, f"Compound annual revenue growth, {ys[0].label}–{last.label}")
    if len(yoy) >= 2:
        steps = [yoy[k] - yoy[k - 1] for k in range(1, len(yoy))]
        fade = -sum(steps, ZERO) / Decimal(len(steps))
        suggest("growth_fade_pp", max(fade, ZERO), "Average yearly slowdown in revenue growth (none when growth is not slowing)")
    suggest("capex_pct_revenue", capex_rate, f"Net investing outflow ÷ revenue, {w_labels}")
    dep, dnca = m(last, "depreciation"), m(last, "depreciable_non_current_assets")
    suggest("forecast_da_rate", dep / dnca if dep is not None and dnca and dnca > ZERO else None, f"{last.label} depreciation ÷ depreciable fixed assets")
    suggest("scheduled_ltd_repayment", repay, "Average yearly reduction in debt" if repay > ZERO else "Debt has not fallen over the history", 2)
    # Dividends implied by the equity roll-forward: opening equity + profit − closing equity − new share capital.
    paid, earned = ZERO, ZERO
    for k in range(max(1, n - len(window)), n):
        e0, e1, ni = m(ys[k - 1], "total_equity"), m(ys[k], "total_equity"), m(ys[k], "net_income")
        s0, s1 = m(ys[k - 1], "share_capital") or ZERO, m(ys[k], "share_capital") or ZERO
        if None in (e0, e1, ni):
            continue
        paid += e0 + ni - e1 - (s1 - s0)
        earned += ni
    if earned > ZERO:
        suggest("dividend_payout_ratio", max(paid, ZERO) / earned, "Dividends implied by the equity roll-forward ÷ profit, recent years")

    out = {"history": history, "basis": basis, "suggested_assumptions": suggested,
           "accuracy": {"tests": tests, "mape": None if mape is None else plain(mape), "naive_mape": None if naive_mape is None else plain(naive_mape),
                        "method": "Each year is forecast from the years before it alone (compound growth), then compared with posted revenue"}}
    if missing:
        return {**out, "status": "INCOMPLETE", "reason": "The ledger cannot give: " + ", ".join(missing) + "."}

    value = {b["key"]: b["value"] for b in basis}
    assumptions: dict[str, Any] = {k: value[k] for k in (
        "base_revenue", "cost_of_sales_rate", "operating_cost_rate", "tax_rate", "capex_rate", "depreciation_rate", "interest_rate",
        "receivable_days", "inventory_days", "payable_days", "opening_cash", "opening_receivables", "opening_inventory",
        "opening_fixed_assets", "opening_payables", "opening_debt", "annual_debt_repayment")}
    assumptions["years"] = str(req.forecast_years)
    assumptions["revenue_growth"] = value["revenue_growth"]
    if req.first_year:
        assumptions["first_year"] = str(req.first_year)
    if payout is not None:
        assumptions["dividend_payout"] = value["dividend_payout"]
    if shares is not None:
        assumptions["shares_outstanding"] = plain(Decimal(shares))
    # Scenarios from the company's own range of outcomes: its weakest and strongest single years of growth.
    # Only when the years differ: identical growth every year leaves no range, and copies of the base case would mislead.
    if len(yoy) >= 2 and quantize(max(yoy) - min(yoy), 4) > ZERO:
        lo, hi = min(range(len(yoy)), key=lambda k: yoy[k]), max(range(len(yoy)), key=lambda k: yoy[k])
        assumptions["scenarios"] = [
            {"name": f"Downside: weakest year ({ys[lo + 1].label})", "revenue_growth": plain(yoy[lo] * HUNDRED), "operating_cost_rate": ""},
            {"name": f"Upside: strongest year ({ys[hi + 1].label})", "revenue_growth": plain(yoy[hi] * HUNDRED), "operating_cost_rate": ""},
        ]
    return {**out, "status": "COMPLETE", "assumptions": assumptions}


@router.post("/v1/corporate/model")
def run_model(req: ModelRequest) -> dict:
    model = MODELS.get(req.engine)
    if model is None:
        return {"valid": False, "message": f"Unknown model {req.engine}."}
    try:
        return model(Inputs(req.assumptions))
    except ModelError as exc:
        return {"valid": False, "message": str(exc)}
    except (DivisionByZero, InvalidOperation):
        return {"valid": False, "message": "These assumptions divide by zero, so no result exists."}


# Figures a model's form can take from the company. A field names its source in model_kinds.fields_json:
#   "measure:<key>"     a ledger measure for the range (revenue, ebitda, net_income, total_debt, net_debt, ...)
#   "assumption:<col>"  a company assumption (entity_financial_assumptions); fractions become percentages for % fields
#   "derived:<name>"    a rate worked out here from the two (below)
# A source with no figure is reported as missing with the reason; nothing is filled with zero.
def _effective_tax_rate(m: dict, a: dict) -> tuple[Decimal | None, str]:
    pbt, tax = m.get("profit_before_tax"), m.get("tax")
    if pbt is None or tax is None:
        return None, "profit before tax or tax is not available"
    if pbt <= ZERO:
        return None, "no profit before tax, so no effective tax rate"
    return tax / pbt * HUNDRED, ""


def _cost_of_debt(m: dict, a: dict) -> tuple[Decimal | None, str]:
    debt, interest = m.get("total_debt"), m.get("finance_cost")
    if debt is None or interest is None:
        return None, "debt or finance costs are not available"
    if debt == ZERO:
        return None, "no debt is recorded, so its cost cannot be read from the ledger"
    return interest / debt * HUNDRED, ""


def _market_capitalisation(m: dict, a: dict) -> tuple[Decimal | None, str]:
    price, shares = a.get("share_price"), a.get("shares_outstanding")
    if price is None or shares is None:
        return None, "share price or shares outstanding is not set for the company"
    return price * shares, ""


DERIVED = {"effective_tax_rate": _effective_tax_rate, "cost_of_debt": _cost_of_debt, "market_capitalisation": _market_capitalisation}


class PrefillRequest(BaseModel):
    measures: dict[str, Decimal | None]
    assumptions: dict[str, Decimal | None]
    fields: list[dict[str, Any]]


@router.post("/v1/corporate/prefill")
def prefill(req: PrefillRequest) -> dict:
    """Values for the form fields that name a source, from the company's ledger measures and assumptions."""
    m, a = req.measures, req.assumptions
    values: dict[str, str] = {}
    missing: list[dict[str, str]] = []
    for f in req.fields:
        source = f.get("source")
        if not source:
            continue
        kind, _, name = str(source).partition(":")
        reason = ""
        if kind == "measure":
            value = m.get(name)
            reason = "" if value is not None else f"{name.replace('_', ' ')} is not available from the ledger"
        elif kind == "assumption":
            value = a.get(name)
            if value is None:
                reason = f"{name.replace('_', ' ')} is not set in the company's assumptions"
            elif f.get("type") == "percent":
                value = value * HUNDRED
        elif kind == "derived" and name in DERIVED:
            value, reason = DERIVED[name](m, a)
        else:
            value, reason = None, f"unknown source {source}"
        if value is None:
            missing.append({"key": f["key"], "label": f.get("label", f["key"]), "reason": reason})
        else:
            values[f["key"]] = format(quantize(value, 4).normalize(), "f")
    return {"values": values, "missing": missing}
