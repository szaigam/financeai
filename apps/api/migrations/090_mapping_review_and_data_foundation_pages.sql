-- 090_mapping_review_and_data_foundation_pages.sql
-- 1. Account mapping with confidence, review and history. Each saved mapping records how it was found (mapping_methods).
--    A method marked needs_review leaves the mapping PENDING_REVIEW, and an upload cannot post while any line it uses
--    waits for a person. Which methods need review is data, editable by the platform. Every change is kept in
--    statement_line_map_history; the mapping itself stays one current row per company, statement and line.
-- 2. Menu items for the data foundation pages: Account Mapping, Reconciliation Centre, Import History, Data Validation.
-- Forward-only. Existing mappings were chosen or accepted before this change and stay APPROVED, method MANUAL.

CREATE TABLE IF NOT EXISTS mapping_methods (
  code VARCHAR(24) NOT NULL PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  confidence VARCHAR(8) NOT NULL,
  needs_review TINYINT(1) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_mapping_confidence CHECK (confidence IN ('HIGH','MEDIUM','LOW'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO mapping_methods (code, label, description, confidence, needs_review, sort_order) VALUES
  ('MANUAL', 'Chosen by a person', 'Mapped or confirmed by someone in the company.', 'HIGH', 0, 1),
  ('EXACT_NAME', 'Same account name', 'The line has exactly the name of an existing account of the same statement.', 'HIGH', 0, 2),
  ('TOTAL_OR_MEMO', 'Total or memo line', 'A total, subtotal, ratio or memo line, which is checked against and never posted.', 'HIGH', 0, 3),
  ('CONTROL_ROLE', 'Control account by wording', 'The wording matches a rule that names a control account (such as retained earnings).', 'MEDIUM', 1, 4),
  ('CODE_AND_WORD', 'Same code and a shared word', 'An account with the same code, of the kind the wording suggests, sharing a word of its name.', 'MEDIUM', 1, 5),
  ('NEW_ACCOUNT', 'New account by wording', 'No account matched; a new account was created of the kind the wording suggests.', 'LOW', 1, 6);
-- @@
ALTER TABLE statement_line_maps
  ADD COLUMN IF NOT EXISTS method_code VARCHAR(24) NOT NULL DEFAULT 'MANUAL' AFTER account_id,
  ADD COLUMN IF NOT EXISTS review_status VARCHAR(16) NOT NULL DEFAULT 'APPROVED' AFTER method_code,
  ADD COLUMN IF NOT EXISTS reviewed_by CHAR(36) NULL AFTER review_status,
  ADD COLUMN IF NOT EXISTS reviewed_at DATETIME(3) NULL AFTER reviewed_by;
-- @@
ALTER TABLE statement_line_maps
  ADD CONSTRAINT fk_stmt_map_method FOREIGN KEY (method_code) REFERENCES mapping_methods (code),
  ADD CONSTRAINT chk_stmt_review CHECK (review_status IN ('APPROVED','PENDING_REVIEW'));
-- @@
CREATE TABLE IF NOT EXISTS statement_line_map_history (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  kind_code VARCHAR(16) NOT NULL,
  line_key VARCHAR(160) NOT NULL,
  action VARCHAR(16) NOT NULL,
  treatment VARCHAR(16) NULL,
  account_id CHAR(36) NULL,
  method_code VARCHAR(24) NULL,
  review_status VARCHAR(16) NULL,
  import_id CHAR(36) NULL,
  changed_by CHAR(36) NOT NULL,
  changed_at DATETIME(3) NOT NULL,
  KEY idx_map_history_line (entity_id, kind_code, line_key, changed_at),
  KEY idx_map_history_tenant (tenant_id, changed_at),
  CONSTRAINT fk_map_history_entity FOREIGN KEY (entity_id) REFERENCES legal_entities (id),
  CONSTRAINT chk_map_history_action CHECK (action IN ('SUGGESTED','CONFIRMED','CHANGED','CLEARED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description, release_state_code) VALUES
  ('account-mapping', 'accounting', 'Account Mapping', NULL, '/accounting/account-mapping', 'ledger.read', 3, 1,
   'How each uploaded line maps to an account, how sure the mapping is, what waits for review, and every change.', 'PUBLISHED'),
  ('reconciliation', 'accounting', 'Reconciliation Centre', NULL, '/accounting/reconciliation', 'ledger.read', 17, 1,
   'Every sub-ledger and register against its control account, with expected, actual, difference and what to do.', 'PUBLISHED'),
  ('import-history', 'data', 'Import History', NULL, '/data/import-history', 'ledger.read', 11, 1,
   'Every upload, import and sync with its status, rows, errors and the journals it posted.', 'PUBLISHED'),
  ('data-validation', 'data', 'Data Validation', NULL, '/data/validation', 'ledger.read', 12, 1,
   'Checks on the ledger: trial balance totals, suspense and wrong-sign balances, unmapped lines and possible duplicate journals.', 'PUBLISHED');
-- @@
-- 3. Suspense accounts, tagged like land or share capital (plan_account_tags). The trial balance checks that every
--    account tagged SUSPENSE is cleared; nothing is guessed from account names.
INSERT IGNORE INTO plan_views (code, label, description, sort_order) VALUES
  ('SUSPENSE', 'Suspense', 'Accounts holding items not yet classified, which should be cleared to zero', 11);
-- @@
INSERT IGNORE INTO plan_view_rules (view_code, match_kind, match_value) VALUES ('SUSPENSE', 'TAGGED', 'SUSPENSE');
