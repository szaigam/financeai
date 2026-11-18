"""The calculation engine against the real formula registry (tests/fixtures/formula_registry.json, exported from the
database by scripts/export-formula-registry.mjs): the Prompt 2 regression baseline for FY2014 and FY2015, opening
figures worked out by the registry's own formulas, and the calculation status of every kind of unavailable result."""
import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.plugins import formula_registry as fr

D = Decimal
DEFS = [fr.FormulaDefinitionIn(**d) for d in json.loads((Path(__file__).parent / "fixtures" / "formula_registry.json").read_text())]


def row(name, statement, section, subtype, side, amount, tags=None, is_debt=False):
    amount = D(amount)
    debit, credit = (amount, D(0)) if side == "DEBIT" else (D(0), amount)
    if amount < 0:
        debit, credit = credit, debit
        debit, credit = abs(debit), abs(credit)
    return fr.InputRow(account_id=name, code=name, name=name, statement=statement, section=section, subtype=subtype,
                       normal_side=side, debit=debit, credit=credit, is_debt=is_debt, tags=tags or [])


def year(fy: int) -> fr.PeriodRows:
    """The reference sample (Balance Sheet and Income Statement primary worksheets), USD."""
    i = 0 if fy == 2014 else 1
    v = lambda a, b: (a, b)[i]  # noqa: E731
    bs = [
        row("Cash", "BS", "CURRENT_ASSET", "CASH", "DEBIT", v(400000, 600000)),
        row("Short-term investments", "BS", "CURRENT_ASSET", "SHORT_TERM_INVESTMENT", "DEBIT", v(900000, 900000)),
        row("Accounts receivable", "BS", "CURRENT_ASSET", "RECEIVABLES", "DEBIT", v(180000, 230000)),
        row("Inventory", "BS", "CURRENT_ASSET", "INVENTORY", "DEBIT", v(20000, 45000)),
        row("Building", "BS", "NON_CURRENT_ASSET", "NON_CURRENT_ASSET", "DEBIT", v(100000, 95000)),
        row("Land", "BS", "NON_CURRENT_ASSET", "NON_CURRENT_ASSET", "DEBIT", v(15000, 25000), tags=["LAND"]),
        row("Machine", "BS", "NON_CURRENT_ASSET", "NON_CURRENT_ASSET", "DEBIT", v(0, 50000)),
        row("Accounts payable", "BS", "CURRENT_LIABILITY", "PAYABLES", "CREDIT", v(30000, 35000)),
        row("Short-term debt", "BS", "CURRENT_LIABILITY", "SHORT_TERM_DEBT", "CREDIT", v(100000, 89250), is_debt=True),
        row("Long-term debt", "BS", "NON_CURRENT_LIABILITY", "LONG_TERM_DEBT", "CREDIT", v(1000000, 900000), is_debt=True),
        row("Retained earnings", "BS", "EQUITY", "EQUITY", "CREDIT", v(470000, 845750), tags=["RETAINED_EARNINGS"]),
        row("Common shares", "BS", "EQUITY", "EQUITY", "CREDIT", v(15000, 75000), tags=["SHARE_CAPITAL"]),
    ]
    pl = [
        row("Revenue", "PL", "REVENUE", "REVENUE", "CREDIT", v(1100000, 1520500)),
        row("Cost of goods sold", "PL", "COGS", "COGS", "DEBIT", v(600000, 700000)),
        row("Sales and marketing", "PL", "OPEX", "OPEX", "DEBIT", v(100000, 120000)),
        row("Research and development", "PL", "OPEX", "OPEX", "DEBIT", v(50000, 60000), tags=["RESEARCH_DEVELOPMENT"]),
        row("General and administrative", "PL", "OPEX", "OPEX", "DEBIT", v(75000, 85000)),
        row("Interest", "PL", "FINANCE_COST", "FINANCE_COST", "DEBIT", v(55000, 49500)),
        row("Depreciation", "PL", "DEPRECIATION", "DEPRECIATION", "DEBIT", v(5000, 5000)),
        row("Taxes", "PL", "TAX", "TAX", "DEBIT", v(53750, 125250)),
    ]
    return fr.PeriodRows(closing=bs, movements=pl)


def run(fy: int, comparative: bool = True, assumptions=None, **extra):
    inputs = fr.registry_inputs(fr.InputsRequest(current=year(fy), comparative=year(fy - 1) if comparative and fy == 2015 else None))
    req = fr.ExecuteDagRequest(definitions=DEFS, inputs={**inputs["values"], **({"principal_reduction_actual": inputs["principal_reduction_actual"]} if "principal_reduction_actual" in inputs else {})},
                               comparative_inputs=inputs["comparative_values"], assumptions=assumptions if assumptions is not None else {"shares_outstanding": "100000", "days_in_year": "365"}, **extra)
    out = fr.execute_dag(req)
    return {r["metric"]: r for r in out["results"]}, out


def val(results, metric, places=2):
    v = results[metric]["result"]
    assert v is not None, (metric, results[metric]["calculation_status"], results[metric]["explanation"])
    return D(v).quantize(D(1).scaleb(-places))


BASELINE = {
    2014: {"revenue_check": None, "gross_profit": "500000.00", "ebitda": "275000.00", "ebit": "270000.00", "profit_before_tax": "215000.00",
           "net_income": "161250.00", "total_assets": "1615000.00", "total_liabilities": "1130000.00", "total_equity": "485000.00",
           "current_ratio": "11.54", "gross_margin": "45.45", "ebitda_margin": "25.00"},
    2015: {"revenue_check": None, "gross_profit": "820500.00", "ebitda": "555500.00", "ebit": "550500.00", "profit_before_tax": "501000.00",
           "net_income": "375750.00", "total_assets": "1945000.00", "total_liabilities": "1024250.00", "total_equity": "920750.00",
           "current_ratio": "14.29", "gross_margin": "53.96", "ebitda_margin": "36.53"},
}


@pytest.mark.parametrize("fy", [2014, 2015])
def test_regression_baseline(fy):
    results, _ = run(fy)
    for metric, expected in BASELINE[fy].items():
        if expected is None:
            continue
        assert val(results, metric) == D(expected), metric
    # The balance sheet balances, and every figure the brief lists is CALCULATED (not estimated or unverified).
    assert val(results, "balance_sheet_difference") == 0
    for metric in ("gross_profit", "ebitda", "net_income", "current_ratio"):
        assert results[metric]["calculation_status"] == "CALCULATED", metric


def test_new_formulas_on_the_baseline():
    r, _ = run(2015)
    assert val(r, "effective_tax_rate") == D("25.00")  # 125,250 / 501,000
    assert val(r, "net_debt") == D("-510750.00")  # 989,250 debt less 1,500,000 cash and short-term investments
    assert val(r, "capital_employed") == D("1820750.00")  # 1,945,000 - 124,250
    assert val(r, "operating_working_capital") == D("240000.00")  # 230,000 + 45,000 - 35,000
    assert val(r, "liabilities_to_equity", 4) == D("1.1124")
    assert val(r, "eps", 4) == D("3.7575")


def test_opening_figures_come_from_the_same_formulas():
    r, _ = run(2015)
    # Average-equity ROE uses opening equity 485,000, worked out by INP-006 on FY2014: 375,750 / 702,875.
    assert val(r, "roe_average") == D("53.46")
    # Purchases = 700,000 + 45,000 - 20,000; payables turnover on average payables 32,500.
    assert val(r, "purchases") == D("725000.00")
    assert val(r, "payables_turnover_purchases_avg") == D("22.31")


def test_profit_before_tax_includes_other_income():
    inputs = fr.registry_inputs(fr.InputsRequest(current=fr.PeriodRows(
        closing=year(2015).closing,
        movements=[*year(2015).movements, row("Interest received", "PL", "OTHER_INCOME", "OTHER_INCOME", "CREDIT", 10000)],
    )))
    out = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=inputs["values"], assumptions={"days_in_year": "365"}))
    r = {x["metric"]: x for x in out["results"]}
    assert val(r, "profit_before_tax") == D("511000.00")  # 550,500 + 10,000 - 49,500, as the statements compute it


def test_proxies_are_estimated_and_say_what_they_assume():
    r, _ = run(2015)
    dso = r["dso"]
    assert dso["calculation_status"] == "ESTIMATED"
    assert "credit sales" in dso["explanation"]["assumption"]


def test_unavailable_results_are_explained():
    r, _ = run(2015, assumptions={"days_in_year": "365"})  # no shares outstanding, no share price
    eps = r["eps"]
    assert eps["result"] is None and eps["calculation_status"] == "MISSING_INPUT"
    assert eps["explanation"]["missing_inputs"] == ["shares_outstanding"]
    assert "Company assumptions" in eps["explanation"]["required_sources"][0] or "Posted journals" in eps["explanation"]["required_sources"][0]
    assert eps["explanation"]["affected_calculations"]  # P/E and others wait on it
    pe = r["pe_ratio"]
    assert pe["calculation_status"] in ("BLOCKED", "MISSING_INPUT")


def test_a_loss_has_no_effective_tax_rate_and_a_zero_denominator_no_ratio():
    loss = year(2015)
    loss = fr.PeriodRows(closing=loss.closing, movements=[m if m.account_id != "Revenue" else row("Revenue", "PL", "REVENUE", "REVENUE", "CREDIT", 100000) for m in loss.movements])
    inputs = fr.registry_inputs(fr.InputsRequest(current=loss))
    out = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=inputs["values"], assumptions={"days_in_year": "365"}))
    r = {x["metric"]: x for x in out["results"]}
    assert D(r["profit_before_tax"]["result"]) < 0
    tax = r["effective_tax_rate"]
    assert tax["result"] is None and tax["calculation_status"] == "NOT_APPLICABLE" and "no profit before tax" in tax["explanation"]["reason"]
    # Finance costs of zero (the account exists and holds nothing): interest cover has no meaning, and no number is put
    # in its place. With no finance cost account at all the input is missing instead, since debt is held.
    no_interest = fr.PeriodRows(closing=year(2015).closing, movements=[m if m.account_id != "Interest" else row("Interest", "PL", "FINANCE_COST", "FINANCE_COST", "DEBIT", 0) for m in year(2015).movements])
    i2 = fr.registry_inputs(fr.InputsRequest(current=no_interest))
    r2 = {x["metric"]: x for x in fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=i2["values"], assumptions={"days_in_year": "365"}))["results"]}
    assert r2["interest_cover"]["result"] is None and r2["interest_cover"]["calculation_status"] == "NOT_APPLICABLE"


def test_negative_equity_and_sign_changes():
    neg = year(2015)
    closing = [c if c.account_id != "Retained earnings" else row("Retained earnings", "BS", "EQUITY", "EQUITY", "CREDIT", -1500000, tags=["RETAINED_EARNINGS"]) for c in neg.closing]
    inputs = fr.registry_inputs(fr.InputsRequest(current=fr.PeriodRows(closing=closing, movements=neg.movements)))
    r = {x["metric"]: x for x in fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=inputs["values"], assumptions={"days_in_year": "365"}))["results"]}
    assert D(r["total_equity"]["result"]) < 0
    assert r["liabilities_to_equity"]["calculation_status"] == "NOT_APPLICABLE"  # a ratio to negative equity misleads
    assert D(r["balance_sheet_difference"]["result"]) != 0  # the unbalanced sheet is shown, never forced to balance


def test_data_problems_make_results_unverified_and_unmapped():
    r, _ = run(2015, data_issues=["Posted debits and credits do not agree for this company."])
    assert r["gross_profit"]["calculation_status"] == "UNVERIFIED"
    assert "do not agree" in r["gross_profit"]["explanation"]["reason"]
    missing = year(2015)
    no_rev = fr.PeriodRows(closing=missing.closing, movements=[m for m in missing.movements if m.account_id != "Cost of goods sold"])
    inputs = fr.registry_inputs(fr.InputsRequest(current=no_rev))
    out = fr.execute_dag(fr.ExecuteDagRequest(definitions=DEFS, inputs=inputs["values"], assumptions={"days_in_year": "365"}, unmapped_lines=3))
    r2 = {x["metric"]: x for x in out["results"]}
    assert r2["gross_profit"]["calculation_status"] == "UNMAPPED" and r2["gross_profit"]["explanation"]["missing_inputs"] == ["cogs"]
    assert r2["gross_margin"]["calculation_status"] == "BLOCKED"


def test_every_formula_states_a_status_from_the_standard():
    _, out = run(2015)
    for r in out["results"]:
        assert r["calculation_status"] in fr.CALCULATION_STATUSES, r["formula_id"]
        if r["result"] is None:
            assert r["explanation"], r["formula_id"]  # nothing unavailable is left unexplained


def test_no_formula_puts_a_number_in_place_of_a_zero_denominator():
    assert {d.zero_denominator_policy for d in DEFS} == {"NOT_AVAILABLE"}
    with pytest.raises(fr._ZeroDenominator):
        fr._eval_ast({"op": "div", "args": [{"var": "a"}, {"var": "b"}]}, {"a": D(1), "b": D(0)}, "ZERO")


def test_merger_integration_costs_reduce_first_year_earnings():
    from app.plugins.corporate import Inputs, merger
    base = {"acquirer_net_income": "1000", "acquirer_shares": "100", "acquirer_share_price": "20", "target_net_income": "200",
            "offer_value": "2000", "stock_share": "50", "cost_of_debt": "5", "tax_rate": "25"}
    eps = lambda out: D(next(f["value"] for f in out["summary"] if f["label"] == "Earnings per share after"))  # noqa: E731
    without, with_costs = merger(Inputs(base)), merger(Inputs({**base, "integration_costs": "100"}))
    # 100 before tax is 75 after tax, over 150 shares (100 + 2,000 x 50% / 20).
    assert eps(without) - eps(with_costs) == D("0.5000")


def test_comparison_refuses_invalid_bases():
    from app.plugins.treasury import CompareRequest, compare
    out = {c["key"]: c for c in compare(CompareRequest(pairs=[
        {"key": "growth", "current": "120", "previous": "100"},
        {"key": "from_zero", "current": "50", "previous": "0"},
        {"key": "loss_to_profit", "current": "30", "previous": "-20"},
        {"key": "smaller_loss", "current": "-10", "previous": "-20"},
        {"key": "missing", "current": "10", "previous": None},
    ]))["changes"]}
    assert out["growth"]["change_pct"] == "20.00" and out["growth"]["change"] == "20.0000"
    assert out["from_zero"]["change_pct"] is None and "zero" in out["from_zero"]["note"]
    assert out["loss_to_profit"]["change_pct"] is None and out["loss_to_profit"]["change"] == "50.0000"
    assert out["smaller_loss"]["change_pct"] == "50.00"  # a loss that halves improves by half of its size
    assert out["missing"]["change"] is None
