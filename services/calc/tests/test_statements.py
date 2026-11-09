from app.plugins.statements import ImportPlanRequest, import_plan

ACCOUNTS = [
    {"account_id": "cash", "statement": "BS", "normal_side": "DEBIT", "is_cash": True},
    {"account_id": "loan", "statement": "BS", "normal_side": "CREDIT"},
    {"account_id": "sales", "statement": "PL", "normal_side": "CREDIT"},
    {"account_id": "costs", "statement": "PL", "normal_side": "DEBIT"},
]


def plan(values, ledger=None, expenses_negative=False, ends=("2025-12-31",), checks=()):
    return import_plan(ImportPlanRequest(
        period_ends=list(ends), accounts=ACCOUNTS, values=values, ledger=ledger or [], retained_account_id="re",
        expenses_negative=expenses_negative, minor_units=2, cash_checks=list(checks),
    ))


def lines(period):
    return {line["account_id"]: (line["debit"], line["credit"]) for line in period["lines"]}


def test_balances_through_retained_earnings_by_hand():
    # Cash 300, loan 100, sales 500, costs 400. Debits 300 + 400 = 700, credits 100 + 500 = 600. Retained takes 100 credit.
    out = plan([{"account_id": "cash", "period_end": "2025-12-31", "amount": "300"}, {"account_id": "loan", "period_end": "2025-12-31", "amount": "100"},
                {"account_id": "sales", "period_end": "2025-12-31", "amount": "500"}, {"account_id": "costs", "period_end": "2025-12-31", "amount": "400"}])
    period = out["periods"][0]
    assert lines(period)["re"] == ("0.0000", "100.0000")
    assert period["profit"] == "100.0000"
    debit = sum(float(d) for d, _ in lines(period).values())
    credit = sum(float(c) for _, c in lines(period).values())
    assert debit == credit


def test_expenses_written_negative_are_flipped():
    out = plan([{"account_id": "costs", "period_end": "2025-12-31", "amount": "-400"}], expenses_negative=True)
    assert lines(out["periods"][0])["costs"] == ("400.0000", "0.0000")


def test_posts_only_the_difference_from_the_ledger():
    out = plan([{"account_id": "cash", "period_end": "2025-12-31", "amount": "300"}], ledger=[{"account_id": "cash", "period_end": "2025-12-31", "debit_balance": "300"}])
    assert out["nothing_to_post"] is True


def test_later_periods_build_on_earlier_ones_in_the_same_upload():
    out = plan(
        [{"account_id": "cash", "period_end": "2024-12-31", "amount": "100"}, {"account_id": "cash", "period_end": "2025-12-31", "amount": "250"}],
        ends=("2024-12-31", "2025-12-31"), checks=[{"period_end": "2025-12-31", "stated": "150"}],
    )
    assert lines(out["periods"][1])["cash"] == ("150.0000", "0.0000")
    assert out["periods"][1]["cash_agrees"] is True
    assert out["periods"][0]["cash_change_derived"] is None


def test_cash_check_reports_a_disagreement():
    out = plan(
        [{"account_id": "cash", "period_end": "2024-12-31", "amount": "100"}, {"account_id": "cash", "period_end": "2025-12-31", "amount": "250"}],
        ends=("2024-12-31", "2025-12-31"), checks=[{"period_end": "2025-12-31", "stated": "140"}],
    )
    assert out["periods"][1]["cash_agrees"] is False


def test_trial_balance_values_are_already_debit_positive():
    from app.plugins.statements import NetRequest, net_debits
    assert net_debits(NetRequest(pairs=[{"debit": "450000", "credit": "0"}, {"debit": "0", "credit": "3200000"}]))["nets"] == ["450000.0000", "-3200000.0000"]
    r = import_plan(ImportPlanRequest(
        period_ends=["2024-03-31"], accounts=ACCOUNTS, retained_account_id="re", expenses_negative=True, minor_units=2, ledger=[],
        values=[
            {"account_id": "cash", "period_end": "2024-03-31", "amount": "800", "debit_positive": True},
            {"account_id": "loan", "period_end": "2024-03-31", "amount": "-300", "debit_positive": True},
            {"account_id": "sales", "period_end": "2024-03-31", "amount": "-700", "debit_positive": True},
            {"account_id": "costs", "period_end": "2024-03-31", "amount": "200", "debit_positive": True},
        ],
    ))
    lines = {l["account_id"]: (l["debit"], l["credit"]) for l in r["periods"][0]["lines"]}
    assert lines == {"cash": ("800.0000", "0.0000"), "loan": ("0.0000", "300.0000"), "sales": ("0.0000", "700.0000"), "costs": ("200.0000", "0.0000")}
    assert r["periods"][0]["balancing_to_retained"] == "0.0000", "a balanced trial balance needs nothing from retained earnings"
    assert r["periods"][0]["profit"] == "500.0000"


def check(period, code):
    return next(c for c in period["checks"] if c["code"] == code)


BALANCED = [  # Cash 300 = loan 100 + equity 200, the equity line mapped to an equity account.
    {"account_id": "cash", "period_end": "2025-12-31", "amount": "300"}, {"account_id": "loan", "period_end": "2025-12-31", "amount": "100"},
    {"account_id": "equity", "period_end": "2025-12-31", "amount": "200"},
]


def checked(values, **extra):
    accounts = ACCOUNTS + [{"account_id": "equity", "statement": "BS", "normal_side": "CREDIT"}]
    return import_plan(ImportPlanRequest(period_ends=sorted({v["period_end"] for v in values}), accounts=accounts, values=values, ledger=[], retained_account_id="re",
                                         expenses_negative=False, minor_units=2, **extra))


def said(kind, meaning, amount, end="2025-12-31", rule="AS_STATED"):
    """One line of a statement read by its meaning."""
    return {"kind": kind, "meaning": meaning, "period_end": end, "amount": amount, "sign_rule": rule}


def totals(assets, claims):
    return {"stated": [said("BALANCE", "TOTAL_ASSETS", assets), said("BALANCE", "TOTAL_CLAIMS", claims)]}


def test_balance_sheet_equation_reads_the_statements_own_totals():
    assert check(checked(BALANCED, **totals("300", "300"))["periods"][0], "V2")["status"] == "PASS"
    out = checked(BALANCED, **totals("300", "100"))
    assert (check(out["periods"][0], "V2")["status"], check(out["periods"][0], "V2")["difference"]) == ("FAIL", "-200.0000")
    # Without both totals there is nothing to compare, which is reported as not run, never as passed.
    assert check(checked(BALANCED)["periods"][0], "V2")["status"] == "NOT_RUN"


def test_whole_number_totals_allow_rounding_of_half_a_unit_each():
    # Two totals rounded to units may differ by 1; by 2 they do not agree.
    assert check(checked(BALANCED, **totals("300", "299"))["periods"][0], "V2")["status"] == "PASS"
    assert check(checked(BALANCED, **totals("300", "298"))["periods"][0], "V2")["status"] == "FAIL"


def test_income_statement_chain_catches_revenue_counted_twice():
    # Sales 500 less costs 400 is 100, as the statement says. Sales mapped twice makes it 600.
    pl = [{"account_id": "sales", "period_end": "2025-12-31", "amount": "500"}, {"account_id": "costs", "period_end": "2025-12-31", "amount": "400"}]
    stated = [said("INCOME", "NET_PROFIT", "100")]
    assert check(checked(pl, stated=stated)["periods"][0], "V3")["status"] == "PASS"
    # A loss line stated as a positive 100 reads as -100, so the same lines (profit 100) no longer agree.
    assert check(checked(pl, stated=[said("INCOME", "NET_PROFIT", "100", rule="REDUCTION")])["periods"][0], "V3")["status"] == "FAIL"
    out = checked(pl + [pl[0]], stated=stated)
    assert (check(out["periods"][0], "V3")["status"], check(out["periods"][0], "V3")["actual"]) == ("FAIL", "600.0000")
    assert check(checked(pl)["periods"][0], "V3")["status"] == "NOT_RUN"


def test_duplicated_periods_and_unit_jumps_are_flagged():
    out = checked(BALANCED, duplicates=[{"statement": "Balance sheet", "period_end": "2025-12-31", "columns": ["FY25", "FY25 (copy)"]}])
    assert check(out["periods"][0], "V9")["status"] == "FAIL"
    jump = checked([{"account_id": "sales", "period_end": "2024-12-31", "amount": "5"}, {"account_id": "sales", "period_end": "2025-12-31", "amount": "5000"}])
    assert [check(p, "V16")["status"] for p in jump["periods"]] == ["PASS", "FAIL"]


def test_trial_balance_must_balance():
    tb = [{"account_id": "cash", "period_end": "2025-12-31", "amount": "300", "debit_positive": True},
          {"account_id": "loan", "period_end": "2025-12-31", "amount": "-300", "debit_positive": True}]
    assert check(checked(tb)["periods"][0], "V1")["status"] == "PASS"
    assert check(checked(tb[:1])["periods"][0], "V1")["status"] == "FAIL"
    assert check(checked(tb)["periods"][0], "V2")["status"] == "NOT_RUN"


CASH_TWO_YEARS = [{"account_id": "cash", "period_end": "2024-12-31", "amount": "100"}, {"account_id": "cash", "period_end": "2025-12-31", "amount": "250"}]


def last(values, **extra):
    return checked(values, **extra)["periods"][-1]


def test_cash_flow_sections_add_to_the_net_change():
    # Operating 600, investing -250, financing -100: 600 - 250 - 100 = 250, the stated net change.
    sections = [said("CASH_FLOW", "OPERATING_CASH", "600"), said("CASH_FLOW", "INVESTING_CASH", "-250"), said("CASH_FLOW", "FINANCING_CASH", "-100")]
    net = lambda n: [{"period_end": "2025-12-31", "stated": n}]  # noqa: E731
    v4 = check(last(BALANCED, stated=sections, cash_checks=net("250")), "V4")
    assert (v4["status"], v4["actual"]) == ("PASS", "250.0000")
    # 260 stated: the sections add to 250, 10 short; four whole-number lines allow 4 x 0.5 = 2 of rounding.
    v4 = check(last(BALANCED, stated=sections, cash_checks=net("260")), "V4")
    assert (v4["status"], v4["difference"]) == ("FAIL", "-10.0000")
    # A net change stated after exchange differences of 10: 250 + 10 = 260 agrees.
    assert check(last(BALANCED, stated=sections + [said("CASH_FLOW", "FX_ON_CASH", "10")], cash_checks=net("260")), "V4")["status"] == "PASS"
    # "Net cash used in investing activities 250" written as a positive is an outflow of 250.
    used = [sections[0], said("CASH_FLOW", "INVESTING_CASH", "250", rule="REDUCTION"), sections[2]]
    assert check(last(BALANCED, stated=used, cash_checks=net("250")), "V4")["status"] == "PASS"
    # Without a financing total there is nothing to add, so it does not run, and says what is missing.
    v4 = check(last(BALANCED, stated=sections[:2], cash_checks=net("250")), "V4")
    assert v4["status"] == "NOT_RUN" and "financing" in v4["note"]


def test_cash_flow_opening_and_closing_cash_tie_to_the_balance_sheets():
    # Balance sheet cash 100 at the end of 2024 and 250 at the end of 2025.
    ties = [said("CASH_FLOW", "OPENING_CASH", "100"), said("CASH_FLOW", "CLOSING_CASH", "250")]
    assert check(last(CASH_TWO_YEARS, stated=ties), "V6")["status"] == "PASS"
    v6 = check(last(CASH_TWO_YEARS, stated=[said("CASH_FLOW", "OPENING_CASH", "90")]), "V6")
    assert (v6["status"], v6["expected"], v6["actual"]) == ("FAIL", "100.0000", "90.0000")
    assert check(last(CASH_TWO_YEARS), "V6")["status"] == "NOT_RUN"
    # The previous balance sheet is one period back by the upload's frequency; a gap in the years is not compared across.
    v6 = check(last(CASH_TWO_YEARS, stated=ties[:1], previous_ends={"2025-12-31": "2023-12-31"}), "V6")
    assert v6["status"] == "NOT_RUN" and "2023-12-31" in v6["note"]


def test_cash_flow_profit_is_compared_like_with_like():
    pbt = said("CASH_FLOW", "PROFIT_BEFORE_TAX", "120")
    assert check(last(BALANCED, stated=[pbt, said("INCOME", "PROFIT_BEFORE_TAX", "120")]), "V7")["status"] == "PASS"
    assert check(last(BALANCED, stated=[pbt, said("INCOME", "PROFIT_BEFORE_TAX", "130")]), "V7")["status"] == "FAIL"
    # Profit before tax in the cash flow is never compared with profit after tax in the income statement.
    v7 = check(last(BALANCED, stated=[pbt, said("INCOME", "NET_PROFIT", "90")]), "V7")
    assert v7["status"] == "NOT_RUN" and "profit before tax" in v7["note"]


def test_retained_earnings_roll_forward():
    re = [said("BALANCE", "RETAINED_EARNINGS", "900", "2024-12-31"), said("BALANCE", "RETAINED_EARNINGS", "1150")]
    profit = said("INCOME", "NET_PROFIT", "300")
    # 900 + 300 - dividends paid 50 (stated -50 in the cash flow; only the size counts) = 1150.
    v8 = check(last(CASH_TWO_YEARS, stated=re + [profit, said("CASH_FLOW", "DIVIDENDS", "-50", rule="MAGNITUDE")]), "V8")
    assert (v8["status"], v8["expected"]) == ("PASS", "1150.0000")
    # Without any dividends line or cash flow, 1150 is 50 below 900 + 300: that could be a dividend, so it does not run.
    assert check(last(CASH_TWO_YEARS, stated=re + [profit]), "V8")["status"] == "NOT_RUN"
    # With a cash flow statement that shows no dividends paid, none are assumed and 50 is unexplained.
    v8 = check(last(CASH_TWO_YEARS, stated=re + [profit, said("CASH_FLOW", "OPERATING_CASH", "400")]), "V8")
    assert (v8["status"], v8["difference"]) == ("FAIL", "-50.0000")
    # The profit attributable to owners, 250, is what reaches retained earnings: 900 + 250 = 1150.
    assert check(last(CASH_TWO_YEARS, stated=re + [profit, said("INCOME", "PROFIT_TO_OWNERS", "250")]), "V8")["status"] == "PASS"
    assert check(last(CASH_TWO_YEARS, stated=re[1:] + [profit]), "V8")["status"] == "NOT_RUN"
