"""Hand-checked figures for project accounting and payroll journals."""
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.plugins import payroll, projects

app = FastAPI()
app.include_router(projects.router)
app.include_router(payroll.router)
client = TestClient(app)


def post(path: str, body: dict) -> dict:
    res = client.post(path, json=body)
    assert res.status_code == 200, res.text
    return res.json()


def recognise(**kw) -> dict:
    body = {
        "functional_minor_units": 2, "method": "COST_TO_COST", "contract_value": "1000.00", "cumulative_cost": "300.00",
        "estimated_total_cost": "800.00", "revenue_in_ledger": "0", "contract_asset_in_ledger": "0", "contract_liability_in_ledger": "0",
    }
    return post("/v1/projects/recognition", {**body, **kw})


def test_amounts_must_be_strings():
    res = client.post("/v1/projects/allocation", json={"functional_minor_units": 2, "pool": 100, "weight_lines": []})
    assert res.status_code == 422


def test_labour_allocation_multiplies_hours_by_rate():
    out = post("/v1/projects/allocation", {
        "functional_minor_units": 2,
        "quantity_lines": [{"key": "a", "quantity": "12.5", "unit_rate": "40.10"}, {"key": "b", "quantity": "3", "unit_rate": "33.335"}],
    })
    # 12.5 x 40.10 = 501.25; 3 x 33.335 = 100.005 rounds half up to 100.01
    assert [l["amount"] for l in out["lines"]] == ["501.2500", "100.0100"]
    assert out["total"] == "601.2600"


def test_indirect_pool_shares_add_back_exactly():
    out = post("/v1/projects/allocation", {
        "functional_minor_units": 2, "pool": "100.00",
        "weight_lines": [{"key": "a", "weight": "1"}, {"key": "b", "weight": "1"}, {"key": "c", "weight": "1"}],
    })
    assert [l["amount"] for l in out["lines"]] == ["33.3300", "33.3300", "33.3400"]
    assert out["total"] == "100.0000"


def test_indirect_pool_refuses_no_weight():
    out = post("/v1/projects/allocation", {"functional_minor_units": 2, "pool": "100.00", "weight_lines": [{"key": "a", "weight": "0"}]})
    assert out["valid"] is False


def test_zero_weight_line_gets_nothing_and_remainder_goes_to_last_weighted():
    out = post("/v1/projects/allocation", {
        "functional_minor_units": 0, "pool": "100",
        "weight_lines": [{"key": "a", "weight": "2"}, {"key": "b", "weight": "1"}, {"key": "c", "weight": "0"}],
    })
    assert [l["amount"] for l in out["lines"]] == ["67.0000", "33.0000", "0.0000"]


def test_cost_to_cost_unbilled_gives_contract_asset():
    out = recognise()
    # 300 / 800 = 37.5%; 1000 x 37.5% = 375 earned, nothing billed
    assert out["percent_complete"] == "37.5000"
    assert out["cumulative_revenue"] == "375.0000"
    assert out["contract_asset"] == "375.0000"
    assert out["contract_liability"] == "0.0000"
    assert out["entries"] == [
        {"role": "CONTRACT_ASSET", "debit": "375.0000", "credit": "0.0000"},
        {"role": "REVENUE", "debit": "0.0000", "credit": "375.0000"},
    ]


def test_billing_ahead_of_earned_gives_contract_liability():
    out = recognise(revenue_in_ledger="500.00")
    # 500 billed through invoices, 375 earned: revenue comes down 125 into a liability
    assert out["billed_to_date"] == "500.0000"
    assert out["contract_liability"] == "125.0000"
    assert out["revenue_adjustment"] == "-125.0000"
    assert out["entries"] == [
        {"role": "CONTRACT_LIABILITY", "debit": "0.0000", "credit": "125.0000"},
        {"role": "REVENUE", "debit": "125.0000", "credit": "0.0000"},
    ]


def test_position_swings_from_liability_to_asset():
    # Ledger: 500 billed, less 125 deferred = 375 revenue. Then 200 more billed = 575; costs reach 720 = 90% = 900 earned.
    out = recognise(cumulative_cost="720.00", revenue_in_ledger="575.00", contract_liability_in_ledger="125.00")
    assert out["billed_to_date"] == "700.0000"
    assert out["contract_asset"] == "200.0000"
    assert out["contract_liability"] == "0.0000"
    assert out["revenue_adjustment"] == "325.0000"
    debits = sum(Decimal(e["debit"]) for e in out["entries"])
    credits = sum(Decimal(e["credit"]) for e in out["entries"])
    assert debits == credits == Decimal("325")


def test_percent_never_exceeds_one_hundred():
    out = recognise(cumulative_cost="900.00")
    assert out["percent_complete"] == "100.0000"
    assert out["cumulative_revenue"] == "1000.0000"


def test_survey_method_uses_entered_percent():
    out = recognise(method="SURVEY", estimated_total_cost=None, surveyed_percent="25")
    assert out["cumulative_revenue"] == "250.0000"


def test_survey_refuses_out_of_range():
    assert recognise(method="SURVEY", surveyed_percent="101")["valid"] is False


def test_cost_to_cost_needs_estimate():
    assert recognise(estimated_total_cost="0")["valid"] is False


def test_loss_making_contract_is_flagged():
    assert recognise(estimated_total_cost="1200.00")["expected_loss"] == "200.0000"


def test_profitability_margin_budget_and_flags():
    out = post("/v1/projects/profitability", {
        "warning_percent": "90",
        "rows": [{
            "id": "p", "revenue": "1000.00", "budget_revenue": "1200.00",
            "classes": [
                {"code": "LABOUR", "label": "Labour", "is_direct": True, "budget": "400", "actual": "450"},
                {"code": "MATERIAL", "label": "Materials", "is_direct": True, "budget": "200", "actual": "100"},
                {"code": "INDIRECT", "label": "Indirect", "is_direct": False, "budget": "100", "actual": "95"},
            ],
        }],
    })
    row = out["rows"][0]
    assert row["direct_cost"] == "550.0000"
    assert row["indirect_cost"] == "95.0000"
    assert row["gross_margin"] == "450.0000"
    assert row["net_margin"] == "355.0000"
    assert row["net_margin_percent"] == "35.50"
    assert row["budget_cost"] == "700.0000"
    assert row["budget_variance"] == "55.0000"
    assert row["budget_used_percent"] == "92.14"  # 645 / 700
    assert row["flag"] == "WARNING"
    assert [c["flag"] for c in row["classes"]] == ["OVERRUN", "ON_TRACK", "WARNING"]


def test_cost_without_budget_is_an_overrun_and_margin_without_revenue_is_undefined():
    out = post("/v1/projects/profitability", {
        "warning_percent": "90",
        "rows": [{"id": "p", "revenue": "0", "budget_revenue": "0", "classes": [{"code": "L", "label": "L", "is_direct": True, "budget": "0", "actual": "5"}]}],
    })
    assert out["rows"][0]["flag"] == "OVERRUN"
    assert out["rows"][0]["net_margin_percent"] is None
    assert out["rows"][0]["budget_used_percent"] is None


def test_cash_flow_takes_tagged_share_of_a_settled_document():
    out = post("/v1/projects/cash-flow", {"rows": [
        {"month": "2026-02", "source": "AR", "direction": 1, "amount": "550.00", "tagged": "500.00", "whole": "1100.00"},
        {"month": "2026-01", "source": "EXPENSE", "direction": -1, "amount": "80.00"},
        {"month": "2026-02", "source": "JOURNAL", "direction": 1, "amount": "-30.00"},
    ]})
    # 550 x 500 / 1100 = 250 in; -30 of inflow direction is a 30 outflow
    assert out["months"] == [
        {"month": "2026-01", "inflow": "0.0000", "outflow": "80.0000", "net": "-80.0000", "cumulative": "-80.0000"},
        {"month": "2026-02", "inflow": "250.0000", "outflow": "30.0000", "net": "220.0000", "cumulative": "140.0000"},
    ]
    assert out["net"] == "140.0000"


def payroll_lines(**overrides):
    return [
        {"employee_id": "e1", "type": "EARNING", "amount": "5000.00", "expense_account_id": "salary"},
        {"employee_id": "e1", "type": "EARNING", "amount": "250.50", "expense_account_id": "salary"},
        {"employee_id": "e1", "type": "DEDUCTION", "amount": "800.25", "liability_account_id": "withheld"},
        {"employee_id": "e1", "type": "EMPLOYER_CONTRIBUTION", "amount": "400.00", "expense_account_id": "contrib", "liability_account_id": "withheld"},
        {"employee_id": "e2", "type": "EARNING", "amount": "3000.00", "expense_account_id": "salary"},
        {"employee_id": "e2", "type": "DEDUCTION", "amount": "0", "liability_account_id": "withheld"},
        {"employee_id": "e2", "type": "EMPLOYER_CONTRIBUTION", "amount": "0", "expense_account_id": "contrib", "liability_account_id": "withheld"},
    ]


def test_payroll_gross_net_and_journal_lines():
    out = post("/v1/payroll/run", {"lines": payroll_lines()})
    assert out["valid"] is True
    assert out["gross"] == "8250.5000"
    assert out["deductions"] == "800.2500"
    assert out["contributions"] == "400.0000"
    assert out["net_pay"] == "7450.2500"
    assert out["employer_cost"] == "8650.5000"
    assert out["employees"][0]["net_pay"] == "4450.2500"
    assert out["entries"] == [
        {"account_id": "contrib", "debit": "400.0000", "credit": "0.0000"},
        {"account_id": "salary", "debit": "8250.5000", "credit": "0.0000"},
        {"account_id": "withheld", "debit": "0.0000", "credit": "1200.2500"},
    ]


def test_payroll_refuses_blank_amounts_because_nothing_is_computed():
    lines = payroll_lines()
    lines[2]["amount"] = None
    out = post("/v1/payroll/run", {"lines": lines})
    assert out["valid"] is False
    assert out["errors"][0]["code"] == "MISSING_AMOUNTS"


def test_payroll_refuses_negative_net():
    out = post("/v1/payroll/run", {"lines": [
        {"employee_id": "e1", "type": "EARNING", "amount": "100", "expense_account_id": "a"},
        {"employee_id": "e1", "type": "DEDUCTION", "amount": "100.01", "liability_account_id": "b"},
    ]})
    assert out["errors"][0]["code"] == "NEGATIVE_NET"


def test_payroll_refuses_all_zero():
    out = post("/v1/payroll/run", {"lines": [{"employee_id": "e1", "type": "EARNING", "amount": "0", "expense_account_id": "a"}]})
    assert out["errors"][0]["code"] == "EMPTY"
