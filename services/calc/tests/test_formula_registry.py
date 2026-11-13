from decimal import Decimal
import pytest
from fastapi import HTTPException

from app.plugins import formula_registry as fr


def _sample_defs() -> list[fr.FormulaDefinitionIn]:
    return [
        fr.FormulaDefinitionIn(
            formula_id="INP-007", metric_key="gross_profit", name="Gross Profit",
            expression_spec={"op": "sub", "args": [{"var": "revenue"}, {"var": "cogs"}]},
            dependencies=["revenue", "cogs"], precision_digits=2,
        ),
        fr.FormulaDefinitionIn(
            formula_id="INP-009", metric_key="ebitda", name="EBITDA",
            expression_spec={"op": "sub", "args": [{"var": "INP-007"}, {"var": "opex"}]},
            dependencies=["INP-007", "opex"], precision_digits=2,
        ),
        fr.FormulaDefinitionIn(
            formula_id="INP-012", metric_key="net_income", name="Net Income",
            expression_spec={"op": "sub", "args": [{"op": "sub", "args": [{"op": "sub", "args": [{"var": "INP-009"}, {"var": "depreciation"}]}, {"var": "finance_cost"}]}, {"var": "tax"}]},
            dependencies=["INP-009", "depreciation", "finance_cost", "tax"], precision_digits=2,
        ),
        fr.FormulaDefinitionIn(
            formula_id="INP-013", metric_key="eps", name="EPS",
            expression_spec={"op": "div", "args": [{"var": "INP-012"}, {"var": "shares_outstanding"}]},
            dependencies=["INP-012", "shares_outstanding"], precision_digits=4,
        ),
        fr.FormulaDefinitionIn(
            formula_id="RAT-VAL-06", metric_key="market_cap", name="Market Cap",
            expression_spec={"op": "mul", "args": [{"var": "share_price"}, {"var": "shares_outstanding"}]},
            dependencies=["share_price", "shares_outstanding"], precision_digits=2,
        ),
        fr.FormulaDefinitionIn(
            formula_id="RAT-VAL-03", metric_key="pe_ratio", name="P/E",
            expression_spec={"op": "div", "args": [{"var": "share_price"}, {"var": "INP-013"}]},
            dependencies=["share_price", "INP-013"], precision_digits=4,
        ),
        fr.FormulaDefinitionIn(
            formula_id="RAT-LIQ-01", metric_key="current_ratio", name="Current Ratio",
            expression_spec={"op": "div", "args": [{"var": "current_assets"}, {"var": "current_liabilities"}]},
            dependencies=["current_assets", "current_liabilities"], precision_digits=4,
        ),
    ]


def test_dag_validation_detects_cycles_duplicates_and_missing_refs():
    ok = fr.validate_dag(fr.DagValidateRequest(definitions=_sample_defs()))
    assert ok["valid"] is True
    assert ok["node_count"] == 7
    assert ok["execution_order"].index("INP-007") < ok["execution_order"].index("INP-009") < ok["execution_order"].index("INP-013") < ok["execution_order"].index("RAT-VAL-03")

    cyc_defs = [
        fr.FormulaDefinitionIn(formula_id="INP-A", metric_key="a", expression_spec={"var": "INP-B"}, dependencies=["INP-B"]),
        fr.FormulaDefinitionIn(formula_id="INP-B", metric_key="b", expression_spec={"var": "INP-A"}, dependencies=["INP-A"]),
    ]
    bad = fr.validate_dag(fr.DagValidateRequest(definitions=cyc_defs))
    assert bad["valid"] is False
    assert set(bad["circular_dependencies"]) == {"INP-A", "INP-B"}

    with pytest.raises(HTTPException) as exc:
        fr.impact(fr.ImpactRequest(definitions=cyc_defs, changed_keys=["share_price"]))
    assert exc.value.status_code == 422

    miss_defs = [
        fr.FormulaDefinitionIn(formula_id="RAT-X", metric_key="x", expression_spec={"var": "INP-999"}, dependencies=["INP-999"]),
    ]
    mres = fr.validate_dag(fr.DagValidateRequest(definitions=miss_defs))
    assert mres["valid"] is False
    assert mres["missing_formula_refs"] == [{"formula_id": "RAT-X", "missing_ref": "INP-999"}]


def test_incremental_impact_and_execution_parity():
    defs = _sample_defs()
    imp = fr.impact(fr.ImpactRequest(definitions=defs, changed_keys=["share_price"]))
    assert imp["affected_formula_ids"] == ["RAT-VAL-06", "RAT-VAL-03"]
    assert "RAT-LIQ-01" not in imp["affected_formula_ids"]

    # Missing share_price marks valuation formulas INCOMPLETE rather than zeroing
    inc = fr.execute_dag(fr.ExecuteDagRequest(
        definitions=defs,
        inputs={"revenue": "1520500", "cogs": "700000", "opex": "265000", "depreciation": "5000", "finance_cost": "49500", "tax": "125250", "current_assets": "1775000", "current_liabilities": "124250"},
        assumptions={"shares_outstanding": "100000"},
    ))
    by_id = {r["formula_id"]: r for r in inc["results"]}
    assert by_id["INP-012"]["result"] == "375750.00"
    assert by_id["INP-013"]["result"] == "3.7575"
    assert by_id["RAT-VAL-06"]["status"] == "INCOMPLETE"
    assert by_id["RAT-VAL-06"]["missing_dependencies"] == ["share_price"]

    # Incremental recalculation when share_price=45 arrives reuses prior INP-013
    full_inc = fr.execute_dag(fr.ExecuteDagRequest(
        definitions=defs,
        inputs={"current_assets": "1775000"},
        assumptions={"share_price": "45", "shares_outstanding": "100000"},
        prior_results={"INP-013": "3.7575", "eps": "3.7575"},
        changed_keys=["share_price"],
    ))
    assert full_inc["scope_count"] == 2
    by_inc = {r["formula_id"]: r for r in full_inc["results"]}
    assert by_inc["RAT-VAL-06"]["result"] == "4500000.00"
    assert by_inc["RAT-VAL-03"]["result"] == "11.9760"
