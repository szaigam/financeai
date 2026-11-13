from decimal import Decimal
from fractions import Fraction

from app.plugins import treasury as t


def row(subtype, statement, section, normal, debit="0", credit="0", tag="OPERATING", is_debt=False, code=None):
    return {
        "account_id": code or subtype, "code": code or subtype, "name": subtype, "subtype": subtype, "statement": statement, "section": section,
        "normal_side": normal, "is_debt": is_debt, "cash_flow_tag": tag, "debit": debit, "credit": credit,
    }


# Hand-built year: revenue 1,000; cost of sales 600; opex 200; depreciation 50; interest 30; tax 24.
# Gross 400, EBITDA 200, EBIT 150, PBT 120, net income 96.
PL = [
    row("REVENUE", "PL", "REVENUE", "CREDIT", credit="1000"),
    row("COGS", "PL", "COGS", "DEBIT", debit="600"),
    row("OPEX", "PL", "OPEX", "DEBIT", debit="200"),
    row("DEPRECIATION", "PL", "DEPRECIATION", "DEBIT", debit="50", tag="NON_CASH"),
    row("FINANCE_COST", "PL", "FINANCE_COST", "DEBIT", debit="30"),
    row("TAX", "PL", "TAX", "DEBIT", debit="24"),
]
# Assets: cash 100, receivables 150, inventory 120, fixed 330 = 700.
# Liabilities: payables 90, short-term debt 60, long-term debt 200 = 350. Equity: capital 254 + results 96 = 350.
BS = [
    row("CASH", "BS", "CURRENT_ASSET", "DEBIT", debit="100", tag="CASH"),
    row("RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", debit="150"),
    row("INVENTORY", "BS", "CURRENT_ASSET", "DEBIT", debit="120"),
    row("NON_CURRENT_ASSET", "BS", "NON_CURRENT_ASSET", "DEBIT", debit="330", tag="INVESTING"),
    row("PAYABLES", "BS", "CURRENT_LIABILITY", "CREDIT", credit="90"),
    row("SHORT_TERM_DEBT", "BS", "CURRENT_LIABILITY", "CREDIT", credit="60", tag="FINANCING", is_debt=True),
    row("LONG_TERM_DEBT", "BS", "NON_CURRENT_LIABILITY", "CREDIT", credit="200", tag="FINANCING", is_debt=True),
    row("EQUITY", "BS", "EQUITY", "CREDIT", credit="254", tag="FINANCING"),
]


def definition(key, n, d, **extra):
    return {"ratio_key": key, "label": key, "numerator_key": n, "denominator_key": d, **extra}


DEFINITIONS = [
    definition("current", "current_assets", "current_liabilities"),
    definition("quick", "quick_assets", "current_liabilities"),
    definition("dte", "total_debt", "total_equity", positive_denominator=True),
    definition("cover", "ebit", "finance_cost"),
    definition("gross", "gross_profit", "revenue", multiplier="100", unit_code="PERCENT"),
    definition("roe", "net_income", "total_equity", multiplier="100", positive_denominator=True),
    definition("dso", "receivables", "revenue", times_days=True),
    definition("dio", "inventory", "cogs", times_days=True),
    definition("dpo", "payables", "cogs", times_days=True),
    {"ratio_key": "ccc", "label": "Cycle"},
    definition("inv_turn", "cogs", "inventory", use_average=True),
]
COMPOSITIONS = [
    {"ratio_key": "ccc", "component_key": "dso", "sign": 1},
    {"ratio_key": "ccc", "component_key": "dio", "sign": 1},
    {"ratio_key": "ccc", "component_key": "dpo", "sign": -1},
]
DUPONT = [{
    "code": "THREE", "label": "DuPont", "result_ratio_key": "roe",
    "steps": [
        {"step_no": 1, "label": "Margin", "formula": "", "numerator_key": "net_income", "denominator_key": "revenue"},
        {"step_no": 2, "label": "Turnover", "formula": "", "numerator_key": "revenue", "denominator_key": "total_assets"},
        {"step_no": 3, "label": "Multiplier", "formula": "", "numerator_key": "total_assets", "denominator_key": "total_equity"},
    ],
}]


def rng(movements=PL, closing=BS + PL, **extra):
    return {"start": "2026-01-01", "end": "2026-12-31", "movements": movements, "closing": closing, **extra}


def report(current=None, comparative=None, **extra):
    req = t.RatiosRequest.model_validate({
        "definitions": DEFINITIONS, "compositions": COMPOSITIONS, "dupont": DUPONT, "current": current or rng(),
        "comparative": comparative or rng([], []), **extra,
    })
    return t.ratios(req)


def by_key(result):
    return {r["ratio_key"]: r for r in result["ratios"]}


def test_ratios_match_hand_calculation():
    r = by_key(report())
    assert r["current"]["value"] == "2.4667"  # 370 / 150
    assert r["quick"]["value"] == "1.6667"  # 250 / 150
    assert r["dte"]["value"] == "0.7429"  # 260 / 350
    assert r["cover"]["value"] == "5.0000"  # 150 / 30
    assert r["gross"]["value"] == "40.0000"
    assert r["roe"]["value"] == "27.4286"  # 96 / 350


def test_working_capital_cycle_uses_days_in_range():
    r = by_key(report())
    assert r["dso"]["value"] == "54.7500"  # 150 / 1000 * 365
    assert r["dio"]["value"] == "73.0000"  # 120 / 600 * 365
    assert r["dpo"]["value"] == "54.7500"  # 90 / 600 * 365
    assert r["ccc"]["value"] == "73.0000"


def test_undefined_ratios_are_not_available_never_zero():
    empty = by_key(report(rng([], [])))
    for key in ("current", "gross", "dso", "dio", "ccc", "roe"):
        assert empty[key]["value"] is None
        assert empty[key]["status"] == "NOT_AVAILABLE"
        assert empty[key]["reason"]


def test_negative_equity_makes_equity_ratios_unavailable():
    closing = [r if r["subtype"] != "EQUITY" else {**r, "credit": "0", "debit": "1000"} for r in BS]
    r = by_key(report(rng(closing=closing)))
    assert r["dte"]["value"] is None
    assert "negative" in r["dte"]["reason"]


def test_composite_is_unavailable_when_one_component_is():
    no_cogs = [r for r in PL if r["subtype"] != "COGS"]
    r = by_key(report(rng(no_cogs, BS + no_cogs)))
    assert r["dso"]["value"] is not None
    assert r["dio"]["value"] is None
    assert r["ccc"]["value"] is None


def test_average_balance_uses_opening_when_it_exists():
    opening = [row("INVENTORY", "BS", "CURRENT_ASSET", "DEBIT", debit="80")]
    r = by_key(report(rng(opening=opening, has_opening=True)))
    assert r["inv_turn"]["value"] == "6.0000"  # 600 / ((80 + 120) / 2)
    assert r["inv_turn"]["averaged"] is True
    closing_only = by_key(report())
    assert closing_only["inv_turn"]["value"] == "5.0000"
    assert closing_only["inv_turn"]["averaged"] is False


def test_dupont_multiplies_to_return_on_equity():
    result = report()
    assert result["dupont"][0]["result_percent"] == by_key(result)["roe"]["value"]
    assert [s["value"] for s in result["dupont"][0]["steps"]] == ["0.0960", "1.4286", "2.0000"]


def test_dupont_is_unavailable_with_a_zero_denominator():
    d = report(rng([], []))["dupont"][0]
    assert d["result_percent"] is None and d["reason"]


def test_peers_are_compared_only_when_present():
    peer = {"id": "p", "ratio_key": "current", "peer_name": "Rival", "period_label": "FY25", "value": "2", "source_note": "Annual report"}
    r = by_key(report(peers=[peer]))
    assert r["current"]["peers"][0]["difference"] == "0.4667"
    assert r["quick"]["peers"] == []


def test_comparative_change_is_null_when_prior_is_undefined():
    r = by_key(report())
    assert r["current"]["comparative"] is None and r["current"]["change"] is None


def test_review_flag_comes_from_definition():
    defs = [definition("cc", "operating_cash_flow", "net_income", review_below="1")]
    # Plain year: operating cash flow 146 (96 + 50 depreciation) over net income 96 is above the review point.
    plain = t.RatiosRequest.model_validate({"definitions": defs, "current": rng(), "comparative": rng([], [])})
    assert t.ratios(plain)["ratios"][0]["review"] is False
    # Receivables build by 200: operating cash flow -54, ratio below 1.
    build = PL + [row("RECEIVABLES", "BS", "CURRENT_ASSET", "DEBIT", debit="200")]
    flagged = t.RatiosRequest.model_validate({"definitions": defs, "current": rng(build), "comparative": rng([], [])})
    assert t.ratios(flagged)["ratios"][0]["review"] is True


def test_common_size_and_horizontal():
    layout_pl = [
        {"kind": "SECTION", "line_key": "REVENUE", "label": "Revenue"}, {"kind": "SECTION", "line_key": "COGS", "label": "Cost"},
        {"kind": "TOTAL", "line_key": "gross_profit", "label": "Gross"},
    ]
    layout_bs = [
        {"kind": "SECTION", "line_key": "CURRENT_ASSET", "label": "CA"}, {"kind": "TOTAL", "line_key": "total_assets", "label": "TA"},
        {"kind": "SECTION", "line_key": "EQUITY", "label": "Equity"}, {"kind": "LABEL", "line_key": "accumulated_results", "label": "Results"},
    ]
    prior = [row("REVENUE", "PL", "REVENUE", "CREDIT", credit="800"), row("COGS", "PL", "COGS", "DEBIT", debit="500")]
    result = t.statements(t.StatementsRequest.model_validate({
        "income_layout": layout_pl, "balance_layout": layout_bs, "income_current": PL, "income_comparative": prior,
        "balance_current": BS + PL, "balance_comparative": [],
    }))
    revenue, cost, gross = result["income"]
    assert revenue["change"] == "200.0000" and revenue["change_pct"] == "25.00" and revenue["common_size"] == "100.00"
    assert cost["common_size"] == "60.00" and cost["common_size_comparative"] == "62.50"
    assert gross["change_pct"] == "33.33"  # 400 vs 300
    assets = result["balance"][1]
    assert assets["common_size"] == "100.00"
    assert assets["change_pct"] is None and assets["common_size_comparative"] is None  # no prior base


def amort(**over):
    body = {
        "principal": "120000", "annual_rate_percent": "6", "start_date": "2026-01-01", "periods": 12, "months_per_period": 1,
        "method": "ANNUITY", "day_count": "THIRTY_360", "functional_minor_units": 2, **over,
    }
    return t.amortisation(t.AmortisationRequest.model_validate(body))


def test_annuity_matches_closed_form_and_ends_at_exactly_zero():
    result = amort()
    # 120000 * .005 / (1 - 1.005^-12), exact rational arithmetic
    rate = Fraction(1, 200)
    exact = Fraction(120000) * rate / (1 - (1 + rate) ** -12)
    assert result["level_payment"] == "10327.97"[:8] + "00"
    assert abs(float(exact) - 10327.97) < 0.005
    lines = result["lines"]
    assert len(lines) == 12
    assert lines[0]["interest"] == "600.0000" and lines[0]["principal"] == "9727.9700"
    assert lines[1]["opening_balance"] == "110272.0300" and lines[1]["interest"] == "551.3600"
    assert lines[-1]["closing_balance"] == "0.0000"
    assert result["closing_balance"] == "0.0000"
    assert sum(Decimal(l["principal"]) for l in lines) == Decimal("120000")
    assert result["maturity_date"] == "2027-01-01"
    for a, b in zip(lines, lines[1:]):
        assert a["closing_balance"] == b["opening_balance"]


def test_every_method_ends_at_exactly_zero_with_awkward_inputs():
    for method in ("ANNUITY", "EQUAL_PRINCIPAL", "BULLET"):
        for day_count in ("ACT_365", "ACT_360", "THIRTY_360"):
            for units in (0, 2, 3):
                result = amort(principal="1000000.33" if units else "1000000", annual_rate_percent="7.77", periods=37, method=method, day_count=day_count, functional_minor_units=units)
                assert result["closing_balance"] == "0.0000"
                assert sum(Decimal(l["principal"]) for l in result["lines"]) == Decimal(result["total_principal"])


def test_equal_principal_and_bullet_shapes():
    equal = amort(periods=4, months_per_period=3, method="EQUAL_PRINCIPAL")["lines"]
    assert [l["principal"] for l in equal] == ["30000.0000"] * 4
    assert equal[0]["interest"] == "1800.0000"  # 120000 * 6% * 3/12
    assert equal[-1]["due_date"] == "2027-01-01"
    bullet = amort(periods=2, months_per_period=6, method="BULLET")["lines"]
    assert [l["principal"] for l in bullet] == ["0.0000", "120000.0000"]


def test_zero_rate_and_month_end_dates():
    lines = amort(annual_rate_percent="0", periods=3, principal="100", start_date="2026-01-31")["lines"]
    assert [l["principal"] for l in lines] == ["33.3300", "33.3300", "33.3400"]
    assert [l["due_date"] for l in lines] == ["2026-02-28", "2026-03-31", "2026-04-30"]


def test_invalid_amortisation_is_refused():
    assert amort(periods=0)["valid"] is False
    assert amort(method="MAGIC")["valid"] is False


def accrue(**over):
    body = {
        "opening_balance": "120000", "movements": [], "date_from": "2026-10-01", "date_to": "2026-10-31", "annual_rate_percent": "6",
        "day_count": "ACT_365", "functional_minor_units": 2, **over,
    }
    return t.accrual(t.AccrualRequest.model_validate(body))


def test_accrual_by_day_count():
    assert accrue()["interest"] == "611.5100"  # 120000 * .06 * 31 / 365 = 611.5068
    assert accrue(day_count="ACT_360")["interest"] == "620.0000"
    assert accrue(day_count="THIRTY_360")["interest"] == "600.0000"


def test_accrual_steps_on_balance_change():
    moves = [{"date": "2026-10-11", "amount": "-20000"}]
    # 120000 * .06 * 10/365 = 197.2603; 100000 * .06 * 21/365 = 345.2055
    assert accrue(movements=moves)["interest"] == "542.4700"
    earlier = [{"date": "2026-09-01", "amount": "-20000"}]
    assert accrue(movements=earlier)["interest"] == "509.5900"  # 100000 * .06 * 31/365


def test_movement_controls():
    over = t.movement(t.MovementRequest.model_validate({"kind": "DRAWDOWN", "limit_amount": "100", "outstanding": "0", "drawn": "90", "principal": "20"}))
    assert over["valid"] is False  # term loans do not redraw: 90 drawn already
    revolver = t.movement(t.MovementRequest.model_validate({"kind": "DRAWDOWN", "limit_amount": "100", "outstanding": "50", "drawn": "90", "revolving": True, "principal": "20"}))
    assert revolver["valid"] is True
    too_much = t.movement(t.MovementRequest.model_validate({"kind": "REPAYMENT", "limit_amount": "100", "outstanding": "50", "principal": "60"}))
    assert too_much["valid"] is False
    interest = t.movement(t.MovementRequest.model_validate({"kind": "REPAYMENT", "limit_amount": "100", "outstanding": "50", "accrued_interest": "1", "principal": "10", "interest": "2"}))
    assert "Accrue" in interest["errors"][0]["message"]
    good = t.movement(t.MovementRequest.model_validate({"kind": "REPAYMENT", "limit_amount": "100", "outstanding": "50", "accrued_interest": "2", "principal": "10", "interest": "2"}))
    assert [e["role"] for e in good["entries"]] == ["LIABILITY", "ACCRUED", "BANK"]
    assert good["entries"][2]["credit"] == "12.0000"


BUCKETS = [
    {"sort_order": 1, "label": "Past due", "from_days": -100000, "to_days": -1}, {"sort_order": 2, "label": "1y", "from_days": 0, "to_days": 365},
    {"sort_order": 3, "label": "Later", "from_days": 366},
]


def facility(**over):
    return {
        "id": "f", "limit_amount": "300", "maturity_date": "2028-01-01", "drawn": "300", "repaid": "100",
        "lines": [
            {"due_date": "2026-01-01", "principal": "100", "interest": "5"}, {"due_date": "2026-07-01", "principal": "100", "interest": "4"},
            {"due_date": "2028-01-01", "principal": "100", "interest": "3"},
        ], **over,
    }


def run_facilities(*rows, as_of="2026-10-31"):
    return t.facilities(t.FacilitiesRequest.model_validate({"as_of": as_of, "facilities": list(rows), "buckets": BUCKETS}))


def test_maturity_ladder_from_schedule_and_outstanding():
    result = run_facilities(facility())
    assert result["outstanding"] == "200.0000"
    assert [b["amount"] for b in result["ladder"]] == ["100.0000", "0.0000", "100.0000"]
    assert sum(Decimal(b["amount"]) for b in result["ladder"]) == Decimal(result["outstanding"])
    assert result["committed_undrawn"] == "0.0000"  # a fully drawn term loan does not redraw


def test_revolver_falls_due_at_maturity_and_shows_undrawn():
    result = run_facilities(facility(revolving=True, lines=[], limit_amount="500"))
    assert [b["amount"] for b in result["ladder"]] == ["0.0000", "0.0000", "200.0000"]
    assert result["committed_undrawn"] == "300.0000"
    uncommitted = run_facilities(facility(revolving=True, lines=[], limit_amount="500", is_committed=False))
    assert uncommitted["committed_undrawn"] == "0.0000"
    assert uncommitted["rows"][0]["undrawn"] == "300.0000"


def forecast(items, **over):
    body = {"as_of": "2026-11-02", "weeks": 4, "opening_cash": "1000", "items": items, **over}
    return t.ForecastRequest.model_validate(body)


AR = {"source": "AR_OPEN", "flow": "IN", "date": "2026-11-10", "amount": "500"}
AP = {"source": "AP_OPEN", "flow": "OUT", "date": "2026-11-17", "amount": "900"}
LATE = {"source": "AR_OPEN", "flow": "IN", "date": "2026-10-01", "amount": "100"}
FAR = {"source": "AP_OPEN", "flow": "OUT", "date": "2027-06-01", "amount": "70"}


def test_forecast_buckets_overdue_and_horizon():
    r = t.forecast(forecast([AR, AP, LATE, FAR], minimum_cash="700"))
    w = r["weeks"]
    assert w[0]["total_in"] == "100.0000" and r["overdue_in"] == "100.0000"
    assert w[1]["inflows"] == {"AR_OPEN": "500.0000"}
    assert w[2]["outflows"] == {"AP_OPEN": "900.0000"}
    assert [x["closing"] for x in w] == ["1100.0000", "1600.0000", "700.0000", "700.0000"]
    assert r["beyond_out"] == "70.0000"
    assert w[2]["surplus"] == "0.0000" and w[2]["status"] == "SURPLUS"
    assert r["first_deficit"] is None


def test_no_minimum_means_no_surplus_label():
    r = t.forecast(forecast([AR]))
    assert r["weeks"][0]["surplus"] is None and r["weeks"][0]["status"] is None


def test_deficit_and_recurring_scheduled_items():
    rent = {"source": "SCHEDULED_OUT", "flow": "OUT", "date": "2026-11-03", "amount": "600", "months_step": 1, "repeat_until": "2027-03-01"}
    r = t.forecast(forecast([rent], weeks=9, minimum_cash="100"))
    assert r["closing_cash"] == "-800.0000"  # horizon ends 3 Jan, so 3 Nov, 3 Dec and 3 Jan fall inside: 1000 - 1800
    assert r["first_deficit"] == "2026-11-30"


def test_recurring_item_ignores_occurrences_before_the_forecast_date():
    rent = {"source": "SCHEDULED_OUT", "flow": "OUT", "date": "2026-01-03", "amount": "100", "months_step": 1}
    r = t.forecast(forecast([rent]))  # horizon 2 to 29 Nov: only 3 Nov
    assert r["closing_cash"] == "900.0000" and r["overdue_out"] == "0.0000"


def test_stress_is_hand_checkable():
    base = forecast([AR, AP], committed_undrawn="400", minimum_cash="0").model_dump(mode="json")
    case = {"code": "S", "name": "S", "description": "d", "scenario": {
        "ar_delay_days": 30, "ar_haircut_pct": "20", "ap_accelerate_days": 7, "outflow_uplift_pct": "10", "facility_drawable_pct": "50",
    }}
    r = t.stress(t.StressRequest.model_validate({"base": base, "cases": [case]}))
    s = r["cases"][0]
    # AR moves beyond the 4 week horizon, AP becomes 990 in week 2.
    assert r["base"]["closing_cash"] == "600.0000"
    assert s["closing_cash"] == "10.0000"
    assert s["committed_undrawn"] == "200.0000"
    assert s["closing_change"] == "-590.0000"
    assert s["weeks"][1]["closing"] == "10.0000" and s["weeks"][1]["liquidity"] == "210.0000"


def test_runway():
    r = t.runway(t.RunwayRequest.model_validate({"cash": "900", "months": [{"label": "a", "cash_change": "-100"}, {"label": "b", "cash_change": "-200"}]}))
    assert r["status"] == "BURNING" and r["runway_months"] == "6.0" and r["average_change"] == "-150.0000"
    good = t.runway(t.RunwayRequest.model_validate({"cash": "900", "months": [{"label": "a", "cash_change": "100"}]}))
    assert good["runway_months"] is None and good["status"] == "GENERATING"
    none = t.runway(t.RunwayRequest.model_validate({"cash": "900", "months": []}))
    assert none["status"] == "NO_HISTORY" and none["runway_months"] is None


def test_position_ties_to_ledger():
    r = t.position(t.PositionRequest.model_validate({"ledger_cash": "1500", "banks": [
        {"id": "a", "currency": "USD", "book_txn": "1000", "book_base": "1000", "statement_balance": "950"},
        {"id": "b", "currency": "EUR", "book_txn": "300", "book_base": "400"},
    ]}))
    assert r["other_cash"] == "100.0000"
    assert r["rows"][0]["unreconciled"] == "-50.0000"
    assert r["rows"][1]["unreconciled"] is None


def test_covenants_statuses():
    req = t.CovenantRequest.model_validate({"rows": [
        {"id": "pass", "value": "3", "operator_code": "GTE", "threshold": "2", "warning_margin_pct": "10"},
        {"id": "warn", "value": "2.1", "operator_code": "GTE", "threshold": "2", "warning_margin_pct": "10"},
        {"id": "breach", "value": "3.5", "operator_code": "LTE", "threshold": "3"},
        {"id": "edge", "value": "3", "operator_code": "LTE", "threshold": "3"},
        {"id": "unknown", "value": None, "operator_code": "GTE", "threshold": "2"},
    ]})
    r = t.covenants(req)
    assert [x["status_code"] for x in r["rows"]] == ["PASS", "WARNING", "BREACH", "PASS", "NOT_AVAILABLE"]
    assert r["rows"][2]["headroom"] == "-0.5000"
    assert r["rows"][4]["headroom"] is None
    assert r["breaches"] == 1


def test_fx_exposure():
    r = t.fx_exposure(t.FxRequest.model_validate({
        "balances": [
            {"currency": "EUR", "kind": "RECEIVABLE", "amount": "1000", "base": "1100"},
            {"currency": "EUR", "kind": "PAYABLE", "amount": "400", "base": "430"},
            {"currency": "EUR", "kind": "CASH", "amount": "100", "base": "112"},
            {"currency": "JPY", "kind": "RECEIVABLE", "amount": "15000", "base": "100"},
            {"currency": "CHF", "kind": "PAYABLE", "amount": "10", "base": "12"},
        ],
        "rates": [
            {"currency": "EUR", "rate": "1.2", "rate_date": "2026-10-30", "source": "Sample"},
            {"currency": "JPY", "rate": "150", "inverted": True, "rate_date": "2026-10-30"},
        ],
        "shock_percent": "10", "functional_minor_units": 2,
    }))
    chf, eur, jpy = r["rows"]
    assert eur["net"] == "700.0000" and eur["carrying_base"] == "782.0000"
    assert eur["revalued_base"] == "840.0000" and eur["unrealised"] == "58.0000" and eur["shock_effect"] == "84.0000"
    assert jpy["revalued_base"] == "100.0000"
    assert chf["rate"] is None and chf["revalued_base"] is None and chf["unrealised"] is None
    assert r["revalued_base"] is None  # a total with a missing rate would be wrong


def test_rate_sensitivity_only_moves_floating():
    r = t.rate_sensitivity(t.RateRequest.model_validate({
        "rows": [{"id": "a", "outstanding": "100000", "floating": True}, {"id": "b", "outstanding": "50000", "floating": False}],
        "shocks": [{"label": "Up", "basis_points": 100}, {"label": "Down", "basis_points": -50}], "months": 6, "functional_minor_units": 2,
    }))
    assert r["floating"] == "100000.0000" and r["fixed"] == "50000.0000"
    assert [s["interest_change"] for s in r["shocks"]] == ["500.0000", "-250.0000"]


def test_holdings():
    r = t.holdings(t.HoldingsRequest.model_validate({"rows": [{"id": "a", "cost": "100", "market_value": "110"}, {"id": "b", "cost": "50"}]}))
    assert r["cost"] == "150.0000" and r["market_value"] == "110.0000" and r["unvalued"] == 1
    assert r["rows"][1]["unrealised"] is None


def test_engine_rejects_floats():
    import pytest
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        t.AccrualRequest.model_validate({
            "opening_balance": 1.5, "movements": [], "date_from": "2026-01-01", "date_to": "2026-01-31", "annual_rate_percent": "1", "day_count": "ACT_365", "functional_minor_units": 2,
        })


def test_holdings_gain_and_return_count_valued_holdings_only():
    # a: cost 100 valued at 110; b: cost 50, never valued. Gain 10 on a valued cost of 100 is 10.00%;
    # b is left out rather than counted at cost.
    r = t.holdings(t.HoldingsRequest.model_validate({"rows": [{"id": "a", "cost": "100", "market_value": "110"}, {"id": "b", "cost": "50"}]}))
    assert r["unrealised"] == "10.0000" and r["return_pct"] == "10.00"
    none_valued = t.holdings(t.HoldingsRequest.model_validate({"rows": [{"id": "b", "cost": "50"}]}))
    assert none_valued["unrealised"] is None and none_valued["return_pct"] is None
