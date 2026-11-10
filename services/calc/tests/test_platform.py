from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.plugins.platform import (
    BalanceCheckRequest,
    InvoiceTotalRequest,
    ProrationRequest,
    balance_check,
    invoice_total,
    proration,
)


def test_balance_check_is_exact():
    result = balance_check(BalanceCheckRequest(groups=[
        {"key": "a", "debits": ["0.1", "0.2"], "credits": ["0.3"]},
        {"key": "b", "debits": ["100.0000"], "credits": ["99.9999"]},
    ]))
    assert result["groups"][0]["balanced"] is True
    assert result["groups"][1]["balanced"] is False
    assert result["groups"][1]["difference"] == "0.0001"
    assert result["balanced"] is False


def test_balance_check_rejects_json_numbers():
    with pytest.raises(ValidationError):
        BalanceCheckRequest(groups=[{"key": "a", "debits": [1.5], "credits": []}])


def test_invoice_total_with_tax():
    result = invoice_total(InvoiceTotalRequest(subtotal="99.0000", tax_rate_percent="10", minor_units=2))
    assert result == {"subtotal": "99.0000", "tax_amount": "9.9000", "total": "108.9000", "amount_minor": "10890"}


def test_invoice_tax_rounds_half_up_to_the_minor_unit():
    # 1.05 * 5% = 0.0525, which rounds to 0.05; 1.10 * 5% = 0.055, which rounds up to 0.06.
    assert invoice_total(InvoiceTotalRequest(subtotal="1.05", tax_rate_percent="5", minor_units=2))["tax_amount"] == "0.0500"
    assert invoice_total(InvoiceTotalRequest(subtotal="1.10", tax_rate_percent="5", minor_units=2))["tax_amount"] == "0.0600"


def test_zero_decimal_currency_charges_whole_units():
    result = invoice_total(InvoiceTotalRequest(subtotal="1000", tax_rate_percent="8.25", minor_units=0))
    assert result["tax_amount"] == "83.0000"  # 82.5 rounds up
    assert result["amount_minor"] == "1083"


def test_three_decimal_currency():
    result = invoice_total(InvoiceTotalRequest(subtotal="10.125", tax_rate_percent="0", minor_units=3))
    assert result["amount_minor"] == "10125"
    assert Decimal(result["total"]) == Decimal("10.125")


def prorate(**over):
    base = {"paid_subtotal": "300", "target_price": "600", "period_start": "2026-11-01", "renews_on": "2026-12-01", "on": "2026-11-21", "minor_units": 2}
    return proration(ProrationRequest(**{**base, **over}))


def test_proration_charges_the_difference_for_the_days_left():
    # 10 of 30 days left: 100 of the 300 paid is unused; the new plan costs 200 for those days; 100 is owed.
    r = prorate()
    assert (r["days_in_period"], r["days_remaining"]) == (30, 10)
    assert (r["unused_credit"], r["new_plan_cost"], r["net_payable"], r["net_credit"]) == ("100.0000", "200.0000", "100.0000", "0.0000")


def test_proration_credits_a_downgrade_and_rounds_half_up():
    r = prorate(target_price="100", on="2026-11-30")  # 1 day left: unused 10.00, new 3.333 -> 3.33
    assert (r["unused_credit"], r["new_plan_cost"], r["net"], r["net_credit"]) == ("10.0000", "3.3300", "-6.6700", "6.6700")


def test_proration_after_the_period_has_nothing_left():
    r = prorate(on="2026-12-05")
    assert r["days_remaining"] == 0 and r["net"] == "0.0000"
