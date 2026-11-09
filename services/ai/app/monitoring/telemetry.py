import time
from typing import Dict, Any, List, Optional

class InferenceMonitor:
    def __init__(self):
        self._metrics = {
            "total_requests": 0,
            "total_prompt_tokens": 0,
            "total_completion_tokens": 0,
            "live_requests": 0,
            "fallback_requests": 0,
            "error_count": 0,
            "latencies_ms": []
        }
        self._per_tenant: Dict[str, Dict[str, Any]] = {}
        self._audit_log: List[Dict[str, Any]] = []

    def record_inference(
        self,
        model_id: str,
        prompt_tokens: int,
        completion_tokens: int,
        latency_ms: float,
        tenant_id: str = "default",
        is_fallback: bool = False,
        execution_mode: str = "LIVE",
        provider_status: str = "AVAILABLE"
    ):
        self._metrics["total_requests"] += 1
        self._metrics["total_prompt_tokens"] += prompt_tokens
        self._metrics["total_completion_tokens"] += completion_tokens
        if is_fallback:
            self._metrics["fallback_requests"] += 1
        else:
            self._metrics["live_requests"] += 1

        self._metrics["latencies_ms"].append(latency_ms)
        if len(self._metrics["latencies_ms"]) > 1000:
            self._metrics["latencies_ms"].pop(0)

        # Track per-tenant
        if tenant_id not in self._per_tenant:
            self._per_tenant[tenant_id] = {
                "tenant_id": tenant_id,
                "requests": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "fallback_count": 0,
                "estimated_cost_usd": 0.0
            }
        t_data = self._per_tenant[tenant_id]
        t_data["requests"] += 1
        t_data["prompt_tokens"] += prompt_tokens
        t_data["completion_tokens"] += completion_tokens
        if is_fallback:
            t_data["fallback_count"] += 1
        # Estimated cost: standard enterprise baseline ($2.50/M input, $10.00/M output for cloud LLMs; $0.00 for local)
        is_cloud = "openai" in model_id.lower() or "qwen-live" in model_id.lower() or "gpt" in model_id.lower()
        if is_cloud and not is_fallback:
            call_cost = (prompt_tokens * 0.0000025) + (completion_tokens * 0.000010)
            t_data["estimated_cost_usd"] = round(t_data["estimated_cost_usd"] + call_cost, 6)

        self._audit_log.append({
            "timestamp": time.time(),
            "model_id": model_id,
            "tenant_id": tenant_id,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "latency_ms": latency_ms,
            "is_fallback": is_fallback,
            "execution_mode": execution_mode,
            "provider_status": provider_status
        })
        if len(self._audit_log) > 500:
            self._audit_log.pop(0)

    def get_summary(self) -> Dict[str, Any]:
        lats = self._metrics["latencies_ms"]
        avg_lat = round(sum(lats) / len(lats), 2) if lats else 0.0
        tot = self._metrics["total_requests"]
        fallback_rate = round((self._metrics["fallback_requests"] / tot) * 100, 2) if tot > 0 else 0.0
        return {
            "total_inferences": tot,
            "live_inferences": self._metrics["live_requests"],
            "fallback_inferences": self._metrics["fallback_requests"],
            "fallback_rate_pct": fallback_rate,
            "prompt_tokens": self._metrics["total_prompt_tokens"],
            "completion_tokens": self._metrics["total_completion_tokens"],
            "avg_latency_ms": avg_lat,
            "active_models_monitored": 5,
            "system_status": "HEALTHY",
            "runtime_mode": "ENTERPRISE_HYBRID"
        }

    def get_dashboard(self) -> Dict[str, Any]:
        summary = self.get_summary()
        total_cost = sum(t.get("estimated_cost_usd", 0.0) for t in self._per_tenant.values())
        return {
            "summary": summary,
            "total_estimated_cost_usd": round(total_cost, 4),
            "tenants_usage": list(self._per_tenant.values()),
            "recent_audit": self.get_audit_log(limit=25)
        }

    def get_audit_log(self, limit: int = 50) -> List[Dict[str, Any]]:
        return list(reversed(self._audit_log[-limit:]))

inference_monitor = InferenceMonitor()
