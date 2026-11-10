-- Project and contract accounting, and payroll journals. Job costing reuses the PROJECT dimension on journal lines.
-- Payroll holds no statutory rates: deductions and contributions are entered or imported.

INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','1160','Contract assets','OTHER_CURRENT_ASSET','OPERATING'),
  ('STANDARD','2310','Salaries payable','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','2340','Payroll deductions and contributions payable','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','2460','Contract liabilities','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','4200','Contract revenue','REVENUE','OPERATING'),
  ('STANDARD','5110','Direct labour on projects','COGS','OPERATING'),
  ('STANDARD','5120','Indirect costs allocated to projects','COGS','OPERATING'),
  ('STANDARD','6010','Labour absorbed by projects','OPEX','OPERATING'),
  ('STANDARD','6020','Indirect costs absorbed by projects','OPEX','OPERATING'),
  ('STANDARD','6030','Employer payroll contributions','OPEX','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD'
    AND x.code IN ('1160','2310','2340','2460','4200','5110','5120','6010','6020','6030')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('CONTRACT_ASSET','Contract assets','1160',TRUE),
  ('CONTRACT_LIABILITY','Contract liabilities','2460',TRUE),
  ('CONTRACT_REVENUE','Contract revenue','4200',FALSE),
  ('PROJECT_LABOUR','Direct labour on projects','5110',FALSE),
  ('PROJECT_LABOUR_ABSORBED','Labour absorbed by projects','6010',FALSE),
  ('PROJECT_INDIRECT','Indirect costs allocated to projects','5120',FALSE),
  ('PROJECT_INDIRECT_ABSORBED','Indirect costs absorbed by projects','6020',FALSE),
  ('SALARIES_PAYABLE','Salaries payable','2310',TRUE),
  ('PAYROLL_LIABILITIES','Payroll deductions and contributions payable','2340',FALSE),
  ('PAYROLL_CONTRIBUTIONS','Employer payroll contributions','6030',FALSE);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code
  WHERE r.code IN ('CONTRACT_ASSET','CONTRACT_LIABILITY','CONTRACT_REVENUE','PROJECT_LABOUR','PROJECT_LABOUR_ABSORBED',
    'PROJECT_INDIRECT','PROJECT_INDIRECT_ABSORBED','SALARIES_PAYABLE','PAYROLL_LIABILITIES','PAYROLL_CONTRIBUTIONS');
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('project_overrun_warning_percent','90','Percent of a cost budget at which a project is flagged as nearing overrun');
-- @@
CREATE TABLE project_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  accepts_postings BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_cost_classes (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  is_direct BOOLEAN NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_account_class_templates (
  account_code VARCHAR(32) PRIMARY KEY,
  class_code VARCHAR(16) NOT NULL,
  CONSTRAINT fk_pact_class FOREIGN KEY (class_code) REFERENCES project_cost_classes(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_account_classes (
  tenant_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  class_code VARCHAR(16) NOT NULL,
  PRIMARY KEY (tenant_id, account_id),
  CONSTRAINT fk_pac_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_pac_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_pac_class FOREIGN KEY (class_code) REFERENCES project_cost_classes(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE completion_methods (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  needs_estimate BOOLEAN NOT NULL,
  needs_percent BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_allocation_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  basis VARCHAR(16) NOT NULL,
  debit_role VARCHAR(32) NOT NULL,
  credit_role VARCHAR(32) NOT NULL,
  number_prefix VARCHAR(8) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_alloc_basis CHECK (basis IN ('QUANTITY_RATE','WEIGHT')),
  CONSTRAINT fk_alloc_debit_role FOREIGN KEY (debit_role) REFERENCES control_account_roles(code),
  CONSTRAINT fk_alloc_credit_role FOREIGN KEY (credit_role) REFERENCES control_account_roles(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE projects (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  customer_id CHAR(36) NULL,
  dimension_id CHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PLANNED',
  start_date DATE NOT NULL,
  end_date DATE NULL,
  budget_revenue DECIMAL(19,4) NOT NULL DEFAULT 0,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_project UNIQUE (tenant_id, code),
  CONSTRAINT uq_project_dimension UNIQUE (dimension_id),
  CONSTRAINT chk_project_dates CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT fk_project_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_project_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_project_customer FOREIGN KEY (customer_id) REFERENCES parties(id),
  CONSTRAINT fk_project_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id),
  CONSTRAINT fk_project_status FOREIGN KEY (status) REFERENCES project_statuses(code),
  INDEX idx_project_entity (entity_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_budgets (
  project_id CHAR(36) NOT NULL,
  class_code VARCHAR(16) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (project_id, class_code),
  CONSTRAINT chk_budget_amount CHECK (amount >= 0),
  CONSTRAINT fk_budget_project FOREIGN KEY (project_id) REFERENCES projects(id),
  CONSTRAINT fk_budget_class FOREIGN KEY (class_code) REFERENCES project_cost_classes(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_contracts (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  project_id CHAR(36) NOT NULL,
  reference VARCHAR(64) NOT NULL,
  contract_value DECIMAL(19,4) NOT NULL,
  method_code VARCHAR(16) NOT NULL,
  estimated_total_cost DECIMAL(19,4) NULL,
  revenue_account_id CHAR(36) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_contract_project UNIQUE (project_id),
  CONSTRAINT chk_contract_value CHECK (contract_value > 0),
  CONSTRAINT fk_contract_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_contract_project FOREIGN KEY (project_id) REFERENCES projects(id),
  CONSTRAINT fk_contract_method FOREIGN KEY (method_code) REFERENCES completion_methods(code),
  CONSTRAINT fk_contract_revenue FOREIGN KEY (revenue_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE revenue_recognitions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  contract_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  live_period_id CHAR(36) NULL,
  recognised_on DATE NOT NULL,
  percent_complete DECIMAL(9,4) NOT NULL,
  contract_value DECIMAL(19,4) NOT NULL,
  cumulative_cost DECIMAL(19,4) NOT NULL,
  estimated_total_cost DECIMAL(19,4) NULL,
  cumulative_revenue DECIMAL(19,4) NOT NULL,
  billed_to_date DECIMAL(19,4) NOT NULL,
  revenue_adjustment DECIMAL(19,4) NOT NULL,
  contract_asset DECIMAL(19,4) NOT NULL,
  contract_liability DECIMAL(19,4) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_recognition_live UNIQUE (contract_id, live_period_id),
  CONSTRAINT chk_recognition_status CHECK (status IN ('SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT fk_recognition_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_recognition_contract FOREIGN KEY (contract_id) REFERENCES project_contracts(id),
  CONSTRAINT fk_recognition_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_recognition_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_recognition (entity_id, status, recognised_on)
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_allocations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  type_code VARCHAR(16) NOT NULL,
  number VARCHAR(32) NULL,
  allocation_date DATE NOT NULL,
  narration VARCHAR(255) NOT NULL,
  total DECIMAL(19,4) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_allocation_number UNIQUE (entity_id, number),
  CONSTRAINT chk_allocation_status CHECK (status IN ('SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT fk_allocation_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_allocation_type FOREIGN KEY (type_code) REFERENCES project_allocation_types(code),
  CONSTRAINT fk_allocation_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_allocation (entity_id, status, allocation_date)
) ENGINE=InnoDB;
-- @@
CREATE TABLE project_allocation_lines (
  id CHAR(36) PRIMARY KEY,
  allocation_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  project_id CHAR(36) NOT NULL,
  resource VARCHAR(120) NULL,
  quantity DECIMAL(19,4) NULL,
  unit_rate DECIMAL(19,4) NULL,
  weight DECIMAL(19,4) NULL,
  amount DECIMAL(19,4) NOT NULL,
  CONSTRAINT uq_allocation_line UNIQUE (allocation_id, line_no),
  CONSTRAINT chk_allocation_amount CHECK (amount >= 0),
  CONSTRAINT fk_allocline_allocation FOREIGN KEY (allocation_id) REFERENCES project_allocations(id),
  CONSTRAINT fk_allocline_project FOREIGN KEY (project_id) REFERENCES projects(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER revenue_recognitions_guard_update BEFORE UPDATE ON revenue_recognitions FOR EACH ROW
BEGIN
  IF OLD.status IN ('POSTED','VOID') AND (NEW.status NOT IN ('POSTED','VOID')
    OR NEW.cumulative_revenue <> OLD.cumulative_revenue OR NEW.revenue_adjustment <> OLD.revenue_adjustment
    OR NEW.contract_asset <> OLD.contract_asset OR NEW.contract_liability <> OLD.contract_liability
    OR NEW.billed_to_date <> OLD.billed_to_date OR NEW.percent_complete <> OLD.percent_complete) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted revenue recognitions are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER revenue_recognitions_guard_delete BEFORE DELETE ON revenue_recognitions FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'revenue recognitions cannot be deleted';
END;
-- @@
CREATE TRIGGER project_allocations_guard_update BEFORE UPDATE ON project_allocations FOR EACH ROW
BEGIN
  IF NEW.total <> OLD.total OR NEW.allocation_date <> OLD.allocation_date OR (OLD.status = 'POSTED' AND NEW.status <> 'VOID') OR OLD.status = 'VOID' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted allocations are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER project_allocations_guard_delete BEFORE DELETE ON project_allocations FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocations cannot be deleted';
END;
-- @@
CREATE TRIGGER project_allocation_lines_guard_update BEFORE UPDATE ON project_allocation_lines FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocation lines are immutable';
END;
-- @@
CREATE TRIGGER project_allocation_lines_guard_delete BEFORE DELETE ON project_allocation_lines FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocation lines are immutable';
END;
-- @@
CREATE TABLE employee_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  in_regular_runs BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE payroll_component_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  needs_expense_account BOOLEAN NOT NULL,
  needs_liability_account BOOLEAN NOT NULL,
  prefilled_from_employee BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE payroll_run_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE salary_structures (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_salary_structure UNIQUE (entity_id, code),
  CONSTRAINT fk_structure_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_structure_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE salary_components (
  id CHAR(36) PRIMARY KEY,
  structure_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  expense_account_id CHAR(36) NULL,
  liability_account_id CHAR(36) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT uq_salary_component UNIQUE (structure_id, code),
  CONSTRAINT fk_component_structure FOREIGN KEY (structure_id) REFERENCES salary_structures(id),
  CONSTRAINT fk_component_type FOREIGN KEY (type_code) REFERENCES payroll_component_types(code),
  CONSTRAINT fk_component_expense FOREIGN KEY (expense_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_component_liability FOREIGN KEY (liability_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE employees (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NULL,
  structure_id CHAR(36) NOT NULL,
  hire_date DATE NOT NULL,
  termination_date DATE NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_employee UNIQUE (entity_id, code),
  CONSTRAINT fk_employee_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_employee_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_employee_structure FOREIGN KEY (structure_id) REFERENCES salary_structures(id),
  CONSTRAINT fk_employee_status FOREIGN KEY (status) REFERENCES employee_statuses(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE employee_salary_items (
  employee_id CHAR(36) NOT NULL,
  component_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (employee_id, component_id),
  CONSTRAINT chk_salary_item CHECK (amount >= 0),
  CONSTRAINT fk_item_employee FOREIGN KEY (employee_id) REFERENCES employees(id),
  CONSTRAINT fk_item_component FOREIGN KEY (component_id) REFERENCES salary_components(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payroll_runs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  number VARCHAR(32) NULL,
  run_type VARCHAR(24) NOT NULL,
  period_id CHAR(36) NOT NULL,
  live_key VARCHAR(16) NULL,
  employee_id CHAR(36) NULL,
  run_date DATE NOT NULL,
  reason VARCHAR(255) NULL,
  gross DECIMAL(19,4) NOT NULL DEFAULT 0,
  deductions DECIMAL(19,4) NOT NULL DEFAULT 0,
  contributions DECIMAL(19,4) NOT NULL DEFAULT 0,
  net_pay DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  journal_id CHAR(36) NULL,
  payment_journal_id CHAR(36) NULL,
  bank_account_id CHAR(36) NULL,
  paid_on DATE NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_payroll_number UNIQUE (entity_id, number),
  CONSTRAINT uq_payroll_live UNIQUE (entity_id, period_id, live_key),
  CONSTRAINT chk_payroll_status CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','PAYING','PAID','VOID')),
  CONSTRAINT fk_payroll_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_payroll_type FOREIGN KEY (run_type) REFERENCES payroll_run_types(code),
  CONSTRAINT fk_payroll_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_payroll_employee FOREIGN KEY (employee_id) REFERENCES employees(id),
  CONSTRAINT fk_payroll_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  CONSTRAINT fk_payroll_payment FOREIGN KEY (payment_journal_id) REFERENCES journals(id),
  CONSTRAINT fk_payroll_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  INDEX idx_payroll (tenant_id, entity_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payroll_run_lines (
  id CHAR(36) PRIMARY KEY,
  run_id CHAR(36) NOT NULL,
  employee_id CHAR(36) NOT NULL,
  component_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NULL,
  CONSTRAINT uq_payroll_line UNIQUE (run_id, employee_id, component_id),
  CONSTRAINT chk_payroll_line CHECK (amount IS NULL OR amount >= 0),
  CONSTRAINT fk_payline_run FOREIGN KEY (run_id) REFERENCES payroll_runs(id),
  CONSTRAINT fk_payline_employee FOREIGN KEY (employee_id) REFERENCES employees(id),
  CONSTRAINT fk_payline_component FOREIGN KEY (component_id) REFERENCES salary_components(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER payroll_runs_guard_update BEFORE UPDATE ON payroll_runs FOR EACH ROW
BEGIN
  IF OLD.status NOT IN ('DRAFT','REJECTED') AND (NEW.gross <> OLD.gross OR NEW.deductions <> OLD.deductions
    OR NEW.contributions <> OLD.contributions OR NEW.net_pay <> OLD.net_pay OR NEW.run_date <> OLD.run_date) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll figures are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER payroll_runs_guard_delete BEFORE DELETE ON payroll_runs FOR EACH ROW
BEGIN
  IF OLD.status NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted payroll runs cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER payroll_run_lines_guard_insert BEFORE INSERT ON payroll_run_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM payroll_runs WHERE id = NEW.run_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER payroll_run_lines_guard_update BEFORE UPDATE ON payroll_run_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM payroll_runs WHERE id = OLD.run_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER payroll_run_lines_guard_delete BEFORE DELETE ON payroll_run_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM payroll_runs WHERE id = OLD.run_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll lines are locked once submitted';
  END IF;
END;
-- @@
INSERT INTO project_statuses (code, label, accepts_postings, sort_order) VALUES
  ('PLANNED','Planned',1,1),('ACTIVE','Active',1,2),('ON_HOLD','On hold',1,3),('COMPLETED','Completed',1,4),('CLOSED','Closed',0,5);
-- @@
INSERT INTO project_cost_classes (code, label, is_direct, is_default, sort_order) VALUES
  ('LABOUR','Labour',1,0,1),('MATERIAL','Materials',1,0,2),('SUBCONTRACT','Subcontractors',1,0,3),
  ('OTHER_DIRECT','Other direct costs',1,1,4),('INDIRECT','Indirect costs',0,0,5);
-- @@
INSERT INTO project_account_class_templates (account_code, class_code) VALUES
  ('5000','MATERIAL'),('5110','LABOUR'),('5120','INDIRECT'),('6000','LABOUR'),('6030','LABOUR');
-- @@
INSERT INTO project_account_classes (tenant_id, account_id, class_code)
  SELECT a.tenant_id, a.id, x.class_code FROM accounts a JOIN project_account_class_templates x ON x.account_code = a.code;
-- @@
INSERT INTO completion_methods (code, label, needs_estimate, needs_percent, sort_order) VALUES
  ('COST_TO_COST','Cost to cost (cost incurred over estimated total cost)',1,0,1),
  ('SURVEY','Surveyed percentage of completion',0,1,2);
-- @@
INSERT INTO project_allocation_types (code, label, basis, debit_role, credit_role, number_prefix, sort_order) VALUES
  ('LABOUR','Resource and labour cost','QUANTITY_RATE','PROJECT_LABOUR','PROJECT_LABOUR_ABSORBED','LAB',1),
  ('INDIRECT','Indirect cost pool','WEIGHT','PROJECT_INDIRECT','PROJECT_INDIRECT_ABSORBED','OHD',2);
-- @@
INSERT INTO employee_statuses (code, label, in_regular_runs, sort_order) VALUES
  ('ACTIVE','Active',1,1),('LEAVING','Final settlement in progress',0,2),('SETTLED','Settled and left',0,3);
-- @@
INSERT INTO payroll_component_types (code, label, needs_expense_account, needs_liability_account, prefilled_from_employee, sort_order) VALUES
  ('EARNING','Earning',1,0,1,1),('DEDUCTION','Deduction',0,1,0,2),('EMPLOYER_CONTRIBUTION','Employer contribution',1,1,0,3);
-- @@
INSERT INTO payroll_run_types (code, label, sort_order) VALUES ('REGULAR','Regular payroll',1),('FINAL_SETTLEMENT','Final settlement',2);
-- @@
INSERT INTO permissions (code, description) VALUES
  ('projects.manage','Maintain projects and contracts, and prepare allocations and revenue recognition'),
  ('payroll.read','View employees and payroll runs'),
  ('payroll.manage','Maintain employees and salary structures, and prepare and pay payroll');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','projects.manage'),('CONTROLLER','projects.manage'),('ADMIN','projects.manage'),
  ('ACCOUNTANT','payroll.read'),('CONTROLLER','payroll.read'),('ADMIN','payroll.read'),('CFO','payroll.read'),('AUDITOR','payroll.read'),
  ('ACCOUNTANT','payroll.manage'),('CONTROLLER','payroll.manage'),('ADMIN','payroll.manage');
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES
  ('projects','accounts','Project Accounting','/projects','ledger.read',30),
  ('payroll','accounts','Payroll','/payroll','payroll.read',31);
