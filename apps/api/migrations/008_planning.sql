-- FP&A, budgeting, forecasting and scenarios. Nothing here reaches the ledger: plans live in their own tables,
-- and actuals are always read from posted journals. Depends only on 001-005. Applies to a database that holds data.

INSERT INTO permissions (code, description) VALUES
  ('planning.read','View budgets, forecasts, scenarios and variance analysis'),
  ('planning.edit','Prepare budgets, forecasts, assumptions and scenarios'),
  ('planning.approve','Approve, reject and lock budget and forecast versions');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','planning.read'),
  ('CFO','planning.read'),('CFO','planning.edit'),('CFO','planning.approve'),
  ('CONTROLLER','planning.read'),('CONTROLLER','planning.edit'),('CONTROLLER','planning.approve'),
  ('ACCOUNTANT','planning.read'),('ACCOUNTANT','planning.edit'),
  ('AUDITOR','planning.read');
-- @@
UPDATE modules SET route = '/planning', permission_code = 'planning.read' WHERE code = 'planning';
-- @@
UPDATE modules SET route = '/planning/variance', permission_code = 'planning.read' WHERE code = 'fpa';
-- @@
UPDATE modules SET route = '/planning/budgets', permission_code = 'planning.read' WHERE code = 'budgeting';
-- @@
UPDATE modules SET route = '/planning/forecasts', permission_code = 'planning.read' WHERE code = 'forecasting';
-- @@
UPDATE modules SET route = '/planning/scenarios', permission_code = 'planning.read' WHERE code = 'scenarios';
-- @@
CREATE TABLE plan_version_kinds (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  plan_label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_version_kinds (code, label, plan_label, sort_order) VALUES
  ('BUDGET','Budget','Budget',1),
  ('FORECAST','Forecast','Forecast (not actuals)',2);
-- @@
CREATE TABLE plan_version_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  is_editable BOOLEAN NOT NULL,
  is_final BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_version_statuses (code, label, is_editable, is_final, sort_order) VALUES
  ('DRAFT','Draft',1,0,1),
  ('SUBMITTED','Submitted for approval',0,0,2),
  ('APPROVED','Approved',0,1,3),
  ('LOCKED','Locked',0,1,4);
-- @@
CREATE TABLE plan_line_sources (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  is_assumption BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_line_sources (code, label, is_assumption, sort_order) VALUES
  ('MANUAL','Manual entry',0,1),
  ('DRIVER','Driver assumption',1,2),
  ('STATISTICAL','Statistical forecast',1,3),
  ('COPIED','Copied from another version',0,4);
-- @@
CREATE TABLE plan_forecast_methods (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  description VARCHAR(255) NOT NULL,
  formula VARCHAR(160) NOT NULL,
  supports_interval BOOLEAN NOT NULL,
  uses_window BOOLEAN NOT NULL,
  window_label VARCHAR(48) NULL,
  default_window INT NULL,
  min_history INT NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_forecast_methods (code, label, description, formula, supports_interval, uses_window, window_label, default_window, min_history, sort_order) VALUES
  ('MOVING_AVERAGE','Moving average','Holds the average of the most recent months flat. It gives no confidence range.','Forecast = mean of the last n months',0,1,'Months averaged',3,1,1),
  ('LINEAR_TREND','Linear trend','Fits a least-squares line through the history. The range is a prediction interval from the fit.','Forecast = a + b × month; range = ± t × s × √(1 + 1/n + (x − x̄)² ÷ Sxx)',1,0,NULL,NULL,3,2),
  ('SEASONAL_NAIVE','Seasonal naive','Repeats the same month of the previous season. It gives no confidence range.','Forecast = actual of the same month one season earlier',0,1,'Months in a season',12,1,3);
-- @@
CREATE TABLE plan_confidence_levels (
  percent INT PRIMARY KEY,
  is_default BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_confidence_levels (percent, is_default) VALUES (80,1),(90,0),(95,0);
-- @@
CREATE TABLE plan_scenario_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_scenario_types (code, label, sort_order) VALUES
  ('BASE','Base case',1),('BEST','Best case',2),('WORST','Worst case',3),('MANAGEMENT','Management case',4),('CUSTOM','Custom',5);
-- @@
-- Views are read from account classification, so a capex or workforce budget is a filter on one set of lines rather than a table.
CREATE TABLE plan_views (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_views (code, label, description, sort_order) VALUES
  ('REVENUE','Revenue','Accounts classified as revenue or other income',1),
  ('EXPENSE','Expense','Every account classified as an expense',2),
  ('OPEX','Operating expenses','Accounts in the operating expenses section',3),
  ('WORKFORCE','Workforce','Accounts tagged as workforce cost, which sit inside expenses',4),
  ('CAPEX','Capital expenditure','Accounts with an investing cash flow tag; figures are movements in the period',5),
  ('CASH','Cash','Accounts with a cash tag; figures are movements in the period',6);
-- @@
CREATE TABLE plan_view_rules (
  view_code VARCHAR(16) NOT NULL,
  match_kind VARCHAR(16) NOT NULL,
  match_value VARCHAR(32) NOT NULL,
  PRIMARY KEY (view_code, match_kind, match_value),
  CONSTRAINT chk_plan_rule_kind CHECK (match_kind IN ('ACCOUNT_TYPE','SECTION','SUBTYPE','CASH_FLOW_TAG','TAGGED')),
  CONSTRAINT fk_plan_rule_view FOREIGN KEY (view_code) REFERENCES plan_views(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_view_rules (view_code, match_kind, match_value) VALUES
  ('REVENUE','ACCOUNT_TYPE','REVENUE'),
  ('EXPENSE','ACCOUNT_TYPE','EXPENSE'),
  ('OPEX','SECTION','OPEX'),
  ('WORKFORCE','TAGGED','WORKFORCE'),
  ('CAPEX','CASH_FLOW_TAG','INVESTING'),
  ('CASH','CASH_FLOW_TAG','CASH');
-- @@
CREATE TABLE plan_account_tag_templates (
  account_code VARCHAR(32) NOT NULL,
  view_code VARCHAR(16) NOT NULL,
  PRIMARY KEY (account_code, view_code),
  CONSTRAINT fk_plan_tag_template_view FOREIGN KEY (view_code) REFERENCES plan_views(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_account_tag_templates (account_code, view_code) VALUES
  ('5110','WORKFORCE'),('6000','WORKFORCE'),('6030','WORKFORCE');
-- @@
CREATE TABLE plan_account_tags (
  tenant_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  view_code VARCHAR(16) NOT NULL,
  PRIMARY KEY (tenant_id, account_id, view_code),
  CONSTRAINT fk_plan_tag_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_plan_tag_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_plan_tag_view FOREIGN KEY (view_code) REFERENCES plan_views(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, t.view_code FROM plan_account_tag_templates t JOIN accounts a ON a.code = t.account_code;
-- @@
-- A row with subtype '*' covers the whole account type. A row naming a subtype overrides it.
CREATE TABLE plan_variance_directions (
  account_type VARCHAR(16) NOT NULL,
  subtype VARCHAR(32) NOT NULL DEFAULT '*',
  higher_is_favourable BOOLEAN NOT NULL,
  PRIMARY KEY (account_type, subtype)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_variance_directions (account_type, subtype, higher_is_favourable) VALUES
  ('REVENUE','*',1),('EXPENSE','*',0),('ASSET','*',1),('ASSET','NON_CURRENT_ASSET',0),('LIABILITY','*',0),('EQUITY','*',1);
-- @@
CREATE TABLE plan_versions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  plan_year INT NOT NULL,
  version_no INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  notes VARCHAR(500) NULL,
  start_month DATE NOT NULL,
  months INT NOT NULL,
  is_rolling BOOLEAN NOT NULL DEFAULT FALSE,
  based_on_id CHAR(36) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  rejection_reason VARCHAR(500) NULL,
  created_by CHAR(36) NOT NULL,
  submitted_by CHAR(36) NULL,
  submitted_at DATETIME(3) NULL,
  approved_by CHAR(36) NULL,
  approved_at DATETIME(3) NULL,
  locked_by CHAR(36) NULL,
  locked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_plan_version_name UNIQUE (entity_id, kind, name),
  CONSTRAINT uq_plan_version_no UNIQUE (entity_id, kind, plan_year, version_no),
  CONSTRAINT chk_plan_months CHECK (months BETWEEN 1 AND 60),
  CONSTRAINT chk_plan_start CHECK (DAYOFMONTH(start_month) = 1),
  CONSTRAINT chk_plan_second_person CHECK (approved_by IS NULL OR (approved_by <> created_by AND approved_by <> submitted_by)),
  CONSTRAINT fk_plan_version_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_plan_version_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_plan_version_kind FOREIGN KEY (kind) REFERENCES plan_version_kinds(code),
  CONSTRAINT fk_plan_version_status FOREIGN KEY (status) REFERENCES plan_version_statuses(code),
  CONSTRAINT fk_plan_version_based FOREIGN KEY (based_on_id) REFERENCES plan_versions(id),
  INDEX idx_plan_version_entity (tenant_id, entity_id, kind, plan_year)
) ENGINE=InnoDB;
-- @@
-- Assumptions belong to one version and are labelled as assumptions everywhere they are shown.
CREATE TABLE plan_assumptions (
  id CHAR(36) PRIMARY KEY,
  version_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  unit VARCHAR(24) NULL,
  value DECIMAL(24,8) NOT NULL,
  basis VARCHAR(255) NULL,
  CONSTRAINT uq_plan_assumption UNIQUE (version_id, code),
  CONSTRAINT fk_plan_assumption_version FOREIGN KEY (version_id) REFERENCES plan_versions(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_assumption_values (
  assumption_id CHAR(36) NOT NULL,
  period_start DATE NOT NULL,
  value DECIMAL(24,8) NOT NULL,
  PRIMARY KEY (assumption_id, period_start),
  CONSTRAINT fk_plan_value_assumption FOREIGN KEY (assumption_id) REFERENCES plan_assumptions(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_drivers (
  id CHAR(36) PRIMARY KEY,
  version_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  dimension_id CHAR(36) NULL,
  formula VARCHAR(255) NOT NULL,
  CONSTRAINT fk_plan_driver_version FOREIGN KEY (version_id) REFERENCES plan_versions(id),
  CONSTRAINT fk_plan_driver_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_plan_driver_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_forecast_runs (
  id CHAR(36) PRIMARY KEY,
  version_id CHAR(36) NOT NULL,
  method_code VARCHAR(24) NOT NULL,
  window_months INT NULL,
  confidence INT NULL,
  history_from DATE NULL,
  history_to DATE NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_plan_run_version FOREIGN KEY (version_id) REFERENCES plan_versions(id),
  CONSTRAINT fk_plan_run_method FOREIGN KEY (method_code) REFERENCES plan_forecast_methods(code)
) ENGINE=InnoDB;
-- @@
-- Amounts are stated on the account's normal side and in the entity's functional currency.
-- For a balance sheet account the amount is the planned movement in the month.
CREATE TABLE plan_lines (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  version_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  dimension_id CHAR(36) NULL,
  dimension_key CHAR(36) GENERATED ALWAYS AS (COALESCE(dimension_id, '')) STORED,
  period_start DATE NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  lower_bound DECIMAL(19,4) NULL,
  upper_bound DECIMAL(19,4) NULL,
  source_code VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  driver_id CHAR(36) NULL,
  run_id CHAR(36) NULL,
  trace VARCHAR(600) NULL,
  CONSTRAINT uq_plan_line UNIQUE (version_id, account_id, dimension_key, period_start),
  CONSTRAINT chk_plan_line_month CHECK (DAYOFMONTH(period_start) = 1),
  CONSTRAINT fk_plan_line_version FOREIGN KEY (version_id) REFERENCES plan_versions(id),
  CONSTRAINT fk_plan_line_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_plan_line_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id),
  CONSTRAINT fk_plan_line_source FOREIGN KEY (source_code) REFERENCES plan_line_sources(code),
  CONSTRAINT fk_plan_line_driver FOREIGN KEY (driver_id) REFERENCES plan_drivers(id),
  CONSTRAINT fk_plan_line_run FOREIGN KEY (run_id) REFERENCES plan_forecast_runs(id),
  INDEX idx_plan_line_period (version_id, period_start)
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_scenarios (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  base_version_id CHAR(36) NOT NULL,
  type_code VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_plan_scenario UNIQUE (entity_id, name),
  CONSTRAINT fk_plan_scenario_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_plan_scenario_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_plan_scenario_version FOREIGN KEY (base_version_id) REFERENCES plan_versions(id),
  CONSTRAINT fk_plan_scenario_type FOREIGN KEY (type_code) REFERENCES plan_scenario_types(code)
) ENGINE=InnoDB;
-- @@
-- Adjustments compound on the base version's amounts. Exactly one of view or account is named.
CREATE TABLE plan_scenario_adjustments (
  id CHAR(36) PRIMARY KEY,
  scenario_id CHAR(36) NOT NULL,
  view_code VARCHAR(16) NULL,
  account_id CHAR(36) NULL,
  percent DECIMAL(9,4) NOT NULL,
  note VARCHAR(255) NULL,
  CONSTRAINT chk_plan_adjustment_target CHECK ((view_code IS NULL) <> (account_id IS NULL)),
  CONSTRAINT fk_plan_adjustment_scenario FOREIGN KEY (scenario_id) REFERENCES plan_scenarios(id),
  CONSTRAINT fk_plan_adjustment_view FOREIGN KEY (view_code) REFERENCES plan_views(code),
  CONSTRAINT fk_plan_adjustment_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_scenario_assumptions (
  scenario_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  value DECIMAL(24,8) NOT NULL,
  PRIMARY KEY (scenario_id, code),
  CONSTRAINT fk_plan_override_scenario FOREIGN KEY (scenario_id) REFERENCES plan_scenarios(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER plan_versions_guard_update BEFORE UPDATE ON plan_versions FOR EACH ROW
BEGIN
  IF OLD.status = 'LOCKED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'locked plan versions cannot change';
  END IF;
  IF OLD.status = 'APPROVED' AND (NEW.status <> 'LOCKED' OR NOT (NEW.approved_by <=> OLD.approved_by) OR NOT (NEW.approved_at <=> OLD.approved_at)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'approved plan versions can only be locked';
  END IF;
  IF NEW.entity_id <> OLD.entity_id OR NEW.kind <> OLD.kind OR NEW.start_month <> OLD.start_month OR NEW.months <> OLD.months THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'the scope of a plan version cannot change';
  END IF;
END;
-- @@
CREATE TRIGGER plan_versions_guard_delete BEFORE DELETE ON plan_versions FOR EACH ROW
BEGIN
  IF (SELECT is_editable FROM plan_version_statuses WHERE code = OLD.status) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only draft plan versions can be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_lines_guard_insert BEFORE INSERT ON plan_lines FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = NEW.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'plan lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_lines_guard_update BEFORE UPDATE ON plan_lines FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'plan lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_lines_guard_delete BEFORE DELETE ON plan_lines FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'plan lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_assumptions_guard_insert BEFORE INSERT ON plan_assumptions FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = NEW.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_assumptions_guard_update BEFORE UPDATE ON plan_assumptions FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_assumptions_guard_delete BEFORE DELETE ON plan_assumptions FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_values_guard_insert BEFORE INSERT ON plan_assumption_values FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_assumptions a JOIN plan_versions v ON v.id = a.version_id JOIN plan_version_statuses s ON s.code = v.status WHERE a.id = NEW.assumption_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_values_guard_update BEFORE UPDATE ON plan_assumption_values FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_assumptions a JOIN plan_versions v ON v.id = a.version_id JOIN plan_version_statuses s ON s.code = v.status WHERE a.id = OLD.assumption_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_values_guard_delete BEFORE DELETE ON plan_assumption_values FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_assumptions a JOIN plan_versions v ON v.id = a.version_id JOIN plan_version_statuses s ON s.code = v.status WHERE a.id = OLD.assumption_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_drivers_guard_insert BEFORE INSERT ON plan_drivers FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = NEW.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'drivers are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_drivers_guard_update BEFORE UPDATE ON plan_drivers FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'drivers are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER plan_drivers_guard_delete BEFORE DELETE ON plan_drivers FOR EACH ROW
BEGIN
  IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'drivers are locked once submitted';
  END IF;
END;
