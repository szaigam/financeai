from typing import Dict, Any, List, Optional
from app.config import settings
from app.schemas import ModelInfo, ModelProviderType
from app.adapters.runtime import (
    BaseModelAdapter,
    OllamaAdapter,
    VLLMAdapter,
    OpenAICompatibleAdapter,
    LocalDeterministicAdapter
)

class ModelRegistry:
    def __init__(self):
        self._models: Dict[str, ModelInfo] = {}
        openai_adapter = OpenAICompatibleAdapter()
        self._adapters: Dict[ModelProviderType, BaseModelAdapter] = {
            ModelProviderType.OLLAMA: OllamaAdapter(),
            ModelProviderType.VLLM: VLLMAdapter(),
            ModelProviderType.OPENAI: openai_adapter,
            ModelProviderType.QWEN: openai_adapter,
            ModelProviderType.LOCAL_CPU: LocalDeterministicAdapter(),
            ModelProviderType.FALLBACK: LocalDeterministicAdapter(),
        }
        self._seed_default_models()

    def _seed_default_models(self):
        defaults = [
            ModelInfo(
                id="openai-gpt-4o",
                name="gpt-4o",
                provider=ModelProviderType.OPENAI,
                context_window=128000,
                quantization=None,
                is_active=bool(settings.OPENAI_API_KEY),
                is_default=False,
                endpoint_url=settings.OPENAI_BASE_URL,
                parameters={"api_key": settings.OPENAI_API_KEY, "temperature": 0.1}
            ),
            ModelInfo(
                id="qwen-live-cloud",
                name="qwen-turbo",
                provider=ModelProviderType.QWEN,
                context_window=131072,
                quantization=None,
                is_active=bool(settings.QWEN_API_KEY),
                is_default=False,
                endpoint_url=settings.QWEN_BASE_URL,
                parameters={"api_key": settings.QWEN_API_KEY, "temperature": 0.1}
            ),
            ModelInfo(
                id="qwen2.5-7b-instruct-q4",
                name="qwen2.5:7b-instruct-q4_K_M",
                provider=ModelProviderType.OLLAMA,
                context_window=32768,
                quantization="Q4_K_M",
                is_active=True,
                is_default=True,
                endpoint_url=settings.OLLAMA_BASE_URL,
                parameters={"temperature": 0.1, "top_p": 0.9}
            ),
            ModelInfo(
                id="gpt-oss-reasoning",
                name="gpt-oss:20b-q4",
                provider=ModelProviderType.OLLAMA,
                context_window=16384,
                quantization="Q4_K_M",
                is_active=True,
                is_default=False,
                endpoint_url="http://localhost:11434",
                parameters={"temperature": 0.2}
            ),
            ModelInfo(
                id="vllm-qwen2.5-32b-gpu",
                name="Qwen/Qwen2.5-32B-Instruct",
                provider=ModelProviderType.VLLM,
                context_window=65536,
                quantization="AWQ",
                is_active=False,
                is_default=False,
                endpoint_url="http://localhost:8000/v1",
                parameters={"temperature": 0.1}
            ),
            ModelInfo(
                id="qwen-cpu-deterministic",
                name="Qwen-Deterministic-Engine",
                provider=ModelProviderType.LOCAL_CPU,
                context_window=8192,
                quantization="FP16",
                is_active=True,
                is_default=False,
                endpoint_url="local://direct",
                parameters={"temperature": 0.0}
            )
        ]
        for m in defaults:
            self._models[m.id] = m

    def list_models(self) -> List[ModelInfo]:
        return list(self._models.values())

    def get_model(self, model_id: Optional[str] = None) -> ModelInfo:
        if model_id and model_id in self._models:
            return self._models[model_id]
        # Return default
        for m in self._models.values():
            if m.is_default and m.is_active:
                return m
        return next(iter(self._models.values()))

    def register_model(self, model: ModelInfo) -> ModelInfo:
        if model.is_default:
            for m in self._models.values():
                m.is_default = False
        self._models[model.id] = model
        return model

    def set_active(self, model_id: str, is_active: bool) -> bool:
        if model_id in self._models:
            self._models[model_id].is_active = is_active
            return True
        return False

    def get_adapter(self, provider: ModelProviderType) -> BaseModelAdapter:
        return self._adapters.get(provider, self._adapters[ModelProviderType.FALLBACK])

model_registry = ModelRegistry()
