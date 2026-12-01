from app.subledger import (
    AgingRequest,
    BankSummaryRequest,
    DocumentRequest,
    MatchRequest,
    ReconcileRequest,
    SettlementRequest,
    aging,
    bank_match,
    bank_summary,
    document,
    reconcile,
    settlement,
)

BUCKETS = [
    {"sort_order": 1, "label": "Not due", "from_days": -1000000, "to_days": 0},
    {"sort_order": 2, "label": "1-30", "from_days": 1, "to_days": 30},
    {"sort_order": 3, "label": "Older", "from_days": 31, "to_days": None},
]


def doc(lines, rate="1", minor=2, functional=2, **extra):
    return document(DocumentRequest(
        lines=[{"quantity": q, "unit_price": p} for q, p in lines], exchange_rate=rate,
        currency_minor_units=minor, functional_minor_units=functional, **extra,
    ))


def alloc(amount, outstanding, direction=1, rate="1", base=None, document_id="d1"):
    return {
        "document_id": document_id, "amount": amount, "direction": direction, "document_rate": rate,
        "outstanding": outstanding, "base_outstanding": base or outstanding,
    }


def settle(amount, allocations, side="DEBIT", rate="1", minor=2):
    return settlement(SettlementRequest(
        control_side=side, amount=amount, exchange_rate=rate, functional_minor_units=minor, allocations=allocations,
    ))


def balanced(result):
    debit = sum(float(e["base_debit"]) for e in result["entries"])
    credit = sum(float(e["base_credit"]) for e in result["entries"])
    return round(debit, 4) == round(credit, 4)


def test_document_totals_are_exact_and_follow_currency_minor_units():
    result = doc([("3", "0.10"), ("2", "0.20")])
    assert result["total"] == "0.7000" and result["valid"]
    assert doc([("1", "99.5")], minor=0)["total"] == "100.0000"


def test_document_base_uses_the_functional_currency():
    result = doc([("10.55", "1")], rate="150.127", functional=0)
    assert result["lines"][0]["base_amount"] == "1584.0000"


def test_document_rejects_empty_and_zero_lines():
    assert "NO_LINES" in [e["code"] for e in doc([])["errors"]]
    assert "NOT_POSITIVE" in [e["code"] for e in doc([("0", "5")])["errors"]]


def test_credit_limit_counts_existing_exposure():
    assert doc([("1", "60")], credit_limit="100", exposure="50")["over_credit_limit"] is True
    assert doc([("1", "50")], credit_limit="100", exposure="50")["over_credit_limit"] is False
    assert doc([("1", "60")])["over_credit_limit"] is False


def test_receipt_in_full_debits_bank_and_credits_control():
    result = settle("100", [alloc("100", "100")])
    assert result["valid"] and balanced(result)
    assert [e["role"] for e in result["entries"]] == ["BANK", "CONTROL"]
    assert result["entries"][0]["base_debit"] == "100.0000"
    assert result["entries"][1]["base_credit"] == "100.0000"
    assert result["fx_difference"] == "0.0000"


def test_vendor_payment_mirrors_the_receipt():
    result = settle("100", [alloc("100", "100")], side="CREDIT")
    assert result["entries"][0]["base_credit"] == "100.0000"
    assert result["entries"][1]["base_debit"] == "100.0000"


def test_rate_movement_on_a_receipt_is_a_gain():
    result = settle("100", [alloc("100", "100", rate="1.10", base="110")], rate="1.20")
    assert result["fx_difference"] == "10.0000" and balanced(result)
    fx = next(e for e in result["entries"] if e["role"] == "FX")
    assert fx["base_credit"] == "10.0000"


def test_rate_movement_on_a_vendor_payment_is_a_loss():
    result = settle("100", [alloc("100", "100", rate="1.10", base="110")], side="CREDIT", rate="1.20")
    fx = next(e for e in result["entries"] if e["role"] == "FX")
    assert fx["base_debit"] == "10.0000" and balanced(result)


def test_full_settlement_clears_the_exact_base_despite_rounding():
    # 1/3 settled at a rate where partial rounding would leave a cent behind.
    result = settle("33.33", [alloc("33.33", "33.33", rate="1.5", base="50.01")], rate="1.5")
    assert result["allocations"][0]["base_amount"] == "50.0100"
    assert balanced(result)


def test_unapplied_cash_is_kept_at_the_payment_rate():
    result = settle("150", [alloc("100", "100")])
    assert result["unapplied"] == "50.0000" and result["unapplied_base"] == "50.0000"
    assert balanced(result)


def test_over_allocation_is_refused():
    assert "OVER_ALLOCATED" in [e["code"] for e in settle("100", [alloc("100", "90")])["errors"]]
    assert "OVER_APPLIED" in [e["code"] for e in settle("50", [alloc("100", "100")])["errors"]]


def test_credit_note_nets_against_an_invoice_without_cash():
    result = settle("0", [alloc("40", "100"), alloc("40", "40", direction=-1, document_id="cn")])
    assert result["valid"] and balanced(result)
    assert result["unapplied"] == "0.0000"
    assert [e["role"] for e in result["entries"]] == ["CONTROL", "CONTROL"]


def test_empty_settlement_is_refused():
    assert "EMPTY" in [e["code"] for e in settle("0", [])["errors"]]


def item(due, total="100", allocated="0", direction=1, party="p1"):
    return {
        "party_id": party, "party_code": party, "party_name": party, "document_id": f"{party}-{due}-{total}",
        "number": "INV", "type_label": "Invoice", "document_date": "2026-01-01", "due_date": due,
        "direction": direction, "currency": "USD", "total": total, "allocated": allocated,
        "base_total": total, "base_allocated": allocated,
    }


def test_aging_buckets_by_days_past_due_and_skips_settled_items():
    result = aging(AgingRequest(as_of="2026-03-31", buckets=BUCKETS, items=[
        item("2026-04-30"), item("2026-03-15"), item("2026-01-01"), item("2026-03-01", allocated="100"),
    ]))
    assert result["totals"] == {"Not due": "100.0000", "1-30": "100.0000", "Older": "100.0000"}
    assert result["total"] == "300.0000" and len(result["items"]) == 3


def test_due_today_is_not_overdue():
    result = aging(AgingRequest(as_of="2026-03-31", buckets=BUCKETS, items=[item("2026-03-31")]))
    assert result["totals"]["Not due"] == "100.0000"


def test_credit_notes_reduce_the_balance():
    result = aging(AgingRequest(as_of="2026-03-31", buckets=BUCKETS, items=[item("2026-03-15"), item("2026-03-16", total="30", direction=-1)]))
    assert result["total"] == "70.0000"


def test_reconcile_understands_each_ledger_side():
    assert reconcile(ReconcileRequest(subledger_total="100", control_debit="150", control_credit="50", control_side="DEBIT"))["reconciled"]
    result = reconcile(ReconcileRequest(subledger_total="90", control_debit="50", control_credit="150", control_side="CREDIT"))
    assert not result["reconciled"] and result["difference"] == "-10.0000"


def book(line_id, day, debit="0", credit="0"):
    return {"id": line_id, "journal_date": day, "number": line_id, "narration": "x", "txn_debit": debit, "txn_credit": credit}


def stmt(line_id, day, amount):
    return {"id": line_id, "line_date": day, "description": "x", "amount": amount}


def test_bank_match_needs_exact_amount_within_the_window():
    result = bank_match(MatchRequest(tolerance_days=3, statement_lines=[
        stmt("s1", "2026-03-10", "100"), stmt("s2", "2026-03-10", "-50"), stmt("s3", "2026-03-10", "77"),
    ], book_lines=[book("b1", "2026-03-12", debit="100"), book("b2", "2026-03-09", credit="50"), book("b3", "2026-03-20", debit="77")]))
    assert result["pairs"] == [
        {"statement_line_id": "s1", "journal_line_id": "b1"},
        {"statement_line_id": "s2", "journal_line_id": "b2"},
    ]


def test_bank_match_uses_each_book_line_once_and_prefers_the_closest_date():
    result = bank_match(MatchRequest(tolerance_days=5, statement_lines=[
        stmt("s1", "2026-03-10", "100"), stmt("s2", "2026-03-11", "100"),
    ], book_lines=[book("far", "2026-03-14", debit="100"), book("near", "2026-03-10", debit="100")]))
    assert result["pairs"] == [
        {"statement_line_id": "s1", "journal_line_id": "near"},
        {"statement_line_id": "s2", "journal_line_id": "far"},
    ]


def test_bank_summary_reconciles_after_timing_items():
    result = bank_summary(BankSummaryRequest(
        opening_balance="1000", statement_total="470", book_debit="1600", book_credit="100",
        unmatched_statement=["-30"], unmatched_book=[],
    ))
    assert result["statement_balance"] == "1470.0000"
    assert result["adjusted_book_balance"] == "1470.0000"
    assert result["reconciled"]


def test_bank_summary_shows_a_real_difference():
    result = bank_summary(BankSummaryRequest(
        opening_balance="0", statement_total="100", book_debit="90", book_credit="0",
        unmatched_statement=[], unmatched_book=[],
    ))
    assert not result["reconciled"] and result["difference"] == "10.0000"
