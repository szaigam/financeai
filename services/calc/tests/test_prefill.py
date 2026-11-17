"""Model forms filled from the company: every value comes from a named source, and a missing source is reported with
its reason, never filled with zero."""
from decimal import Decimal

from app.plugins.corporate import PrefillRequest, prefill

FIELDS = [
    {"key": "acquirer_net_income", "type": "amount", "source": "measure:net_income"},
    {"key": "acquirer_shares", "type": "number", "source": "assumption:shares_outstanding"},
    {"key": "risk_free_rate", "type": "percent", "source": "assumption:risk_free_rate"},
    {"key": "tax_rate", "type": "percent", "source": "derived:effective_tax_rate"},
    {"key": "cost_of_debt", "type": "percent", "source": "derived:cost_of_debt"},
    {"key": "equity_value", "type": "amount", "source": "derived:market_capitalisation"},
    {"key": "offer_value", "type": "amount"},
]


def run(measures, assumptions):
    return prefill(PrefillRequest(measures=measures, assumptions=assumptions, fields=FIELDS))


def test_fills_from_ledger_and_assumptions():
    out = run({"net_income": "90", "profit_before_tax": "120", "tax": "30", "total_debt": "200", "finance_cost": "16"},
              {"shares_outstanding": "1000", "risk_free_rate": "0.045", "share_price": "12.5"})
    v = out["values"]
    assert v == {"acquirer_net_income": "90", "acquirer_shares": "1000", "risk_free_rate": "4.5", "tax_rate": "25",
                 "cost_of_debt": "8", "equity_value": "12500"}
    assert out["missing"] == []
    assert "offer_value" not in v  # no source: the target's figure is the user's to enter


def test_missing_sources_are_named_not_zero():
    out = run({"net_income": None, "profit_before_tax": "-5", "tax": "0", "total_debt": "0", "finance_cost": "0"}, {})
    assert out["values"] == {}
    reasons = {m["key"]: m["reason"] for m in out["missing"]}
    assert "no profit before tax" in reasons["tax_rate"]
    assert "no debt" in reasons["cost_of_debt"]
    assert "not set" in reasons["acquirer_shares"]
    assert Decimal(len(reasons)) == 6
