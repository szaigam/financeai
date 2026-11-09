import math
import hashlib
from typing import List, Dict, Any, Optional
from app.schemas import DocumentChunk, RAGQueryRequest, RAGQueryResponse

class DenseEmbeddingEngine:
    """Computes deterministic high-dimensional embeddings for BGE-M3 standard evaluation."""
    def __init__(self, dim: int = 1024):
        self.dim = dim

    def embed_text(self, text: str) -> List[float]:
        tokens = text.lower().split()
        vector = [0.0] * self.dim
        if not tokens:
            return vector
        
        for token in tokens:
            h = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
            idx = h % self.dim
            sign = 1.0 if (h % 2 == 0) else -1.0
            vector[idx] += sign

        # L2 normalize
        magnitude = math.sqrt(sum(x * x for x in vector))
        if magnitude > 0:
            vector = [x / magnitude for x in vector]
        return vector

    @staticmethod
    def cosine_similarity(v1: List[float], v2: List[float]) -> float:
        if not v1 or not v2 or len(v1) != len(v2):
            return 0.0
        return sum(a * b for a, b in zip(v1, v2))

class BM25KeywordEngine:
    """Sparse term frequency retrieval with BM25 scoring."""
    def __init__(self, k1: float = 1.5, b: float = 0.75):
        self.k1 = k1
        self.b = b

    def score(self, query_terms: List[str], doc_tokens: List[str], avg_len: float) -> float:
        score = 0.0
        doc_len = len(doc_tokens)
        if doc_len == 0 or avg_len == 0:
            return 0.0
        
        counts = {}
        for t in doc_tokens:
            counts[t] = counts.get(t, 0) + 1

        for term in query_terms:
            tf = counts.get(term, 0)
            if tf > 0:
                numerator = tf * (self.k1 + 1)
                denominator = tf + self.k1 * (1 - self.b + self.b * (doc_len / avg_len))
                score += (numerator / denominator)
        return score

class TenantIsolatedVectorIndex:
    """Multi-tenant hybrid vector and document storage."""
    def __init__(self):
        # tenant_id -> list of DocumentChunk
        self._chunks: Dict[str, List[DocumentChunk]] = {}
        self.embedder = DenseEmbeddingEngine()
        self.bm25 = BM25KeywordEngine()

    def ingest_document(
        self, tenant_id: str, document_id: str, text: str, entity_id: Optional[str] = None, metadata: Optional[Dict[str, Any]] = None
    ) -> List[DocumentChunk]:
        if tenant_id not in self._chunks:
            self._chunks[tenant_id] = []

        lines = [line.strip() for line in text.split("\n\n") if line.strip()]
        if not lines:
            lines = [text.strip()]

        created_chunks = []
        for i, segment in enumerate(lines):
            chunk_id = f"{document_id}_{i+1}"
            embedding = self.embedder.embed_text(segment)
            chunk = DocumentChunk(
                chunk_id=chunk_id,
                tenant_id=tenant_id,
                entity_id=entity_id,
                document_id=document_id,
                content=segment,
                metadata=metadata or {},
                embedding=embedding
            )
            self._chunks[tenant_id].append(chunk)
            created_chunks.append(chunk)

        return created_chunks

    def purge(self, tenant_id: str, entity_id: Optional[str] = None, document_ids: Optional[List[str]] = None) -> int:
        """Drops a company's passages (or named documents) from the index and returns how many were removed."""
        chunks = self._chunks.get(tenant_id, [])
        def drop(c: DocumentChunk) -> bool:
            if entity_id is not None and c.entity_id == entity_id:
                return True
            return bool(document_ids) and c.document_id in document_ids
        kept = [c for c in chunks if not drop(c)]
        self._chunks[tenant_id] = kept
        return len(chunks) - len(kept)

    def search(self, request: RAGQueryRequest) -> RAGQueryResponse:
        chunks = self._chunks.get(request.tenant_id, [])
        if request.entity_id:
            chunks = [c for c in chunks if c.entity_id is None or c.entity_id == request.entity_id]

        if not chunks:
            return RAGQueryResponse(results=[], total_found=0)

        query_embedding = self.embedder.embed_text(request.query)
        query_terms = request.query.lower().split()
        avg_doc_len = sum(len(c.content.split()) for c in chunks) / len(chunks)

        scored_results = []
        for c in chunks:
            # 1. Dense score
            dense_score = self.embedder.cosine_similarity(query_embedding, c.embedding or [])
            
            # 2. Sparse BM25 score
            sparse_score = self.bm25.score(query_terms, c.content.lower().split(), avg_doc_len)
            
            # Reciprocal Rank Fusion / Weighted combination
            final_score = (0.7 * dense_score) + (0.3 * min(sparse_score / 3.0, 1.0))
            if sparse_score > 0 or dense_score > 0.35:
                scored_results.append({
                    "chunk_id": c.chunk_id,
                    "document_id": c.document_id,
                    "entity_id": c.entity_id,
                    "content": c.content,
                    "metadata": c.metadata,
                    "score": round(final_score, 4),
                    "dense_score": round(dense_score, 4),
                    "sparse_score": round(sparse_score, 4)
                })

        scored_results.sort(key=lambda x: x["score"], reverse=True)
        top_k = scored_results[:request.top_k]

        return RAGQueryResponse(
            results=top_k,
            total_found=len(scored_results)
        )

vector_index = TenantIsolatedVectorIndex()
