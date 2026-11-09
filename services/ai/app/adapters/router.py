import asyncio
from app.adapters.registry import model_registry
from app.schemas import InferenceRequest, InferenceResponse

class InferenceRouter:
    def __init__(self):
        self._semaphore = asyncio.Semaphore(4)

    async def route_and_generate(self, request: InferenceRequest) -> InferenceResponse:
        model = model_registry.get_model(request.model_id)
        adapter = model_registry.get_adapter(model.provider)
        
        async with self._semaphore:
            response = await adapter.generate(request, model.model_dump())
            return response

inference_router = InferenceRouter()
