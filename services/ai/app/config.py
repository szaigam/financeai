import os

from pydantic import BaseModel


class Settings(BaseModel):
    AI_HOST: str = os.getenv("AI_HOST", "0.0.0.0")
    AI_PORT: int = int(os.getenv("AI_PORT", "8002"))
    CALC_SERVICE_URL: str = os.getenv("CALC_URL", "http://localhost:8001")
    CALC_SECRET: str = os.getenv("CALC_SECRET", "dev-calc-secret")
    API_SERVICE_URL: str = os.getenv("API_URL", "http://localhost:8000")
    OLLAMA_BASE_URL: str = os.getenv("OLLAMA_URL", "http://localhost:11434")
    VLLM_BASE_URL: str = os.getenv("VLLM_URL", "http://localhost:8000/v1")
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    OPENAI_BASE_URL: str = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
    QWEN_API_KEY: str = os.getenv("QWEN_API_KEY", "")
    QWEN_BASE_URL: str = os.getenv("QWEN_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1")
    DEFAULT_MODEL: str = os.getenv("AI_DEFAULT_MODEL", "qwen2.5-7b-instruct-q4")
    MAX_CONCURRENT_INFERENCE: int = int(os.getenv("MAX_CONCURRENT_INFERENCE", "2"))
    INFERENCE_TIMEOUT_SECONDS: int = int(os.getenv("INFERENCE_TIMEOUT_SECONDS", "60"))
    EMBEDDING_DIMENSION: int = 1024

settings = Settings()
