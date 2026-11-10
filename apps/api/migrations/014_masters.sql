-- Super Admin masters and the links between the operator console and the organisation workspace.
-- Fields of a master are read from the live schema, so a master is one row here and no code.

CREATE TABLE master_groups (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO master_groups (code, label, sort_order) VALUES
  ('GEOGRAPHY','Geography & currency',1),('ACCOUNTING','Accounting',2),('TAX','Tax',3),('OPERATIONS','Inventory, assets & expenses',4),
  ('PEOPLE','Projects & payroll',5),('GROUP','Group reporting',6),('PLANNING','Planning',7),('TREASURY','Treasury',8),
  ('FORMULA','Formula governance',9),('ACCESS','Access & navigation',10),('PLATFORM','Platform',11);
-- @@
-- FULL allows add, edit and delete. EDIT is for rows the code depends on by value: their wording and order change, the rows do not.
-- locked_columns stay read-only because behaviour depends on them. Tables holding tenant data are refused by the service.
CREATE TABLE master_definitions (
  table_name VARCHAR(64) PRIMARY KEY,
  group_code VARCHAR(32) NOT NULL,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'FULL',
  locked_columns VARCHAR(512) NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 100,
  CONSTRAINT chk_master_mode CHECK (mode IN ('FULL','EDIT','READ')),
  CONSTRAINT fk_master_group FOREIGN KEY (group_code) REFERENCES master_groups(code)
) ENGINE=InnoDB;
-- @@
ALTER TABLE currencies ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
-- @@
ALTER TABLE jurisdictions ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
-- @@
ALTER TABLE accounting_standards ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
-- @@
ALTER TABLE modules ADD COLUMN always_included BOOLEAN NOT NULL DEFAULT FALSE;
-- @@
UPDATE modules SET always_included = 1 WHERE code IN ('workspace','admin');
-- @@
CREATE TABLE module_api_prefixes (
  path_prefix VARCHAR(64) PRIMARY KEY,
  module_code VARCHAR(48) NOT NULL,
  CONSTRAINT fk_prefix_module FOREIGN KEY (module_code) REFERENCES modules(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES
  ('/api/subledger','accounts'),('/api/bank-accounts','accounts'),('/api/bank-lines','accounts'),('/api/assets','accounts'),('/api/inventory','accounts'),
  ('/api/expenses','accounts'),('/api/tax','accounts'),('/api/consolidation','accounts'),('/api/projects','accounts'),('/api/payroll','accounts'),
  ('/api/analysis','finance'),('/api/planning','finance'),('/api/treasury','finance'),('/api/report-builder','analytics');
-- @@
-- A trial evaluates the product, so it includes every group. Plans carrying fewer groups are the operator's choice.
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT 'TRIAL', code FROM modules WHERE parent_code IS NULL;
-- @@
CREATE TABLE tenant_module_overrides (
  tenant_id CHAR(36) NOT NULL,
  module_code VARCHAR(48) NOT NULL,
  is_enabled BOOLEAN NOT NULL,
  reason VARCHAR(255) NOT NULL,
  changed_by CHAR(36) NOT NULL,
  changed_at DATETIME(3) NOT NULL,
  PRIMARY KEY (tenant_id, module_code),
  CONSTRAINT fk_override_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_override_module FOREIGN KEY (module_code) REFERENCES modules(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE announcement_severities (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  tone VARCHAR(16) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_announcement_tone CHECK (tone IN ('info','warning','negative'))
) ENGINE=InnoDB;
-- @@
INSERT INTO announcement_severities (code, label, tone, sort_order) VALUES
  ('INFO','Information','info',1),('MAINTENANCE','Planned maintenance','warning',2),('INCIDENT','Service incident','negative',3);
-- @@
CREATE TABLE platform_announcements (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  severity_code VARCHAR(16) NOT NULL,
  plan_code VARCHAR(32) NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_announcement_severity FOREIGN KEY (severity_code) REFERENCES announcement_severities(code),
  CONSTRAINT fk_announcement_plan FOREIGN KEY (plan_code) REFERENCES plans(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_announcement_dismissals (
  user_id CHAR(36) NOT NULL,
  announcement_id CHAR(36) NOT NULL,
  dismissed_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, announcement_id),
  CONSTRAINT fk_dismissal_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_dismissal_announcement FOREIGN KEY (announcement_id) REFERENCES platform_announcements(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE support_categories (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO support_categories (code, label, sort_order) VALUES
  ('BILLING','Subscription and billing',1),('ACCESS','Sign-in and access',2),('PRODUCT','Using the product',3),('OTHER','Something else',4);
-- @@
CREATE TABLE support_tickets (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  subject VARCHAR(160) NOT NULL,
  category_code VARCHAR(24) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  opened_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_support_tenant (tenant_id, updated_at),
  CONSTRAINT chk_support_status CHECK (status IN ('OPEN','ANSWERED','CLOSED')),
  CONSTRAINT fk_support_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_support_category FOREIGN KEY (category_code) REFERENCES support_categories(code),
  CONSTRAINT fk_support_user FOREIGN KEY (opened_by) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE support_messages (
  id CHAR(36) PRIMARY KEY,
  ticket_id CHAR(36) NOT NULL,
  author_kind VARCHAR(8) NOT NULL,
  author_name VARCHAR(160) NOT NULL,
  body VARCHAR(4000) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_support_message (ticket_id, created_at),
  CONSTRAINT chk_support_author CHECK (author_kind IN ('USER','OPERATOR')),
  CONSTRAINT fk_support_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO status_labels (domain, code, label, description) VALUES
  ('SUPPORT','OPEN','Waiting for support','The platform team has not replied yet.'),
  ('SUPPORT','ANSWERED','Answered','The platform team has replied.'),
  ('SUPPORT','CLOSED','Closed','The request is finished.');
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('trial_warning_days','7','Days before a trial ends that the workspace starts warning');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('currencies','GEOGRAPHY','Currencies','ISO currencies, loaded from the runtime. Switching one off hides it from new choices.','EDIT','',1),
  ('jurisdictions','GEOGRAPHY','Jurisdictions','Countries and territories offered to organisations.','EDIT','',2),
  ('payment_frequencies','GEOGRAPHY','Payment frequencies','Repeat intervals for scheduled items and facilities.','FULL','',3),

  ('accounting_standards','ACCOUNTING','Accounting standards','Standards an entity can report under.','FULL','',1),
  ('account_subtypes','ACCOUNTING','Account classifications','Statement placement of each account type.','EDIT','account_type,statement,section,normal_side',2),
  ('cash_flow_tags','ACCOUNTING','Cash flow treatments','Cash flow statement treatment of an account.','EDIT','',3),
  ('account_templates','ACCOUNTING','Chart of accounts templates','Accounts given to a new organisation.','FULL','',4),
  ('statement_lines','ACCOUNTING','Statement layouts','Order, wording and emphasis of each financial statement.','EDIT','',5),
  ('control_account_roles','ACCOUNTING','Control accounts','Default accounts behind each subledger control.','EDIT','subledger_only',6),
  ('dimension_types','ACCOUNTING','Dimension types','Kinds of analysis tag on journal lines.','FULL','',7),
  ('aging_buckets','ACCOUNTING','Aging buckets','Columns of receivable and payable aging.','FULL','',8),
  ('subledgers','ACCOUNTING','Subledgers','Wording and numbering of receivables and payables.','EDIT','control_role,control_side,on_account_type,tax_role',9),
  ('document_types','ACCOUNTING','Document types','Wording and numbering of invoices, bills and notes.','EDIT','ledger_code,direction,is_system',10),

  ('tax_types','TAX','Tax types','Kinds of indirect tax.','FULL','',1),
  ('tax_filing_frequencies','TAX','Filing frequencies','How often a return is filed.','FULL','',2),
  ('tax_packs','TAX','Country tax packs','Templates organisations can install. Rates need a qualified review.','FULL','',3),
  ('tax_pack_rates','TAX','Tax pack rates','Rates each pack installs as drafts.','FULL','',4),

  ('item_types','OPERATIONS','Item types','Kinds of stock item.','FULL','',1),
  ('costing_methods','OPERATIONS','Costing methods','Inventory costing methods.','EDIT','',2),
  ('costing_method_standards','OPERATIONS','Costing methods by standard','Which standards permit each costing method.','FULL','',3),
  ('stock_document_types','OPERATIONS','Stock movements','Wording and numbering of stock documents.','EDIT','flow,needs_offset,is_system',4),
  ('depreciation_methods','OPERATIONS','Depreciation methods','Methods offered on asset classes.','EDIT','needs_rate,needs_units',5),
  ('asset_class_templates','OPERATIONS','Asset class templates','Default classes for a new organisation.','FULL','',6),
  ('expense_category_templates','OPERATIONS','Expense category templates','Default categories for a new organisation.','FULL','',7),

  ('project_statuses','PEOPLE','Project statuses','Stages a project moves through.','EDIT','accepts_postings',1),
  ('project_cost_classes','PEOPLE','Project cost classes','Cost groupings on projects.','FULL','',2),
  ('project_account_class_templates','PEOPLE','Project account mapping','Default mapping of accounts to cost classes.','FULL','',3),
  ('project_allocation_types','PEOPLE','Project allocation types','Labour and indirect allocation behaviour.','EDIT','basis,debit_role,credit_role',4),
  ('completion_methods','PEOPLE','Revenue completion methods','Over-time recognition methods.','EDIT','needs_estimate,needs_percent',5),
  ('employee_statuses','PEOPLE','Employee statuses','Employment states and whether they enter regular runs.','FULL','',6),
  ('payroll_component_types','PEOPLE','Payroll component types','Earnings, deductions and employer costs.','EDIT','needs_expense_account,needs_liability_account,prefilled_from_employee',7),
  ('payroll_run_types','PEOPLE','Payroll run types','Kinds of payroll run.','EDIT','',8),

  ('intercompany_types','GROUP','Intercompany types','Group transaction types and their account roles.','EDIT','balance_kind,from_debit_role,from_credit_role,to_debit_role,to_credit_role',1),
  ('fx_monetary_classes','GROUP','Foreign currency classes','Which account classes are monetary for translation.','EDIT','',2),

  ('plan_views','PLANNING','Planning views','Workspaces offered in budgeting.','FULL','',1),
  ('plan_view_rules','PLANNING','Planning view rules','Which accounts each view shows.','FULL','',2),
  ('plan_account_tag_templates','PLANNING','Planning account tags','Default tagging of accounts into views.','FULL','',3),
  ('plan_scenario_types','PLANNING','Scenario types','Kinds of planning scenario.','FULL','',4),
  ('plan_version_kinds','PLANNING','Version kinds','Budget and forecast wording.','EDIT','',5),
  ('plan_version_statuses','PLANNING','Version statuses','Plan approval stages.','EDIT','is_editable,is_final',6),
  ('plan_forecast_methods','PLANNING','Forecast methods','Statistical methods and their defaults.','EDIT','supports_interval,uses_window',7),
  ('plan_confidence_levels','PLANNING','Forecast confidence levels','Confidence offered on forecast intervals.','FULL','',8),
  ('plan_line_sources','PLANNING','Plan line sources','How a plan figure was produced.','EDIT','is_assumption',9),
  ('plan_variance_directions','PLANNING','Variance directions','Whether a higher figure is favourable.','EDIT','',10),

  ('facility_types','TREASURY','Facility types','Kinds of debt facility.','FULL','',1),
  ('repayment_methods','TREASURY','Repayment methods','How a facility repays.','EDIT','has_schedule',2),
  ('rate_bases','TREASURY','Rate bases','Fixed and floating labels.','EDIT','',3),
  ('day_count_conventions','TREASURY','Day count conventions','Interest day count wording.','EDIT','',4),
  ('debt_transaction_kinds','TREASURY','Debt transactions','Wording of facility movements.','EDIT','',5),
  ('investment_types','TREASURY','Investment types','Kinds of treasury holding.','FULL','',6),
  ('covenant_operators','TREASURY','Covenant operators','Comparison wording on covenants.','EDIT','symbol',7),
  ('covenant_statuses','TREASURY','Covenant statuses','Wording and severity of test results.','EDIT','',8),
  ('maturity_buckets','TREASURY','Maturity buckets','Columns of the debt maturity ladder.','FULL','',9),
  ('rate_shocks','TREASURY','Rate shocks','Interest shocks in rate sensitivity.','FULL','',10),
  ('liquidity_scenario_templates','TREASURY','Liquidity scenarios','Default stress scenarios. Illustrative assumptions.','FULL','',11),
  ('forecast_sources','TREASURY','Cash forecast sources','Lines of the cash forecast.','EDIT','flow,basis_code',12),

  ('kpi_definitions','FORMULA','KPI definitions','KPI wording and direction. Formulas are recorded in the version history.','EDIT','kind',1),
  ('ratio_definitions','FORMULA','Ratio definitions','Financial ratios, numerators and review thresholds.','FULL','',2),
  ('ratio_categories','FORMULA','Ratio categories','Groups of ratios.','FULL','',3),
  ('ratio_units','FORMULA','Ratio units','How a ratio is displayed.','FULL','',4),
  ('ratio_compositions','FORMULA','Ratio measures','Components summed into a measure.','FULL','',5),
  ('dupont_models','FORMULA','DuPont models','Return decompositions.','EDIT','',6),
  ('dupont_steps','FORMULA','DuPont steps','Steps of each decomposition.','EDIT','numerator_key,denominator_key',7),
  ('analysis_measures','FORMULA','Analysis measures','Measures available to ratios and trends.','EDIT','',8),
  ('observation_rules','FORMULA','Observation rules','Which movements the overview flags, and at what threshold.','FULL','',9),
  ('figure_bases','FORMULA','Figure bases','Measured, modelled and manual labels.','EDIT','',10),
  ('formula_versions','FORMULA','Formula version history','Every formula version in force. Read-only.','READ','',11),

  ('roles','ACCESS','Roles','Roles organisations can assign. Grant permissions under Roles & permissions.','FULL','',1),
  ('permissions','ACCESS','Permissions','Permissions the application checks. The code defines these; wording can change.','EDIT','',2),
  ('role_kpis','ACCESS','KPIs by role','Which KPIs each role sees first.','FULL','',3),
  ('modules','ACCESS','Navigation','Sidebar wording and order, and which groups every plan includes.','EDIT','parent_code,route,permission_code,icon',4),
  ('module_api_prefixes','ACCESS','Plan enforcement routes','Which API paths belong to which plan module.','FULL','',5),
  ('dashboard_charts','ACCESS','Dashboard charts','Charts on the executive overview.','EDIT','series',6),

  ('import_kinds','PLATFORM','Import types','CSV import wording. Columns are read by the importer.','EDIT','columns_spec,needs_entity,posts_journal',1),
  ('integration_catalog','PLATFORM','Integration catalogue','What the Integrations page lists.','EDIT','detector',2),
  ('report_sources','PLATFORM','Report sources','Data sources for the report builder.','EDIT','columns_spec',3),
  ('report_schedule_frequencies','PLATFORM','Report schedules','Frequencies offered on scheduled reports.','EDIT','',4),
  ('announcement_severities','PLATFORM','Announcement severities','Wording and tone of workspace announcements.','FULL','',5),
  ('support_categories','PLATFORM','Support categories','Topics offered when raising a support request.','FULL','',6);
-- @@
INSERT INTO modules (code, parent_code, label, icon, route, permission_code, sort_order) VALUES
  ('support','workspace','Support',NULL,'/support',NULL,91);
-- @@
UPDATE modules SET route = '/treasury/position' WHERE code = 'treasury';
