from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from enum import Enum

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
    quantization: Optional[str] = "Q4_K_M"
    is_active: bool = True
    is_default: bool = False
    endpoint_url: str = "http://localhost:11434"
    parameters: Dict[str, Any] = Field(default_factory=dict)

class ChatMessage(BaseModel):
    role: str # user, assistant, system, tool
    content: str
    name: Optional[str] = None
    tool_call_id: Optional[str] = None

class InferenceRequest(BaseModel):
    model_id: Optional[str] = None
    messages: List[ChatMessage]
    temperature: float = 0.1
    max_tokens: int = 2048
    stream: bool = False
    tools: Optional[List[Dict[str, Any]]] = None

class InferenceResponse(BaseModel):
    model_id: str
    content: str
    prompt_tokens: int
    completion_tokens: int
    latency_ms: float
    tool_calls: Optional[List[Dict[str, Any]]] = None
    is_fallback: bool = False
    execution_mode: str = "LIVE"
    provider_status: str = "AVAILABLE"
    fallback_reason: Optional[str] = None

class DocumentChunk(BaseModel):
    chunk_id: str
    tenant_id: str
    entity_id: Optional[str] = None
    document_id: str
    content: str
    metadata: Dict[str, Any] = Field(default_factory=dict)
    embedding: Optional[List[float]] = None

class RAGQueryRequest(BaseModel):
    tenant_id: str
    entity_id: Optional[str] = None
    query: str
    top_k: int = 5
    hybrid: bool = True

class RAGQueryResponse(BaseModel):
    results: List[Dict[str, Any]]
    total_found: int

class AgentExecutionRequest(BaseModel):
    agent_code: str # cfo, accountant, analyst, fpa, auditor, tax, treasury, valuation, banking
    tenant_id: str
    entity_id: str
    user_id: str
    question: str
    conversation_id: Optional[str] = None
    context_data: Optional[Dict[str, Any]] = None

class AgentExecutionResponse(BaseModel):
    conversation_id: str
    agent_code: str
    content: str
    sources: List[Dict[str, Any]] = Field(default_factory=list)
    unmatched_figures: List[str] = Field(default_factory=list)
    cards: Optional[List[Dict[str, Any]]] = None
    charts: Optional[List[Dict[str, Any]]] = None
    tables: Optional[List[Dict[str, Any]]] = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    is_fallback: bool = False
    execution_mode: str = "LIVE"
    provider_status: str = "AVAILABLE"
    fallback_reason: Optional[str] = None
