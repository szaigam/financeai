-- Named, saved cash forecasts. A version keeps the exact items and engine result it was made from, so it can be compared
-- with later versions and with what actually happened. It is prepared by one person and approved by another; approving
-- one supersedes the company's previous approved version. Its figures never change once saved.
CREATE TABLE cash_forecast_versions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  as_of DATE NOT NULL,
  weeks INT NOT NULL,
  scenario_code VARCHAR(32) NULL,
  scenario_json JSON NULL,
  opening_cash DECIMAL(19,4) NOT NULL,
  closing_cash DECIMAL(19,4) NOT NULL,
  items_json JSON NOT NULL,
  result_json JSON NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'DRAFT',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  submitted_by CHAR(36) NULL,
  submitted_at DATETIME(3) NULL,
  decided_by CHAR(36) NULL,
  decided_at DATETIME(3) NULL,
  decision_note VARCHAR(500) NULL,
  superseded_at DATETIME(3) NULL,
  CONSTRAINT chk_cfv_status CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','SUPERSEDED')),
  CONSTRAINT chk_cfv_maker_checker CHECK (decided_by IS NULL OR decided_by <> created_by),
  CONSTRAINT fk_cfv_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_cfv_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_cfv_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_cfv_decider FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT uq_cfv_name UNIQUE (entity_id, name),
  INDEX idx_cfv_entity (entity_id, status, as_of)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER cash_forecast_versions_guard_update BEFORE UPDATE ON cash_forecast_versions FOR EACH ROW
BEGIN
  IF NEW.items_json <> OLD.items_json OR NEW.result_json <> OLD.result_json OR NEW.opening_cash <> OLD.opening_cash
     OR NEW.closing_cash <> OLD.closing_cash OR NEW.as_of <> OLD.as_of OR NEW.entity_id <> OLD.entity_id OR NEW.created_by <> OLD.created_by THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a saved cash forecast cannot change';
  END IF;
  IF OLD.status IN ('REJECTED','SUPERSEDED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a rejected or superseded cash forecast is final';
  END IF;
END;
-- @@
CREATE TRIGGER cash_forecast_versions_guard_delete BEFORE DELETE ON cash_forecast_versions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'cash forecast versions cannot be deleted';
-- @@
INSERT INTO permissions (code, description)
SELECT 'treasury.approve', 'Approve or reject saved cash forecasts'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE code = 'treasury.approve');
-- @@
INSERT IGNORE INTO role_permissions (role_code, permission_code) VALUES ('CFO','treasury.approve'),('CONTROLLER','treasury.approve');
-- @@
-- Actual cash that no forecast line predicts is still shown against forecast, under these headings.
INSERT INTO forecast_sources (code, label, flow, basis_code, note, sort_order) VALUES
  ('DEBT_DRAWDOWN', 'Loan drawdowns', 'IN', 'MEASURED', 'Actual only: principal drawn on debt facilities', 20),
  ('OTHER', 'Other cash movements', 'IN', 'MEASURED', 'Actual only: cash journals not tied to an invoice, bill payment or loan', 21)
ON DUPLICATE KEY UPDATE label = VALUES(label), note = VALUES(note);
