import logging
import time
from abc import ABC, abstractmethod
from typing import Any

import httpx
from app.agents.reasoning import FinancialReasoningEngine
from app.schemas import InferenceRequest, InferenceResponse

log = logging.getLogger(__name__)


class BaseModelAdapter(ABC):
    @abstractmethod
    async def generate(self, request: InferenceRequest, model_config: dict[str, Any]) -> InferenceResponse:
        pass

class OpenAICompatibleAdapter(BaseModelAdapter):
    """Adapter for OpenAI, Qwen (DashScope), DeepSeek, and other OpenAI-compatible endpoints."""
    async def generate(self, request: InferenceRequest, model_config: dict[str, Any]) -> InferenceResponse:
        start_time = time.time()
        base_url = model_config.get("endpoint_url", "https://api.openai.com/v1").rstrip("/")
        api_key = model_config.get("api_key") or model_config.get("parameters", {}).get("api_key", "")
        model_name = model_config.get("name", "gpt-4o")

        if not api_key:
            fallback_cfg = dict(model_config)
            fallback_cfg["fallback_reason"] = f"Missing API key for external provider {model_name}; falling back to deterministic synthesis."
            fallback_cfg["provider_status"] = "UNAVAILABLE"
            return await LocalDeterministicAdapter().generate(request, fallback_cfg)

        messages = [{"role": m.role, "content": m.content} for m in request.messages]
        payload: dict[str, Any] = {
            "model": model_name,
            "messages": messages,
            "temperature": request.temperature,
            "max_tokens": request.max_tokens,
            "stream": False
        }
        if request.tools:
            payload["tools"] = request.tools

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        }

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                res = await client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
                if res.status_code == 200:
                    data = res.json()
                    choice = data["choices"][0]["message"]
                    usage = data.get("usage", {})
                    latency = (time.time() - start_time) * 1000
                    return InferenceResponse(
                        model_id=model_config.get("id", model_name),
                        content=choice.get("content", ""),
                        prompt_tokens=usage.get("prompt_tokens", 0),
                        completion_tokens=usage.get("completion_tokens", 0),
                        latency_ms=round(latency, 2),
                        is_fallback=False,
                        execution_mode="LIVE",
                        provider_status="AVAILABLE",
                        fallback_reason=None
                    )
                else:
                    error_msg = f"HTTP {res.status_code}: {res.text[:200]}"
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            error_msg = str(exc)

        fallback_cfg = dict(model_config)
        fallback_cfg["fallback_reason"] = f"Live provider {model_name} call failed: {error_msg}; engaged deterministic fallback."
        fallback_cfg["provider_status"] = "ERROR"
        return await LocalDeterministicAdapter().generate(request, fallback_cfg)

class OllamaAdapter(BaseModelAdapter):
    """Adapter for local Ollama CPU/GPU instance running Qwen models."""
    async def generate(self, request: InferenceRequest, model_config: dict[str, Any]) -> InferenceResponse:
        start_time = time.time()
        base_url = model_config.get("endpoint_url", "http://localhost:11434")
        model_name = model_config.get("name", "qwen2.5:7b-instruct-q4_K_M")

        prompt_parts = []
        for msg in request.messages:
            prompt_parts.append(f"<|im_start|>{msg.role}\n{msg.content}<|im_end|>")
        prompt_parts.append("<|im_start|>assistant\n")
        raw_prompt = "\n".join(prompt_parts)

        payload = {
            "model": model_name,
            "prompt": raw_prompt,
            "stream": False,
            "options": {
                "temperature": request.temperature,
                "num_predict": request.max_tokens,
            }
        }

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                res = await client.post(f"{base_url}/api/generate", json=payload)
                if res.status_code == 200:
                    data = res.json()
                    content = data.get("response", "")
                    prompt_eval = data.get("prompt_eval_count", len(raw_prompt.split()))
                    eval_count = data.get("eval_count", len(content.split()))
                    latency = (time.time() - start_time) * 1000
                    return InferenceResponse(
                        model_id=model_config.get("id", "qwen-ollama"),
                        content=content,
                        prompt_tokens=prompt_eval,
                        completion_tokens=eval_count,
                        latency_ms=round(latency, 2),
                        is_fallback=False,
                        execution_mode="LIVE",
                        provider_status="AVAILABLE",
                        fallback_reason=None
                    )
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            log.warning("Model runtime did not answer: %s", exc)

        fallback_cfg = dict(model_config)
        fallback_cfg["fallback_reason"] = "Ollama daemon unreachable or offline; engaged deterministic financial synthesis."
        fallback_cfg["provider_status"] = "UNAVAILABLE"
        return await LocalDeterministicAdapter().generate(request, fallback_cfg)

class VLLMAdapter(BaseModelAdapter):
    """Adapter for enterprise high-throughput vLLM GPU runtime using OpenAI-compatible API."""
    async def generate(self, request: InferenceRequest, model_config: dict[str, Any]) -> InferenceResponse:
        start_time = time.time()
        base_url = model_config.get("endpoint_url", "http://localhost:8000/v1")
        model_name = model_config.get("name", "Qwen/Qwen2.5-7B-Instruct")

        messages = [{"role": m.role, "content": m.content} for m in request.messages]
        payload = {
            "model": model_name,
            "messages": messages,
            "temperature": request.temperature,
            "max_tokens": request.max_tokens,
            "stream": False
        }

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                res = await client.post(f"{base_url}/chat/completions", json=payload)
                if res.status_code == 200:
                    data = res.json()
                    choice = data["choices"][0]["message"]
                    usage = data.get("usage", {})
                    latency = (time.time() - start_time) * 1000
                    return InferenceResponse(
                        model_id=model_config.get("id", "qwen-vllm"),
                        content=choice.get("content", ""),
                        prompt_tokens=usage.get("prompt_tokens", 0),
                        completion_tokens=usage.get("completion_tokens", 0),
                        latency_ms=round(latency, 2),
                        is_fallback=False,
                        execution_mode="LIVE",
                        provider_status="AVAILABLE",
                        fallback_reason=None
                    )
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            log.warning("Model runtime did not answer: %s", exc)

        fallback_cfg = dict(model_config)
        fallback_cfg["fallback_reason"] = "vLLM runtime unreachable or offline; engaged deterministic financial synthesis."
        fallback_cfg["provider_status"] = "UNAVAILABLE"
        return await LocalDeterministicAdapter().generate(request, fallback_cfg)



class LocalDeterministicAdapter(BaseModelAdapter):
    """Local deterministic generator for high-reliability financial execution and testing."""
    async def generate(self, request: InferenceRequest, model_config: dict[str, Any]) -> InferenceResponse:
        start_time = time.time()
        user_msg = ""
        system_msg = ""
        for m in request.messages:
            if m.role == "system":
                system_msg = m.content
            elif m.role == "user":
                user_msg = m.content

        content = FinancialReasoningEngine.synthesize(system_msg, user_msg, user_msg)

        latency = (time.time() - start_time) * 1000
        return InferenceResponse(
            model_id=model_config.get("id", "local-qwen-deterministic"),
            content=content,
            # No model ran, so there are no tokens to report; a word count would be a made-up figure.
            prompt_tokens=0,
            completion_tokens=0,
            latency_ms=round(latency, 2),
            is_fallback=True,
            execution_mode="DETERMINISTIC_FALLBACK",
            provider_status=model_config.get("provider_status", "UNAVAILABLE"),
            fallback_reason=model_config.get("fallback_reason", "Deterministic synthesis mode active.")
        )
