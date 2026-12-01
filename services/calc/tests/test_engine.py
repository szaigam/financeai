import os
from decimal import Decimal

os.environ["CALC_SHARED_SECRET"] = "test-secret"

import pytest
from app.ledger import (
    JournalRequest,
    RunningBalanceRequest,
    TrialBalanceRequest,
    running_balance,
    trial_balance,
    validate_journal,
)
from app.main import app
from app.statements import (
    BalanceSheetRequest,
    CashFlowRequest,
    DashboardRequest,
    IncomeStatementRequest,
    balance_sheet,
    cash_flow,
    dashboard,
    income_statement,
)
from fastapi.testclient import TestClient

client = TestClient(app)


def line(dr="0", cr="0", rate="1"):
    return {"account_id": "a", "txn_debit": dr, "txn_credit": cr, "exchange_rate": rate}


def journal(lines, minor=2):
    return validate_journal(JournalRequest(functional_minor_units=minor, lines=lines))


CREDIT_SECTIONS = {
    "CURRENT_LIABILITY", "NON_CURRENT_LIABILITY", "EQUITY", "REVENUE", "OTHER_INCOME",
}
PL_SECTIONS = {"REVENUE", "COGS", "OPEX", "DEPRECIATION", "OTHER_INCOME", "FINANCE_COST", "TAX"}
PL_LAYOUT = [
    {"kind": "SECTION", "line_key": "REVENUE", "label": "Revenue"},
    {"kind": "TOTAL", "line_key": "gross_profit", "label": "Gross profit"},
    {"kind": "TOTAL", "line_key": "ebitda", "label": "EBITDA"},
    {"kind": "TOTAL", "line_key": "ebit", "label": "EBIT"},
    {"kind": "TOTAL", "line_key": "profit_before_tax", "label": "PBT"},
    {"kind": "TOTAL", "line_key": "net_income", "label": "Net income"},
]
BS_LAYOUT = [
    {"kind": "SECTION", "line_key": "EQUITY", "label": "Equity"},
    {"kind": "TOTAL", "line_key": "total_assets", "label": "Total assets"},
    {"kind": "LABEL", "line_key": "accumulated_results", "label": "Accumulated results"},
]
KPIS = [
    {"kpi_key": "revenue", "label": "Revenue", "kind": "amount", "formula": "f"},
    {"kpi_key": "current_ratio", "label": "Current ratio", "kind": "ratio", "formula": "f"},
]
RULES = [{
    "metric": "revenue", "title": "Revenue", "kind": "CHANGE", "rise_is_bad": False,
    "threshold_pct": "5", "calculation": "c",
}]


def row(section, dr="0", cr="0", code="1", tag="OPERATING"):
    return {
        "account_id": f"{section}-{code}", "code": code, "name": section,
        "statement": "PL" if section in PL_SECTIONS else "BS", "section": section,
        "normal_side": "CREDIT" if section in CREDIT_SECTIONS else "DEBIT",
        "cash_flow_tag": tag, "debit": dr, "credit": cr,
    }


def test_decimal_exactness_where_binary_floats_fail():
    result = journal([line(dr="0.10"), line(dr="0.20"), line(cr="0.30")])
    assert result["balanced"] and result["valid"]
    assert result["total_debit"] == "0.3000"


def test_unbalanced_journal_is_invalid():
    result = journal([line(dr="100.00"), line(cr="99.99")])
    assert not result["balanced"]
    assert result["difference"] == "0.0100"
    assert "UNBALANCED" in [e["code"] for e in result["errors"]]


@pytest.mark.parametrize("bad,code", [
    (line(dr="-1"), "NEGATIVE_AMOUNT"),
    (line(dr="1", cr="1"), "BOTH_SIDES"),
    (line(), "ZERO_LINE"),
    (line(dr="1", rate="0"), "INVALID_RATE"),
])
def test_line_rules(bad, code):
    assert code in [e["code"] for e in journal([bad, line(cr="1")])["errors"]]


def test_single_line_rejected():
    assert "TOO_FEW_LINES" in [e["code"] for e in journal([line(dr="1")])["errors"]]


def test_functional_currency_rounding_follows_minor_units():
    # JPY has no minor unit, KWD has three.
    jpy = journal([line(dr="10.55", rate="150.127"), line(cr="1584")], minor=0)
    assert jpy["lines"][0]["base_debit"] == "1584.0000"
    kwd = journal([line(dr="1.2345"), line(cr="1.235")], minor=3)
    assert kwd["lines"][0]["base_debit"] == "1.2350"


def test_float_amounts_are_rejected_at_the_boundary():
    with pytest.raises(ValueError):
        JournalRequest(functional_minor_units=2, lines=[
            {"account_id": "a", "txn_debit": 0.1, "txn_credit": "0", "exchange_rate": "1"},
        ])
    with pytest.raises(ValueError):
        JournalRequest(functional_minor_units=2, lines=[line(dr="NaN")])


def tb(account_type, code, prior=("0", "0"), ytd=("0", "0"), period=("0", "0")):
    return {
        "account_id": code, "code": code, "name": code, "type": account_type,
        "statement": "PL" if account_type in ("REVENUE", "EXPENSE") else "BS",
        "prior_year_debit": prior[0], "prior_year_credit": prior[1],
        "year_to_open_debit": ytd[0], "year_to_open_credit": ytd[1],
        "period_debit": period[0], "period_credit": period[1],
    }


def test_trial_balance_balances_and_rolls_prior_year_results():
    result = trial_balance(TrialBalanceRequest(rows=[
        tb("ASSET", "1000", prior=("500", "0"), period=("100", "0")),
        tb("REVENUE", "4000", prior=("0", "500"), period=("0", "100")),
    ]))
    assert result["balanced"]
    revenue = next(r for r in result["rows"] if r["code"] == "4000")
    assert revenue["opening_credit"] == "0.0000"  # P&L restarts each fiscal year
    synthetic = next(r for r in result["rows"] if r["account_id"] is None)
    assert synthetic["opening_credit"] == "500.0000"


def test_trial_balance_flags_imbalance():
    result = trial_balance(TrialBalanceRequest(rows=[tb("ASSET", "1000", period=("100", "0"))]))
    assert not result["balanced"] and result["difference"] == "100.0000"


def test_income_statement_subtotals():
    result = income_statement(IncomeStatementRequest(layout=PL_LAYOUT, current=[
        row("REVENUE", cr="1000"), row("COGS", dr="400"), row("OPEX", dr="200"),
        row("DEPRECIATION", dr="50", tag="NON_CASH"), row("OTHER_INCOME", cr="10"),
        row("FINANCE_COST", dr="20"), row("TAX", dr="85"),
    ]))
    totals = {r["key"]: r["current"] for r in result["rows"] if r["kind"] == "total"}
    assert totals == {
        "gross_profit": "600.0000", "ebitda": "400.0000", "ebit": "350.0000",
        "profit_before_tax": "340.0000", "net_income": "255.0000",
    }


def test_balance_sheet_balances_with_accumulated_results():
    result = balance_sheet(BalanceSheetRequest(
        layout=BS_LAYOUT, current=[
            row("CURRENT_ASSET", dr="700", tag="CASH"), row("NON_CURRENT_ASSET", dr="300"),
            row("CURRENT_LIABILITY", cr="200"), row("EQUITY", cr="500"), row("REVENUE", cr="300"),
        ],
    ))
    assert result["balanced"]
    result = balance_sheet(BalanceSheetRequest(layout=BS_LAYOUT, current=[row("CURRENT_ASSET", dr="700", tag="CASH")]))
    assert not result["balanced"] and result["difference"] == "700.0000"


def test_cash_flow_reconciles_to_cash_movement():
    result = cash_flow(CashFlowRequest(opening=[row("CURRENT_ASSET", dr="1000", tag="CASH")], movements=[
        row("REVENUE", cr="1000"), row("OPEX", dr="600"),
        row("DEPRECIATION", dr="100", tag="NON_CASH"),
        row("NON_CURRENT_ASSET", cr="100", code="acc-dep", tag="NON_CASH"),
        row("CURRENT_ASSET", dr="150", code="ar"),
        row("NON_CURRENT_ASSET", dr="200", code="ppe", tag="INVESTING"),
        row("NON_CURRENT_LIABILITY", cr="50", tag="FINANCING"),
        row("CURRENT_ASSET", dr="100", tag="CASH"),
    ]))
    assert result["operating"] == "250.0000"
    assert result["investing"] == "-200.0000"
    assert result["financing"] == "50.0000"
    assert result["closing_cash"] == "1100.0000"
    assert result["reconciled"]


def test_cash_flow_counts_depreciation_on_a_net_asset_once():
    # An uploaded statement carries the fixed asset net of depreciation and tags it INVESTING: depreciation of 100 is
    # credited to that asset, alongside a purchase of 200 paid in cash.
    ppe = row("NON_CURRENT_ASSET", dr="200", cr="100", code="ppe-net", tag="INVESTING")
    movements = [
        row("REVENUE", cr="1000"), row("OPEX", dr="600"), row("DEPRECIATION", dr="100", tag="NON_CASH"),
        ppe, row("CURRENT_ASSET", dr="200", tag="CASH"),
    ]
    # Without knowing which part came from the depreciation journal, it is added back and counted again as investing.
    assert not cash_flow(CashFlowRequest(movements=movements))["reconciled"]
    # With the depreciation journal's 100 marked as non-cash, the asset's flow is the purchase alone.
    movements[3] = {**ppe, "non_cash_credit": "100"}
    result = cash_flow(CashFlowRequest(movements=movements))
    assert (result["operating"], result["investing"]) == ("400.0000", "-200.0000")
    assert result["investing_lines"][0]["amount"] == "-200.0000"
    assert result["reconciled"]


def test_cash_flow_puts_inherited_accumulated_depreciation_in_investing():
    # The first uploaded balance sheet: plant at cost 1000 with accumulated depreciation of 502 (500 carried in, 2 this
    # month), paid from cash. Only the month's 2 is added back; the inherited 500 offsets the cost in investing.
    movements = [
        row("REVENUE", cr="100"), row("DEPRECIATION", dr="2", tag="NON_CASH"),
        row("NON_CURRENT_ASSET", dr="1000", code="ppe", tag="INVESTING"),
        row("NON_CURRENT_ASSET", cr="502", code="acc-dep", tag="NON_CASH"),
        row("CURRENT_ASSET", cr="400", tag="CASH"),
    ]
    result = cash_flow(CashFlowRequest(movements=movements))
    assert result["investing"] == "-500.0000"
    assert result["reconciled"]
    assert sum(Decimal(x["amount"]) for x in result["investing_lines"]) == Decimal("-500")


def test_cash_flow_without_accumulated_depreciation_adds_no_residual():
    # Depreciation charged with no accumulated-depreciation account moving: nothing is moved into investing.
    movements = [row("REVENUE", cr="100"), row("DEPRECIATION", dr="10", tag="NON_CASH"), row("CURRENT_ASSET", dr="100", tag="CASH")]
    result = cash_flow(CashFlowRequest(movements=movements))
    assert result["investing"] == "0.0000"


def test_cash_flow_reports_unreconciled_difference():
    result = cash_flow(CashFlowRequest(movements=[row("CURRENT_ASSET", dr="100", tag="CASH")]))
    assert not result["reconciled"] and result["difference"] == "-100.0000"


def month(label, revenue, opex, closing_cash="100", liabilities="50"):
    return {
        "label": label, "start": "2026-01-01", "end": "2026-01-31",
        "movements": [row("REVENUE", cr=revenue), row("OPEX", dr=opex)],
        "closing": [row("CURRENT_ASSET", dr=closing_cash, tag="CASH"), row("CURRENT_LIABILITY", cr=liabilities)],
    }


def test_dashboard_kpis_and_undefined_ratios():
    result = dashboard(DashboardRequest(kpis=KPIS, rules=RULES, months=[
        month("Jan", "100", "60"), month("Feb", "120", "60", liabilities="0"),
    ]))
    kpi = {k["key"]: k for k in result["kpis"]}
    assert kpi["revenue"]["change_pct"] == "20.00"
    assert kpi["current_ratio"]["value"] is None  # never a fake number for 0 denominators
    assert any("Revenue rose" in o["title"] for o in result["observations"])


def test_rule_threshold_comes_from_the_request():
    strict = [{**RULES[0], "threshold_pct": "50"}]
    result = dashboard(DashboardRequest(kpis=KPIS, rules=strict, months=[month("Jan", "100", "60"), month("Feb", "120", "60")]))
    assert result["observations"] == []


def test_layout_order_comes_from_the_request():
    flipped = list(reversed(PL_LAYOUT))
    result = income_statement(IncomeStatementRequest(layout=flipped, current=[row("REVENUE", cr="10")]))
    assert [r["key"] for r in result["rows"]] == [line["line_key"] for line in flipped]


def test_dashboard_empty():
    assert dashboard(DashboardRequest(months=[])) == {"kpis": [], "series": [], "observations": []}


def test_running_balance_continues_across_pages():
    result = running_balance(RunningBalanceRequest(
        opening_debit="100", opening_credit="0", page_offset_debit="50", page_offset_credit="20",
        entries=[{"id": "x", "debit": "0", "credit": "10"}, {"id": "y", "debit": "5", "credit": "0"}],
    ))
    assert result["opening_balance"] == "100.0000"
    assert [e["balance"] for e in result["entries"]] == ["120.0000", "125.0000"]


def test_endpoints_require_service_secret(monkeypatch):
    monkeypatch.setattr("app.main.SECRET", "test-secret")
    payload = {"functional_minor_units": 2, "lines": []}
    assert client.post("/v1/journal/validate", json=payload).status_code == 401
    ok = client.post("/v1/journal/validate", json=payload, headers={"x-calc-secret": "test-secret"})
    assert ok.status_code == 200
    assert client.get("/health").json() == {"status": "ok"}


def test_observations_skip_a_figure_the_month_lacks():
    # DSO has no value in a month without revenue; an observation rule on it is skipped, not a crash.
    from app.statements import ObservationRule, _observations
    rule = ObservationRule(metric="dso", title="Days sales outstanding", kind="CHANGE", rise_is_bad=True, threshold_pct="5", calculation="x")
    assert _observations([rule], {"dso": None}, {"dso": Decimal("40")}, "Mar", "Feb") == []
    assert _observations([rule], {}, {}, "Mar", "Feb") == []
