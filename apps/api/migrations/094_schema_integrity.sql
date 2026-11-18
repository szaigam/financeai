-- 094_schema_integrity.sql
-- Schema findings from the 2026-11-18 audit (FINAI_COMPLETE_APPLICATION_AUDIT.md, DB-02 and DB-03). Forward-only.
-- 1. user_entity_roles had no primary key: its natural key includes a generated column (role_code), which cannot be part
--    of a primary key, so a surrogate id is added. The unique key on (user, company, role) still prevents duplicates.
--    Inserts name their columns, so they are unaffected.
-- 2. ai_knowledge_chunks.document_id had no foreign key. Three chunks on the live database pointed at documents that no
--    longer exist; retrieval joins chunks to documents, so they could never be returned. They are removed and the key
--    added with ON DELETE CASCADE, so deleting a document removes its passages. Impact assessed and backed up first
--    (backups/financeai-before-reset-2026-11-18.sql).
ALTER TABLE user_entity_roles ADD COLUMN IF NOT EXISTS id BIGINT NOT NULL AUTO_INCREMENT FIRST, ADD PRIMARY KEY (id);
-- @@
DELETE c FROM ai_knowledge_chunks c LEFT JOIN ai_knowledge_documents d ON d.id = c.document_id WHERE d.id IS NULL;
-- @@
ALTER TABLE ai_knowledge_chunks ADD CONSTRAINT fk_chunk_document FOREIGN KEY (document_id) REFERENCES ai_knowledge_documents (id) ON DELETE CASCADE;
