import type { Queryable } from '../../db/db.js';

const STOP = new Set([
  'the', 'and', 'for', 'are', 'was', 'were', 'with', 'what', 'when', 'which', 'who', 'how', 'why', 'does', 'did', 'this', 'that', 'these',
  'those', 'from', 'into', 'our', 'your', 'their', 'its', 'has', 'have', 'had', 'can', 'could', 'should', 'would', 'will', 'shall', 'may',
  'about', 'over', 'under', 'than', 'then', 'there', 'here', 'all', 'any', 'each', 'per', 'not', 'but', 'use', 'used',
]);

/** Words worth matching: three letters or more, not a stop word, at most twelve. */
export function queryTerms(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}&'-]*/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 3 && !STOP.has(w)))].slice(0, 12);
}

/**
 * Keyword retrieval over ai_knowledge_chunks and their document titles. A passage scores the share of the query's terms it contains (1 = all of
 * them), with occurrences as a tie-break; nothing is scored that was not measured. Scope: the tenant's own documents,
 * company-specific ones only for that company, and FinAI's shared documents (no tenant). `tenantId: null` is the
 * platform operator's view of every document.
 */
export async function searchKnowledge(
  db: Queryable, input: { tenantId: string | null; entityId?: string | null; query: string; topK?: number },
) {
  const terms = queryTerms(input.query);
  const topK = Math.min(Math.max(input.topK ?? 5, 1), 20);
  if (!terms.length) return { query: input.query, method: 'KEYWORD', terms, matches: [] };
  const scope = input.tenantId === null
    ? { sql: '1 = 1', params: [] as unknown[] }
    : input.entityId
      ? { sql: "(d.tenant_id IS NULL OR (d.tenant_id = ? AND (d.entity_id IS NULL OR d.entity_id = ?)))", params: [input.tenantId, input.entityId] }
      : { sql: "(d.tenant_id IS NULL OR d.tenant_id = ?)", params: [input.tenantId] };
  const rows = await db.query(
    `SELECT c.id, c.document_id, c.chunk_index, c.content_text, d.title, d.document_type, d.created_at
     FROM ai_knowledge_chunks c JOIN ai_knowledge_documents d ON d.id = c.document_id
     WHERE ${scope.sql} AND (${terms.map(() => "LOWER(CONCAT(d.title, ' ', c.content_text)) LIKE ?").join(' OR ')})
     LIMIT 500`,
    [...scope.params, ...terms.map((t) => `%${t.replace(/[%_\\]/g, (m) => `\\${m}`)}%`)],
  );
  const scored = rows.map((r: any) => {
    // The title says what a passage is about, so its words count as the passage's own.
    const text = `${r.title} ${r.content_text}`.toLowerCase();
    const matched = terms.filter((t) => text.includes(t));
    const occurrences = matched.reduce((n, t) => n + text.split(t).length - 1, 0);
    return {
      chunk_id: r.id, document_id: r.document_id, document_title: r.title, document_type: r.document_type, chunk_index: r.chunk_index,
      text: r.content_text, score: Number((matched.length / terms.length).toFixed(4)), matched_terms: matched, occurrences,
    };
  });
  scored.sort((a, b) => b.score - a.score || b.occurrences - a.occurrences);
  return { query: input.query, method: 'KEYWORD', terms, matches: scored.slice(0, topK) };
}
