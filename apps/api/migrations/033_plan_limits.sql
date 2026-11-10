-- More plan limits: accounting connections, file imports a month and AI usage a month. Each limit is a max_* column on
-- plans (NULL = unlimited), counted and enforced by PLAN_LIMITS in src/modules/platform/billing-rules.ts. The wording
-- shown for each limit is this table, editable as a master. Existing plans keep no limit on the new ones.
ALTER TABLE plans
  ADD COLUMN max_connections INT NULL,
  ADD COLUMN max_monthly_imports INT NULL,
  ADD COLUMN max_monthly_ai_tokens INT NULL;
-- @@
CREATE TABLE plan_limit_kinds (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  noun VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_limit_kinds (code, label, noun, description, sort_order) VALUES
  ('users','Users','users','Active users in the organisation.',1),
  ('entities','Companies','companies','Companies (legal entities) in the organisation.',2),
  ('journals','Journals a month','journals this month','Journals created since the first of the month, including ones created by uploads and connectors.',3),
  ('connections','Accounting connections','accounting connections','Connections to outside systems that are not disconnected.',4),
  ('imports','File imports a month','file imports this month','Statement uploads and data imports started since the first of the month.',5),
  ('ai_tokens','AI usage a month','AI tokens this month','Tokens sent to and received from the AI model since the first of the month.',6);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('plan_limit_kinds','PLATFORM','Plan limits','Names and descriptions of the limits a plan can set. What each counts is fixed in code.','EDIT','code',42);
