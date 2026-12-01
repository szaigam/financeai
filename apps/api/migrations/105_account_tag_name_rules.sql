-- 105_account_tag_name_rules.sql
-- Share capital, land, sales & marketing and R&D accounts are known to the engine by their plan tags (plan_account_tags).
-- Migration 088 tagged them once from their names, so every company set up later, and every account an import or a
-- person created later, had none: the engine then reported share capital as missing and could not work out the cash
-- flow from financing, the Piotroski score or the five-year forecast. The name rules become data here, a trigger applies
-- them to every account as it is created or renamed (whichever screen, import or service creates it), and the accounts
-- that exist now are tagged. A tag a person set or removed by hand on an existing account is not touched; rules only add.
--
-- The R&D view's code, RESEARCH_DEVELOPMENT (the code the engine reads), is twenty characters; the view code columns
-- held sixteen, so it was stored cut short as RESEARCH_DEVELOP and no R&D tag could ever be saved. The columns widen to
-- thirty-two and the code is restored. The foreign keys between them are dropped and put back exactly as they were.

CREATE TABLE IF NOT EXISTS plan_view_name_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  view_code VARCHAR(32) NOT NULL,
  subtype_code VARCHAR(32) NULL,
  section_code VARCHAR(32) NULL,
  include_pattern VARCHAR(255) NOT NULL,
  exclude_pattern VARCHAR(255) NULL,
  CONSTRAINT fk_plan_name_rule_view FOREIGN KEY (view_code) REFERENCES plan_views (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
ALTER TABLE plan_account_tags DROP FOREIGN KEY IF EXISTS fk_plan_tag_view;
-- @@
ALTER TABLE plan_account_tag_templates DROP FOREIGN KEY IF EXISTS fk_plan_tag_template_view;
-- @@
ALTER TABLE plan_scenario_adjustments DROP FOREIGN KEY IF EXISTS fk_plan_adjustment_view;
-- @@
ALTER TABLE plan_view_name_rules DROP FOREIGN KEY IF EXISTS fk_plan_name_rule_view;
-- @@
ALTER TABLE plan_view_rules DROP FOREIGN KEY IF EXISTS fk_plan_rule_view;
-- @@
ALTER TABLE plan_views MODIFY code VARCHAR(32) NOT NULL;
-- @@
ALTER TABLE plan_account_tags MODIFY view_code VARCHAR(32) NOT NULL;
-- @@
ALTER TABLE plan_account_tag_templates MODIFY view_code VARCHAR(32) NOT NULL;
-- @@
ALTER TABLE plan_scenario_adjustments MODIFY view_code VARCHAR(32) NULL;
-- @@
ALTER TABLE plan_view_name_rules MODIFY view_code VARCHAR(32) NOT NULL;
-- @@
ALTER TABLE plan_view_rules MODIFY view_code VARCHAR(32) NOT NULL;
-- @@
UPDATE plan_views SET code = 'RESEARCH_DEVELOPMENT' WHERE code = 'RESEARCH_DEVELOP';
-- @@
UPDATE plan_view_rules SET view_code = 'RESEARCH_DEVELOPMENT' WHERE view_code = 'RESEARCH_DEVELOP';
-- @@
UPDATE plan_account_tags SET view_code = 'RESEARCH_DEVELOPMENT' WHERE view_code = 'RESEARCH_DEVELOP';
-- @@
UPDATE plan_account_tag_templates SET view_code = 'RESEARCH_DEVELOPMENT' WHERE view_code = 'RESEARCH_DEVELOP';
-- @@
UPDATE plan_scenario_adjustments SET view_code = 'RESEARCH_DEVELOPMENT' WHERE view_code = 'RESEARCH_DEVELOP';
-- @@
ALTER TABLE plan_account_tags ADD CONSTRAINT fk_plan_tag_view FOREIGN KEY IF NOT EXISTS (view_code) REFERENCES plan_views (code);
-- @@
ALTER TABLE plan_account_tag_templates ADD CONSTRAINT fk_plan_tag_template_view FOREIGN KEY IF NOT EXISTS (view_code) REFERENCES plan_views (code);
-- @@
ALTER TABLE plan_scenario_adjustments ADD CONSTRAINT fk_plan_adjustment_view FOREIGN KEY IF NOT EXISTS (view_code) REFERENCES plan_views (code);
-- @@
ALTER TABLE plan_view_name_rules ADD CONSTRAINT fk_plan_name_rule_view FOREIGN KEY IF NOT EXISTS (view_code) REFERENCES plan_views (code);
-- @@
ALTER TABLE plan_view_rules ADD CONSTRAINT fk_plan_rule_view FOREIGN KEY IF NOT EXISTS (view_code) REFERENCES plan_views (code);
-- @@
INSERT INTO plan_view_name_rules (view_code, subtype_code, section_code, include_pattern, exclude_pattern)
  SELECT * FROM (
    SELECT 'LAND' v, 'NON_CURRENT_ASSET' s, NULL c, '(^|[^a-z])land([^a-z]|$)' i, 'software|licen|intangible|goodwill|patent|trademark|copyright|investment|deferred|loan' e UNION ALL
    SELECT 'SHARE_CAPITAL', 'EQUITY', NULL, 'capital|common[[:space:]]+stock|share[[:space:]]+capital|paid.?in', NULL UNION ALL
    SELECT 'SALES_MARKETING', NULL, 'OPEX', 'sales|marketing|s&m|selling', NULL UNION ALL
    SELECT 'RESEARCH_DEVELOPMENT', NULL, 'OPEX', 'r&d|research[[:space:]]*&?[[:space:]]*dev|research[[:space:]]+and[[:space:]]+development', NULL
  ) seed WHERE NOT EXISTS (SELECT 1 FROM plan_view_name_rules);
-- @@
DROP TRIGGER IF EXISTS accounts_plan_tags_insert;
-- @@
CREATE TRIGGER accounts_plan_tags_insert AFTER INSERT ON accounts FOR EACH ROW
  INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT NEW.tenant_id, NEW.id, r.view_code FROM plan_view_name_rules r
  WHERE (r.subtype_code IS NULL OR r.subtype_code = NEW.subtype)
    AND (r.section_code IS NULL OR r.section_code = (SELECT s.section FROM account_subtypes s WHERE s.code = NEW.subtype))
    AND LOWER(NEW.name) REGEXP r.include_pattern
    AND (r.exclude_pattern IS NULL OR LOWER(NEW.name) NOT REGEXP r.exclude_pattern);
-- @@
DROP TRIGGER IF EXISTS accounts_plan_tags_update;
-- @@
CREATE TRIGGER accounts_plan_tags_update AFTER UPDATE ON accounts FOR EACH ROW
  INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT NEW.tenant_id, NEW.id, r.view_code FROM plan_view_name_rules r
  WHERE (NEW.name <> OLD.name OR NEW.subtype <> OLD.subtype)
    AND (r.subtype_code IS NULL OR r.subtype_code = NEW.subtype)
    AND (r.section_code IS NULL OR r.section_code = (SELECT s.section FROM account_subtypes s WHERE s.code = NEW.subtype))
    AND LOWER(NEW.name) REGEXP r.include_pattern
    AND (r.exclude_pattern IS NULL OR LOWER(NEW.name) NOT REGEXP r.exclude_pattern);
-- @@
-- The accounts that exist now, in every company.
INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, r.view_code FROM accounts a JOIN account_subtypes s ON s.code = a.subtype JOIN plan_view_name_rules r
    ON (r.subtype_code IS NULL OR r.subtype_code = a.subtype) AND (r.section_code IS NULL OR r.section_code = s.section)
  WHERE LOWER(a.name) REGEXP r.include_pattern AND (r.exclude_pattern IS NULL OR LOWER(a.name) NOT REGEXP r.exclude_pattern);
-- @@
INSERT IGNORE INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('plan_view_name_rules', 'ACCOUNTING', 'Account tag name rules', 'Account names that tag an account as share capital, land, sales & marketing or R&D when it is created or renamed.', 'FULL', '', 21);
