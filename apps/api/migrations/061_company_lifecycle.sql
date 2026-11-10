-- Company lifecycle: profile fields, archiving, legal hold and statutory retention, and permanent company deletion.
-- Deletion follows the schema's own foreign keys; company_deletion_rules adds links the schema cannot express
-- (columns without a foreign key, cross-company blockers, ids kept in text lists). Everything here is data.
CREATE TABLE company_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  description VARCHAR(255) NOT NULL,
  -- Whether journals, documents and payments may be added for a company in this status.
  allows_postings BOOLEAN NOT NULL,
  -- Whether the company appears in default company lists.
  is_default_listed BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO company_statuses (code, label, description, allows_postings, is_default_listed, sort_order) VALUES
('ACTIVE','Active','Open for transactions.',1,1,1),
('ARCHIVED','Archived','Read-only. History is kept and an administrator can restore it.',0,0,2);
-- @@
CREATE TABLE company_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO company_types (code, label, sort_order) VALUES
('PRIVATE_LIMITED','Private limited company',1),('PUBLIC_LIMITED','Public limited company',2),
('LLP','Limited liability partnership',3),('PARTNERSHIP','Partnership',4),('SOLE_PROPRIETOR','Sole proprietorship',5),
('BRANCH','Branch or division',6),('NON_PROFIT','Non-profit organisation',7),('GOVERNMENT','Government body',8),('OTHER','Other',9);
-- @@
CREATE TABLE industries (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO industries (code, label, sort_order) VALUES
('AGRICULTURE','Agriculture',1),('MINING','Mining and quarrying',2),('MANUFACTURING','Manufacturing',3),
('UTILITIES','Electricity, gas and water',4),('CONSTRUCTION','Construction and real estate',5),('TRADE','Wholesale and retail trade',6),
('TRANSPORT','Transport and logistics',7),('HOSPITALITY','Hotels and restaurants',8),('TECHNOLOGY','Information technology and software',9),
('TELECOM','Telecommunications and media',10),('FINANCE','Banking and financial services',11),('INSURANCE','Insurance',12),
('PROFESSIONAL','Professional services',13),('HEALTHCARE','Healthcare and pharmaceuticals',14),('EDUCATION','Education',15),
('PUBLIC','Public administration',16),('NON_PROFIT','Non-profit and social services',17),('OTHER','Other',18);
-- @@
ALTER TABLE legal_entities
  ADD COLUMN legal_name VARCHAR(200) NULL AFTER name,
  ADD COLUMN registration_number VARCHAR(64) NULL AFTER legal_name,
  ADD COLUMN company_type_code VARCHAR(24) NULL AFTER registration_number,
  ADD COLUMN industry_code VARCHAR(24) NULL AFTER company_type_code,
  ADD COLUMN address_line VARCHAR(255) NULL,
  ADD COLUMN city VARCHAR(96) NULL,
  ADD COLUMN postal_code VARCHAR(24) NULL,
  ADD COLUMN contact_email VARCHAR(190) NULL,
  ADD COLUMN contact_phone VARCHAR(40) NULL,
  ADD COLUMN time_zone VARCHAR(64) NULL,
  ADD COLUMN status_code VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN archived_at DATETIME(3) NULL,
  ADD COLUMN archived_by CHAR(36) NULL,
  -- A legal hold blocks permanent deletion until an administrator lifts it.
  ADD COLUMN legal_hold BOOLEAN NOT NULL DEFAULT 0,
  ADD COLUMN legal_hold_reason VARCHAR(500) NULL,
  ADD COLUMN updated_at DATETIME(3) NULL,
  ADD CONSTRAINT fk_entity_status FOREIGN KEY (status_code) REFERENCES company_statuses (code),
  ADD CONSTRAINT fk_entity_company_type FOREIGN KEY (company_type_code) REFERENCES company_types (code),
  ADD CONSTRAINT fk_entity_industry FOREIGN KEY (industry_code) REFERENCES industries (code),
  -- One registration number per country within an organisation; several companies may have none.
  ADD UNIQUE KEY uq_entity_registration (tenant_id, jurisdiction_code, registration_number);
-- @@
-- Years accounting records must be kept after the period they relate to. NULL means no rule is configured, which a
-- qualified person must set for each country before it is relied on; until then deletion is not held back by it.
ALTER TABLE jurisdictions ADD COLUMN record_retention_years SMALLINT NULL;
-- @@
CREATE TABLE company_deletion_rules (
  table_name VARCHAR(64) NOT NULL,
  column_name VARCHAR(64) NOT NULL,
  -- LINK: the column refers to ref_table.ref_column without a foreign key, and its rows go with the referenced row.
  -- BLOCK: a row referring to the company's records through this column, and not itself deleted, stops the deletion.
  -- CSV_LIST: the column holds comma-separated company ids; the deleted company's id is removed from the list.
  -- JSON_LIST: the column holds a JSON array of objects with an entityId; entries for the deleted company are removed.
  rule_code VARCHAR(16) NOT NULL,
  ref_table VARCHAR(64) NOT NULL,
  ref_column VARCHAR(64) NOT NULL DEFAULT 'id',
  message VARCHAR(400) NOT NULL,
  sort_order INT NOT NULL,
  PRIMARY KEY (table_name, column_name, rule_code),
  CONSTRAINT chk_deletion_rule CHECK (rule_code IN ('LINK','BLOCK','CSV_LIST','JSON_LIST'))
) ENGINE=InnoDB;
-- @@
INSERT INTO company_deletion_rules (table_name, column_name, rule_code, ref_table, ref_column, message, sort_order) VALUES
('account_substantiations','entity_id','LINK','legal_entities','id','Balance substantiations of the company.',1),
('bad_debt_writeoffs','entity_id','LINK','legal_entities','id','Bad debt write-offs of the company.',2),
('import_batches','entity_id','LINK','legal_entities','id','Data imports into the company.',3),
('ai_inference_audit','entity_id','LINK','legal_entities','id','AI requests made in the company.',4),
('ai_knowledge_documents','entity_id','LINK','legal_entities','id','AI knowledge documents of the company.',5),
('ai_knowledge_chunks','document_id','LINK','ai_knowledge_documents','id','Indexed passages of the company''s AI knowledge documents.',6),
('intercompany_transactions','from_entity_id','BLOCK','legal_entities','id','Intercompany transactions with other companies in a group exist. They are posted records of both companies; settle or reverse them before deleting.',10),
('intercompany_transactions','to_entity_id','BLOCK','legal_entities','id','Intercompany transactions with other companies in a group exist. They are posted records of both companies; settle or reverse them before deleting.',11),
('group_members','holder_entity_id','BLOCK','legal_entities','id','The company holds the investment in other members of a consolidation group. Change those members'' holder first.',12),
('consolidation_adjustment_lines','entity_id','BLOCK','legal_entities','id','Posted consolidation adjustments of a group include the company. Consolidation adjustments cannot be removed, so the company must stay.',13),
('fx_revaluation_lines','counterparty_entity_id','BLOCK','legal_entities','id','Another company''s currency revaluation names this company as counterparty.',14),
('invitations','entity_ids','CSV_LIST','legal_entities','id','Pending invitations giving access to the company.',20),
('invitations','company_roles','JSON_LIST','legal_entities','id','Pending invitations giving a role in the company.',21);
-- @@
CREATE TABLE company_data_categories (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO company_data_categories (code, label, sort_order) VALUES
('PROFILE','Company profile',1),('ACCESS','Company memberships and roles',2),('PERIODS','Accounting periods and close',3),
('LEDGER','Journal entries and general ledger',4),('SUBLEDGER','Receivables and payables',5),('BANK','Bank accounts and statements',6),
('ASSETS','Fixed assets and depreciation',7),('INVENTORY','Inventory and warehouses',8),('PURCHASING','Purchase orders and receipts',9),
('EXPENSES','Expense claims',10),('PAYROLL','Payroll',11),('PROJECTS','Projects',12),('TAX','Tax registrations and returns',13),
('PLANNING','Budgets, forecasts and scenarios',14),('MODELS','Financial models, valuation and deals',15),('TREASURY','Treasury, debt and investments',16),
('IMPORTS','Statement uploads and data imports',17),('INTEGRATIONS','Integration connections and sync history',18),
('GROUP','Consolidation and intercompany',19),('ASSURANCE','Audit, risk and compliance',20),('REPORTS','Report packs and schedules',21),
('TASKS','Tasks and attachments',22),('AI','AI conversations and knowledge',23),('OTHER','Other company records',99);
-- @@
-- The category each company-owned table counts under in the deletion impact. A table not listed counts under OTHER.
CREATE TABLE company_data_tables (
  table_name VARCHAR(64) PRIMARY KEY,
  category_code VARCHAR(24) NOT NULL,
  CONSTRAINT fk_company_data_category FOREIGN KEY (category_code) REFERENCES company_data_categories (code)
) ENGINE=InnoDB;
-- @@
INSERT INTO company_data_tables (table_name, category_code) VALUES
('legal_entities','PROFILE'),
('user_entities','ACCESS'),('user_entity_roles','ACCESS'),
('accounting_periods','PERIODS'),('document_sequences','PERIODS'),('close_tasks','PERIODS'),('account_substantiations','PERIODS'),
('journals','LEDGER'),('journal_lines','LEDGER'),('journal_line_dimensions','LEDGER'),('journal_templates','LEDGER'),
('documents','SUBLEDGER'),('document_lines','SUBLEDGER'),('document_line_dimensions','SUBLEDGER'),('payments','SUBLEDGER'),
('payment_allocations','SUBLEDGER'),('collection_reminders','SUBLEDGER'),('bad_debt_writeoffs','SUBLEDGER'),('party_credit_limits','SUBLEDGER'),
('ecl_rates','SUBLEDGER'),('ecl_runs','SUBLEDGER'),('revenue_recognitions','SUBLEDGER'),
('bank_accounts','BANK'),('bank_statement_lines','BANK'),
('fixed_assets','ASSETS'),('depreciation_runs','ASSETS'),('depreciation_lines','ASSETS'),
('warehouses','INVENTORY'),('stock_documents','INVENTORY'),('stock_lines','INVENTORY'),('cost_layers','INVENTORY'),('item_entity_values','INVENTORY'),
('purchase_orders','PURCHASING'),('purchase_order_lines','PURCHASING'),('purchase_bill_links','PURCHASING'),('goods_receipts','PURCHASING'),('goods_receipt_lines','PURCHASING'),
('expense_claims','EXPENSES'),('expense_lines','EXPENSES'),('expense_line_dimensions','EXPENSES'),('expense_policies','EXPENSES'),
('employees','PAYROLL'),('employee_salary_items','PAYROLL'),('salary_structures','PAYROLL'),('salary_components','PAYROLL'),('payroll_runs','PAYROLL'),('payroll_run_lines','PAYROLL'),
('projects','PROJECTS'),('project_allocations','PROJECTS'),('project_allocation_lines','PROJECTS'),('project_budgets','PROJECTS'),('project_contracts','PROJECTS'),
('tax_registrations','TAX'),('tax_returns','TAX'),('tax_return_lines','TAX'),
('plan_versions','PLANNING'),('plan_lines','PLANNING'),('plan_assumptions','PLANNING'),('plan_assumption_values','PLANNING'),('plan_drivers','PLANNING'),
('plan_forecast_runs','PLANNING'),('plan_scenarios','PLANNING'),('plan_scenario_adjustments','PLANNING'),('plan_scenario_assumptions','PLANNING'),
('finance_models','MODELS'),('finance_model_versions','MODELS'),('peer_benchmarks','MODELS'),('deals','MODELS'),('deal_actions','MODELS'),
('deal_documents','MODELS'),('deal_findings','MODELS'),('deal_stage_events','MODELS'),('deal_stage_requests','MODELS'),('deal_tasks','MODELS'),
('pitchbooks','MODELS'),('pitchbook_sections','MODELS'),
('debt_facilities','TREASURY'),('debt_transactions','TREASURY'),('facility_rate_changes','TREASURY'),('loan_schedule_lines','TREASURY'),
('covenants','TREASURY'),('covenant_tests','TREASURY'),('investment_holdings','TREASURY'),('treasury_policies','TREASURY'),
('scheduled_cash_items','TREASURY'),('fx_revaluation_runs','TREASURY'),('fx_revaluation_lines','TREASURY'),
('statement_imports','IMPORTS'),('statement_import_columns','IMPORTS'),('statement_import_journals','IMPORTS'),('statement_import_lines','IMPORTS'),
('statement_line_maps','IMPORTS'),('import_batches','IMPORTS'),('import_rows','IMPORTS'),('import_journals','IMPORTS'),
('connections','INTEGRATIONS'),('connection_datasets','INTEGRATIONS'),('connection_records','INTEGRATIONS'),('connection_value_maps','INTEGRATIONS'),
('sync_runs','INTEGRATIONS'),('sync_run_logs','INTEGRATIONS'),
('group_members','GROUP'),('intercompany_transactions','GROUP'),('consolidation_adjustment_lines','GROUP'),
('audit_engagements','ASSURANCE'),('audit_findings','ASSURANCE'),('audit_samples','ASSURANCE'),('audit_workpapers','ASSURANCE'),('risks','ASSURANCE'),
('operational_events','ASSURANCE'),('anomaly_reviews','ASSURANCE'),('compliance_obligations','ASSURANCE'),('compliance_completions','ASSURANCE'),('automation_exceptions','ASSURANCE'),
('report_packs','REPORTS'),('report_pack_sections','REPORTS'),('report_schedules','REPORTS'),
('tasks','TASKS'),('task_comments','TASKS'),('task_attachments','TASKS'),
('ai_conversations','AI'),('ai_messages','AI'),('ai_tool_calls','AI'),('ai_inference_audit','AI'),('ai_knowledge_documents','AI'),('ai_knowledge_chunks','AI');
-- @@
CREATE TABLE company_deletion_job_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  is_final BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO company_deletion_job_statuses (code, label, is_final, sort_order) VALUES
('QUEUED','Queued',0,1),('RUNNING','Deleting',0,2),('COMPLETED','Deleted',1,3),('FAILED','Failed, nothing deleted',1,4),('BLOCKED','Blocked',1,5);
-- @@
-- One row per deletion. It keeps only what accountability needs (who, when, which company, counts), never the deleted
-- records, and has no foreign key to the company, which no longer exists once the job completes.
CREATE TABLE company_deletion_jobs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  deleted_company_id CHAR(36) NOT NULL,
  company_name VARCHAR(160) NOT NULL,
  status_code VARCHAR(16) NOT NULL,
  stage VARCHAR(120) NULL,
  progress_percent TINYINT NOT NULL DEFAULT 0,
  impact_json LONGTEXT NULL,
  report_json LONGTEXT NULL,
  error_text VARCHAR(2000) NULL,
  attempts INT NOT NULL DEFAULT 0,
  requested_by CHAR(36) NOT NULL,
  requested_by_name VARCHAR(160) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  started_at DATETIME(3) NULL,
  finished_at DATETIME(3) NULL,
  KEY idx_deletion_tenant (tenant_id, created_at),
  KEY idx_deletion_status (status_code),
  CONSTRAINT fk_deletion_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_deletion_status FOREIGN KEY (status_code) REFERENCES company_deletion_job_statuses (code)
) ENGINE=InnoDB;
-- @@
INSERT INTO permissions (code, description, scope) VALUES
('entities.delete','Permanently delete a company and everything it owns','ORGANISATION');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES ('ADMIN','entities.delete');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('company_statuses','ACCOUNTING','Company statuses','Lifecycle states of a company and whether each accepts transactions.','EDIT','code',40),
('company_types','ACCOUNTING','Company types','Legal forms offered when a company is created.','FULL','',41),
('industries','ACCOUNTING','Industries','Industries a company can be classed under.','FULL','',42),
('company_data_categories','PLATFORM','Company data categories','Headings under which a company deletion counts records.','FULL','',60),
('company_data_tables','PLATFORM','Company data tables','The category each company-owned table counts under.','EDIT','table_name',61),
('company_deletion_rules','PLATFORM','Company deletion rules','Links, blockers and id lists that company deletion follows beyond foreign keys.','READ','',62),
('company_deletion_job_statuses','PLATFORM','Company deletion statuses','States of a company deletion job.','READ','',63);
-- @@
-- Archived companies take no new transactions, whichever screen or import tries to add them.
CREATE TRIGGER journals_guard_company_status BEFORE INSERT ON journals FOR EACH ROW
BEGIN
  IF (SELECT s.allows_postings FROM legal_entities e JOIN company_statuses s ON s.code = e.status_code WHERE e.id = NEW.entity_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This company is archived. Restore it before adding transactions.';
  END IF;
END;
-- @@
CREATE TRIGGER documents_guard_company_status BEFORE INSERT ON documents FOR EACH ROW
BEGIN
  IF (SELECT s.allows_postings FROM legal_entities e JOIN company_statuses s ON s.code = e.status_code WHERE e.id = NEW.entity_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This company is archived. Restore it before adding transactions.';
  END IF;
END;
-- @@
CREATE TRIGGER payments_guard_company_status BEFORE INSERT ON payments FOR EACH ROW
BEGIN
  IF (SELECT s.allows_postings FROM legal_entities e JOIN company_statuses s ON s.code = e.status_code WHERE e.id = NEW.entity_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This company is archived. Restore it before adding transactions.';
  END IF;
END;
-- @@
-- Delete guards on company-owned tables give way only to the company deletion engine, which sets @finai_company_purge
-- on its own connection for the length of one transaction. Bodies are otherwise unchanged.
DROP TRIGGER consolidation_adjustment_lines_guard_delete;
-- @@
CREATE TRIGGER consolidation_adjustment_lines_guard_delete BEFORE DELETE ON consolidation_adjustment_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consolidation adjustment lines cannot be deleted';
  END IF;
END;
-- @@
DROP TRIGGER covenant_tests_guard_delete;
-- @@
CREATE TRIGGER covenant_tests_guard_delete BEFORE DELETE ON covenant_tests FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'covenant test results are a record and cannot change';
  END IF;
END;
-- @@
DROP TRIGGER debt_transactions_guard_delete;
-- @@
CREATE TRIGGER debt_transactions_guard_delete BEFORE DELETE ON debt_transactions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'debt transactions cannot be deleted';
  END IF;
END;
-- @@
DROP TRIGGER depreciation_lines_guard_delete;
-- @@
CREATE TRIGGER depreciation_lines_guard_delete BEFORE DELETE ON depreciation_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM depreciation_runs WHERE id = OLD.run_id) IN ('POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'depreciation lines are immutable';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER documents_guard_delete;
-- @@
CREATE TRIGGER documents_guard_delete BEFORE DELETE ON documents FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status IN ('SUBMITTED','POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted documents cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER document_lines_guard_delete;
-- @@
CREATE TRIGGER document_lines_guard_delete BEFORE DELETE ON document_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM documents WHERE id = OLD.document_id) IN ('SUBMITTED','POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'document lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER expense_claims_guard_delete;
-- @@
CREATE TRIGGER expense_claims_guard_delete BEFORE DELETE ON expense_claims FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status NOT IN ('DRAFT','REJECTED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted claims cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER expense_lines_guard_delete;
-- @@
CREATE TRIGGER expense_lines_guard_delete BEFORE DELETE ON expense_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM expense_claims WHERE id = OLD.claim_id) NOT IN ('DRAFT','REJECTED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'claim lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER finance_model_versions_guard_delete;
-- @@
CREATE TRIGGER finance_model_versions_guard_delete BEFORE DELETE ON finance_model_versions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A saved model version cannot be deleted.';
  END IF;
END;
-- @@
DROP TRIGGER fx_revaluation_lines_guard_delete;
-- @@
CREATE TRIGGER fx_revaluation_lines_guard_delete BEFORE DELETE ON fx_revaluation_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM fx_revaluation_runs WHERE id = OLD.run_id) IN ('POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'revaluation lines of a posted run cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER intercompany_guard_delete;
-- @@
CREATE TRIGGER intercompany_guard_delete BEFORE DELETE ON intercompany_transactions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intercompany transactions cannot be deleted';
  END IF;
END;
-- @@
DROP TRIGGER journals_guard_delete;
-- @@
CREATE TRIGGER journals_guard_delete BEFORE DELETE ON journals FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status IN ('POSTED','REVERSED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted journals cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER journal_lines_guard_delete;
-- @@
CREATE TRIGGER journal_lines_guard_delete BEFORE DELETE ON journal_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM journals WHERE id = OLD.journal_id) IN ('PENDING_APPROVAL','APPROVED','POSTED','REVERSED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER journal_line_dimensions_guard_delete;
-- @@
CREATE TRIGGER journal_line_dimensions_guard_delete BEFORE DELETE ON journal_line_dimensions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT j.status FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE l.id = OLD.line_id)
         IN ('PENDING_APPROVAL','APPROVED','POSTED','REVERSED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER loan_schedule_lines_guard_delete;
-- @@
CREATE TRIGGER loan_schedule_lines_guard_delete BEFORE DELETE ON loan_schedule_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a loan schedule cannot change once generated';
  END IF;
END;
-- @@
DROP TRIGGER payments_guard_delete;
-- @@
CREATE TRIGGER payments_guard_delete BEFORE DELETE ON payments FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status IN ('SUBMITTED','POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted payments cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER payment_allocations_guard_delete;
-- @@
CREATE TRIGGER payment_allocations_guard_delete BEFORE DELETE ON payment_allocations FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM payments WHERE id = OLD.payment_id) IN ('SUBMITTED','POSTED','VOID') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocations are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER payroll_runs_guard_delete;
-- @@
CREATE TRIGGER payroll_runs_guard_delete BEFORE DELETE ON payroll_runs FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status NOT IN ('DRAFT','REJECTED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted payroll runs cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER payroll_run_lines_guard_delete;
-- @@
CREATE TRIGGER payroll_run_lines_guard_delete BEFORE DELETE ON payroll_run_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM payroll_runs WHERE id = OLD.run_id) NOT IN ('DRAFT','REJECTED') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payroll lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER plan_assumptions_guard_delete;
-- @@
CREATE TRIGGER plan_assumptions_guard_delete BEFORE DELETE ON plan_assumptions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER plan_drivers_guard_delete;
-- @@
CREATE TRIGGER plan_drivers_guard_delete BEFORE DELETE ON plan_drivers FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'drivers are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER plan_lines_guard_delete;
-- @@
CREATE TRIGGER plan_lines_guard_delete BEFORE DELETE ON plan_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT s.is_editable FROM plan_versions v JOIN plan_version_statuses s ON s.code = v.status WHERE v.id = OLD.version_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'plan lines are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER plan_values_guard_delete;
-- @@
CREATE TRIGGER plan_values_guard_delete BEFORE DELETE ON plan_assumption_values FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT s.is_editable FROM plan_assumptions a JOIN plan_versions v ON v.id = a.version_id JOIN plan_version_statuses s ON s.code = v.status WHERE a.id = OLD.assumption_id) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'assumptions are locked once submitted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER plan_versions_guard_delete;
-- @@
CREATE TRIGGER plan_versions_guard_delete BEFORE DELETE ON plan_versions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT is_editable FROM plan_version_statuses WHERE code = OLD.status) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only draft plan versions can be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER project_allocations_guard_delete;
-- @@
CREATE TRIGGER project_allocations_guard_delete BEFORE DELETE ON project_allocations FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocations cannot be deleted';
    END;
  END IF;
END;
-- @@
DROP TRIGGER project_allocation_lines_guard_delete;
-- @@
CREATE TRIGGER project_allocation_lines_guard_delete BEFORE DELETE ON project_allocation_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocation lines are immutable';
    END;
  END IF;
END;
-- @@
DROP TRIGGER revenue_recognitions_guard_delete;
-- @@
CREATE TRIGGER revenue_recognitions_guard_delete BEFORE DELETE ON revenue_recognitions FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'revenue recognitions cannot be deleted';
    END;
  END IF;
END;
-- @@
DROP TRIGGER stock_documents_guard_delete;
-- @@
CREATE TRIGGER stock_documents_guard_delete BEFORE DELETE ON stock_documents FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status = 'POSTED' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER stock_lines_guard_delete;
-- @@
CREATE TRIGGER stock_lines_guard_delete BEFORE DELETE ON stock_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM stock_documents WHERE id = OLD.stock_document_id) = 'POSTED' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER tax_returns_guard_delete;
-- @@
CREATE TRIGGER tax_returns_guard_delete BEFORE DELETE ON tax_returns FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF OLD.status = 'FILED' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'filed tax returns cannot be deleted';
      END IF;
    END;
  END IF;
END;
-- @@
DROP TRIGGER tax_return_lines_guard_delete;
-- @@
CREATE TRIGGER tax_return_lines_guard_delete BEFORE DELETE ON tax_return_lines FOR EACH ROW
BEGIN
  IF @finai_company_purge IS NULL THEN
    BEGIN
      IF (SELECT status FROM tax_returns WHERE id = OLD.return_id) = 'FILED' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'filed tax returns are immutable';
      END IF;
    END;
  END IF;
END;
