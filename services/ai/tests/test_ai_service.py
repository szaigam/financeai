import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert data["service"] == "FinAI-PIP"

def test_models_registry():
    response = client.get("/models")
    assert response.status_code == 200
    models = response.json()
    assert len(models) >= 3
    # Check default model
    default_model = next((m for m in models if m["is_default"]), None)
    assert default_model is not None
    assert "qwen" in default_model["id"].lower()

def test_inference_execution():
    payload = {
        "messages": [
            {"role": "user", "content": "Explain gross profit margin."}
        ],
        "temperature": 0.1,
        "max_tokens": 512
    }
    response = client.post("/inference", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["content"] != ""
    assert data["latency_ms"] >= 0

def test_rag_ingest_and_query_tenant_isolation():
    # Ingest doc for Tenant A
    client.post("/rag/ingest", json={
        "tenant_id": "tenant-alpha",
        "entity_id": "entity-1",
        "document_id": "doc-credit-facility",
        "text": "The Revolving Credit Facility limit is $15,000,000 bearing SOFR + 250bps interest."
    })

    # Ingest doc for Tenant B
    client.post("/rag/ingest", json={
        "tenant_id": "tenant-beta",
        "entity_id": "entity-2",
        "document_id": "doc-secret-payroll",
        "text": "Executive compensation pool is strictly confidential for Tenant B."
    })

    # Search as Tenant A
    res_a = client.post("/rag/query", json={
        "tenant_id": "tenant-alpha",
        "query": "Credit facility limit",
        "top_k": 3
    })
    assert res_a.status_code == 200
    data_a = res_a.json()
    assert data_a["total_found"] == 1
    assert "15,000,000" in data_a["results"][0]["content"]

    # Verify Tenant B cannot retrieve Tenant A data
    res_b = client.post("/rag/query", json={
        "tenant_id": "tenant-beta",
        "query": "Credit facility limit",
        "top_k": 3
    })
    assert res_b.status_code == 200
    data_b = res_b.json()
    assert data_b["total_found"] == 0 # Fully isolated!

def test_all_specialist_agents_execution():
    agents = [
        "cfo", "accountant", "analyst", "fpa", "auditor", "tax", "treasury", "valuation", "banking",
        "controller", "risk", "cost_accountant", "working_capital"
    ]
    for code in agents:
        payload = {
            "agent_code": code,
            "tenant_id": "tenant-test",
            "entity_id": "entity-test",
            "user_id": "user-test",
            "question": f"Provide your specialist briefing as {code}.",
            "context_data": {
                "cash_balance": "2500000.00",
                "monthly_burn": "120000.00",
                "revenue": "8000000.00",
                "cogs": "4200000.00"
            }
        }
        res = client.post("/agents/execute", json=payload)
        assert res.status_code == 200
        data = res.json()
        assert data["agent_code"] == code
        assert data["content"] != ""
        assert len(data["sources"]) > 0

def test_multi_agent_collaboration():
    payload = {
        "tenant_id": "tenant-corp",
        "entity_id": "entity-india",
        "user_id": "user-director",
        "investment_amount": 150000000,
        "currency": "INR"
    }
    res = client.post("/agents/collaborate", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "VERIFIED_AFFORDABILITY_DECISION"
    assert len(data["participating_agents"]) == 4
    assert len(data["audit_trail"]) == 3
    assert data["decision_report"] != ""

def test_telemetry():
    res = client.get("/telemetry/summary")
    assert res.status_code == 200
    data = res.json()
    assert data["total_inferences"] > 0
    assert data["system_status"] == "HEALTHY"


def test_fallback_states_no_unsupported_facts():
    """Without a model the service may only repeat the engine's figures; it must not assess the company."""
    from app.agents.reasoning import FinancialReasoningEngine

    question = "Is our cash runway healthy and are covenants met?"
    tool = "Tool Results:\n{\"cash\": \"818000.0000\", \"currency\": \"INR\"}"
    answer = FinancialReasoningEngine.synthesize("", question + "\n\n" + tool, question + "\n\n" + tool)
    assert "818000.0000" in answer
    assert "No language model is available" in answer
    for claim in ["within safe covenants", "stable financial standing", "Suspense accounts", "Total Debits equal", "sufficient headroom", "$"]:
        assert claim not in answer, claim

    empty = FinancialReasoningEngine.synthesize("", question, question)
    assert "No figures were retrieved" in empty
