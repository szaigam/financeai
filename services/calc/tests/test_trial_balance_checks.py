"""Trial balance validation: each check states what was expected, what the ledger holds, the difference and what to do."""
from app.ledger import TrialBalanceRequest, trial_balance


def row(code, statement, side, period_debit="0", period_credit="0", tags=None, typ="ASSET"):
    return {"account_id": code, "code": code, "name": f"Account {code}", "type": typ, "statement": statement,
            "prior_year_debit": "0", "prior_year_credit": "0", "year_to_open_debit": "0", "year_to_open_credit": "0",
            "period_debit": period_debit, "period_credit": period_credit, "normal_side": side, "tags": tags or []}


def checks(rows):
    out = trial_balance(TrialBalanceRequest(rows=rows))
    return {(c["code"], (c["account"] or {}).get("code")): c for c in out["checks"]}


def test_balanced_ledger_passes_and_names_unconfigured_suspense():
    c = checks([row("1000", "BS", "DEBIT", period_debit="100"), row("4000", "PL", "CREDIT", period_credit="100", typ="REVENUE")])
    assert c[("TB_CLOSING_BALANCED", None)]["status"] == "PASS"
    assert c[("TB_CLOSING_BALANCED", None)]["difference"] == "0.0000"
    assert c[("SUSPENSE_CLEARED", None)]["status"] == "NOT_CONFIGURED"


def test_unbalanced_totals_fail_with_the_difference():
    c = checks([row("1000", "BS", "DEBIT", period_debit="100"), row("4000", "PL", "CREDIT", period_credit="90", typ="REVENUE")])
    closing = c[("TB_CLOSING_BALANCED", None)]
    assert closing["status"] == "FAIL" and closing["expected"] == "100.0000" and closing["actual"] == "90.0000"
    assert closing["difference"] == "-10.0000" and closing["action"] != "None."


def test_suspense_with_a_balance_fails_and_a_contra_balance_is_for_review():
    c = checks([
        row("1000", "BS", "DEBIT", period_debit="100"),
        row("1999", "BS", "DEBIT", period_debit="25", tags=["SUSPENSE"]),
        row("1590", "BS", "DEBIT", period_credit="25"),  # accumulated depreciation: an asset account with a credit balance
        row("4000", "PL", "CREDIT", period_credit="100", typ="REVENUE"),
    ])
    assert c[("SUSPENSE_CLEARED", "1999")]["status"] == "FAIL" and c[("SUSPENSE_CLEARED", "1999")]["actual"] == "25.0000"
    review = c[("BALANCE_SIDE", "1590")]
    assert review["status"] == "REVIEW" and "contra" in review["explanation"]
    assert ("BALANCE_SIDE", "1000") not in c
