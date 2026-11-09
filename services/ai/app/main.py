import time
from fastapi import FastAPI, HTTPException, Query
from typing import List, Dict, Any, Optional
from app.config import settings
from app.schemas import (
    ModelInfo, InferenceRequest, InferenceResponse,
    RAGQueryRequest, RAGQueryResponse,
    AgentExecutionRequest, AgentExecutionResponse
)
from app.adapters.registry import model_registry
from app.adapters.router import inference_router
from app.rag.retrieval import vector_index
from app.agents.orchestrator import agent_orchestrator, AGENT_SPECS
from app.agents.collaboration import collaboration_service
from app.monitoring.telemetry import inference_monitor

app = FastAPI(
    title="FinAI Private Intelligence Platform (FinAI-PIP) Service",
    description="Independent Financial LLM & Specialist Agent Service",
    version="1.0.0"
)

@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "FinAI-PIP",
        "runtime": "CPU_LOCAL",
        "timestamp": time.time()
    }

# --- MODEL REGISTRY & MANAGEMENT ---

@app.get("/models", response_model=List[ModelInfo])
async def list_models():
    return model_registry.list_models()

@app.post("/models", response_model=ModelInfo)
async def register_model(model: ModelInfo):
    return model_registry.register_model(model)

@app.patch("/models/{model_id}/status")
async def toggle_model_status(model_id: str, is_active: bool = Query(...)):
    success = model_registry.set_active(model_id, is_active)
    if not success:
        raise HTTPException(status_code=404, detail="Model not found")
    return {"model_id": model_id, "is_active": is_active}

# --- DIRECT INFERENCE ---

@app.post("/inference", response_model=InferenceResponse)
async def run_inference(request: InferenceRequest, tenant_id: str = "system"):
    res = await inference_router.route_and_generate(request)
    inference_monitor.record_inference(
        model_id=res.model_id,
        prompt_tokens=res.prompt_tokens,
        completion_tokens=res.completion_tokens,
        latency_ms=res.latency_ms,
        tenant_id=tenant_id,
        is_fallback=res.is_fallback,
        execution_mode=res.execution_mode,
        provider_status=res.provider_status
    )
    return res

# --- RAG RETRIEVAL & INGESTION ---

@app.post("/rag/ingest")
async def ingest_document(payload: Dict[str, Any]):
    tenant_id = payload.get("tenant_id")
    document_id = payload.get("document_id")
    text = payload.get("text")
    entity_id = payload.get("entity_id")
    metadata = payload.get("metadata", {})
    if not tenant_id or not document_id or not text:
        raise HTTPException(status_code=422, detail="Missing tenant_id, document_id, or text")
    
    chunks = vector_index.ingest_document(
        tenant_id=tenant_id,
        document_id=document_id,
        text=text,
        entity_id=entity_id,
        metadata=metadata
    )
    return {"status": "ingested", "chunk_count": len(chunks), "document_id": document_id}

@app.post("/rag/purge")
async def purge_documents(payload: Dict[str, Any]):
    tenant_id = payload.get("tenant_id")
    entity_id = payload.get("entity_id")
    document_ids = payload.get("document_ids") or []
    if not tenant_id or (not entity_id and not document_ids):
        raise HTTPException(status_code=422, detail="Give tenant_id and an entity_id or document_ids")
    removed = vector_index.purge(tenant_id=tenant_id, entity_id=entity_id, document_ids=document_ids)
    return {"status": "purged", "removed": removed}

@app.post("/rag/query", response_model=RAGQueryResponse)
async def query_rag(request: RAGQueryRequest):
    return vector_index.search(request)

# --- SPECIALIST AGENTS ---

@app.get("/agents")
async def list_agents():
    return [
        {
            "code": code,
            "title": spec["title"],
            "required_permission": spec["required_permission"],
            "system_prompt": spec["system_prompt"]
        }
        for code, spec in AGENT_SPECS.items()
    ]

@app.post("/agents/execute", response_model=AgentExecutionResponse)
async def execute_agent(request: AgentExecutionRequest):
    res = await agent_orchestrator.execute(request)
    inference_monitor.record_inference(
        model_id="specialist-agent-qwen",
        prompt_tokens=res.input_tokens,
        completion_tokens=res.output_tokens,
        latency_ms=res.latency_ms,
        tenant_id=request.tenant_id,
        is_fallback=getattr(res, "is_fallback", False),
        execution_mode=getattr(res, "execution_mode", "LIVE"),
        provider_status=getattr(res, "provider_status", "AVAILABLE")
    )
    return res

@app.post("/agents/collaborate")
async def collaborate(payload: Dict[str, Any]):
    tenant_id = payload.get("tenant_id", "tenant-default")
    entity_id = payload.get("entity_id", "entity-default")
    user_id = payload.get("user_id", "user-default")
    amount = float(payload.get("investment_amount", 150000000))
    currency = payload.get("currency", "INR")
    return await collaboration_service.evaluate_investment_affordability(
        tenant_id=tenant_id,
        entity_id=entity_id,
        user_id=user_id,
        investment_amount=amount,
        investment_currency=currency
    )

# --- TELEMETRY & AUDIT ---

@app.get("/telemetry/summary")
async def get_telemetry():
    return inference_monitor.get_summary()

@app.get("/telemetry/dashboard")
async def get_telemetry_dashboard():
    return inference_monitor.get_dashboard()

@app.get("/telemetry/audit")
async def get_audit_log(limit: int = 50):
    return inference_monitor.get_audit_log(limit=limit)
