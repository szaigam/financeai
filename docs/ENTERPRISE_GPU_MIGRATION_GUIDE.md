# FinAI-PIP Enterprise GPU Migration Guide (vLLM / Triton)

## 1. Executive Migration Overview

The FinAI Private Intelligence Platform (FinAI-PIP) is architected for zero-downtime, contract-stable migration from initial CPU local development to enterprise-scale GPU clusters.

Because inference is decoupled via the `services/ai` microservice and standard model adapter interfaces (`BaseModelAdapter`), the user-facing web interface (`apps/web`) and core business API (`apps/api`) require **zero code changes** when moving to GPU acceleration.

```
                 Current CPU-First                     Target Enterprise GPU
            ┌───────────────────────────┐         ┌─────────────────────────────┐
            │   Ollama / CPU Execution  │         │   vLLM Cluster / Ray Head   │
            │  Qwen2.5-7B (Q4_K_M)      │   ──►   │  Qwen2.5-32B/72B (AWQ/FP8)  │
            │  Concurrency: 2 - 4 reqs  │         │  Concurrency: 200+ reqs     │
            │  Latency: ~1500 - 3000ms  │         │  Latency: ~100 - 250ms      │
            └───────────────────────────┘         └─────────────────────────────┘
```

## 2. Infrastructure Requirements

- **GPU Target**: NVIDIA A10G (24GB), A100 (40GB/80GB), or H100 PCIe/SXM.
- **Container Runtime**: Docker with NVIDIA Container Toolkit.
- **Serving Engine**: `vllm/vllm-openai:latest`.

## 3. Deployment Steps

### Step 1: Launch vLLM Inference Container
```bash
docker run --gpus all \
  -p 8000:8000 \
  --ipc=host \
  vllm/vllm-openai:latest \
  --model Qwen/Qwen2.5-32B-Instruct \
  --quantization awq \
  --tensor-parallel-size 1 \
  --max-model-len 32768 \
  --gpu-memory-utilization 0.90
```

### Step 2: Configure FinAI-PIP Model Registry
In `services/ai` configuration or via Super Admin `/platform` -> **FinAI-PIP Intelligence**:
1. Select **Model Registry**.
2. Activate `vllm-qwen2.5-32b-gpu`.
3. Set `is_default = true` and `endpoint_url = "http://<vllm-cluster-ip>:8000/v1"`.

### Step 3: Horizontal Service Scaling
Deploy multiple instances of `services/ai` behind NGINX or AWS ALB with round-robin load balancing. RAG vector state can be backed by Qdrant distributed cluster.
