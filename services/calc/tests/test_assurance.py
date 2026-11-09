from decimal import Decimal as D

from app.plugins import assurance as a
from app.plugins.corporate import ModelRequest, run_model


def test_provision_matrix_by_hand():
    # 1000 at 1% = 10, 500 at 10% = 50, a credit balance carries nothing. Required 60, existing 25, charge 35.
    out = a.expected_credit_loss(a.EclRequest(
        buckets=[{"label": "Not due", "exposure": "1000", "rate_percent": "1"}, {"label": "Late", "exposure": "500", "rate_percent": "10"}, {"label": "Credit", "exposure": "-200", "rate_percent": "50"}],
        existing_allowance="25", minor_units=2,
    ))
    assert out["required"] == "60.0000"
    assert out["adjustment"] == "35.0000"
    assert out["lines"][2]["allowance"] == "0.0000"


def test_allowance_release_is_negative():
    out = a.expected_credit_loss(a.EclRequest(buckets=[{"label": "x", "exposure": "100", "rate_percent": "10"}], existing_allowance="50", minor_units=2))
    assert out["adjustment"] == "-40.0000"


def test_concentration_ignores_credit_balances():
    out = a.concentration(a.ConcentrationRequest(rows=[{"name": "A", "amount": "750"}, {"name": "B", "amount": "250"}, {"name": "C", "amount": "-100"}], top=1))
    assert out["total"] == "1000.0000"
    assert out["top_share_percent"] == "75.00"
    assert [r["name"] for r in out["rows"]] == ["A", "B"]


def test_concentration_with_nothing_owed_has_no_share():
    assert a.concentration(a.ConcentrationRequest(rows=[], top=5))["top_share_percent"] is None


def test_sampling_is_reproducible_and_depends_on_the_seed():
    population = [f"j{i}" for i in range(200)]
    first = a.sample(a.SampleRequest(population=population, size=10, seed="2026-audit"))
    again = a.sample(a.SampleRequest(population=list(reversed(population)), size=10, seed="2026-audit"))
    other = a.sample(a.SampleRequest(population=population, size=10, seed="another"))
    assert first["selected"] == again["selected"]
    assert first["selected"] != other["selected"]
    assert len(set(first["selected"])) == 10
    assert first["population_size"] == 200


def test_sample_larger_than_population_takes_everything():
    assert len(a.sample(a.SampleRequest(population=["a", "b"], size=9, seed="s"))["selected"]) == 2


def test_substantiation_flags_what_lacks_support():
    out = a.substantiation(a.SubstantiationRequest(rows=[
        {"id": "a", "ledger_balance": "100", "supported_balance": "100"}, {"id": "b", "ledger_balance": "100", "supported_balance": "90"}, {"id": "c", "ledger_balance": "100"},
    ]))
    assert [r["agrees"] for r in out["rows"]] == [True, False, False]
    assert out["rows"][1]["difference"] == "10.0000"
    assert out["rows"][2]["difference"] is None
    assert out["unsupported"] == 2


def test_value_at_risk_by_hand():
    # Ten returns, 90%: worst is the observed quantile at index 1 of the sorted list, -3%, on 1000 = 30. Shortfall averages -5 and -3 = 40.
    out = run_model(ModelRequest(engine="VAR", assumptions={"returns": "-5,-3,-1,0,1,1,2,2,3,4", "position_value": "1000", "confidence": "90"}))
    figures = {f["label"]: f["value"] for f in out["summary"]}
    assert figures["Historical value at risk"] == "30.00"
    assert figures["Expected shortfall"] == "40.00"
    assert D(figures["Parametric value at risk"]) > 0
    assert any("No market data" in w for w in out["warnings"])


def test_value_at_risk_refuses_an_unknown_confidence():
    assert run_model(ModelRequest(engine="VAR", assumptions={"returns": "1,2", "position_value": "1", "confidence": "97"}))["valid"] is False
