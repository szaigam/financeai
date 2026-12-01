from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class ModelProviderType(str, Enum):
    OLLAMA = "ollama"
    VLLM = "vllm"
    OPENAI = "openai"
    QWEN = "qwen"
    LOCAL_CPU = "local_cpu"
    FALLBACK = "fallback"

class ModelInfo(BaseModel):
    id: str
    name: str
    provider: ModelProviderType
    context_window: int = 8192
    quantization: str | None = "Q4_K_M"
    is_active: bool = True
    is_default: bool = False
    endpoint_url: str = "http://localhost:11434"
    parameters: dict[str, Any] = Field(default_factory=dict)

class ChatMessage(BaseModel):
    role: str # user, assistant, system, tool
    content: str
    name: str | None = None
    tool_call_id: str | None = None

class InferenceRequest(BaseModel):
    model_id: str | None = None
    messages: list[ChatMessage]
    temperature: float = 0.1
    max_tokens: int = 2048
    stream: bool = False
    tools: list[dict[str, Any]] | None = None

class InferenceResponse(BaseModel):
    model_id: str
    content: str
    prompt_tokens: int
    completion_tokens: int
    latency_ms: float
    tool_calls: list[dict[str, Any]] | None = None
    is_fallback: bool = False
    execution_mode: str = "LIVE"
    provider_status: str = "AVAILABLE"
    fallback_reason: str | None = None

class DocumentChunk(BaseModel):
    chunk_id: str
    tenant_id: str
    entity_id: str | None = None
    document_id: str
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    embedding: list[float] | None = None

class RAGQueryRequest(BaseModel):
    tenant_id: str
    entity_id: str | None = None
    query: str
    top_k: int = 5
    hybrid: bool = True

class RAGQueryResponse(BaseModel):
    results: list[dict[str, Any]]
    total_found: int

class AgentExecutionRequest(BaseModel):
    agent_code: str # cfo, accountant, analyst, fpa, auditor, tax, treasury, valuation, banking
    tenant_id: str
    entity_id: str
    user_id: str
    question: str
    conversation_id: str | None = None
    context_data: dict[str, Any] | None = None

class AgentExecutionResponse(BaseModel):
    conversation_id: str
    agent_code: str
    content: str
    sources: list[dict[str, Any]] = Field(default_factory=list)
    unmatched_figures: list[str] = Field(default_factory=list)
    cards: list[dict[str, Any]] | None = None
    charts: list[dict[str, Any]] | None = None
    tables: list[dict[str, Any]] | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    is_fallback: bool = False
    execution_mode: str = "LIVE"
    provider_status: str = "AVAILABLE"
    fallback_reason: str | None = None
