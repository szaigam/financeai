-- Corporate finance, valuation, equity analysis and the deal workspace. Models are labelled assumptions and never reach the ledger.
-- A model type is a row: its form comes from fields_json and its arithmetic from engine_code, so adding a type needs no new screen.

CREATE TABLE model_kinds (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  engine_code VARCHAR(32) NOT NULL,
  is_valuation BOOLEAN NOT NULL DEFAULT FALSE,
  fields_json TEXT NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_model_kind_fields CHECK (JSON_VALID(fields_json))
) ENGINE=InnoDB;
-- @@
INSERT INTO model_kinds (code, label, description, engine_code, is_valuation, fields_json, sort_order) VALUES
('capital-budget','Capital budgeting','NPV, IRR, XIRR, MIRR, payback, ROI, ROIC and EVA for a project.','CAPITAL_BUDGET',0,'[
 {"key":"cash_flows","label":"Cash flows, starting with the outlay","type":"series","hint":"One per line or comma separated, such as -1000, 400, 500"},
 {"key":"discount_rate","label":"Discount rate %","type":"percent"},
 {"key":"finance_rate","label":"Finance rate % for MIRR","type":"percent","optional":true},
 {"key":"reinvest_rate","label":"Reinvestment rate % for MIRR","type":"percent","optional":true},
 {"key":"dates","label":"Dates for XIRR","type":"text","optional":true,"hint":"One for each cash flow, such as 2026-01-31"},
 {"key":"nopat","label":"Net operating profit after tax","type":"amount","optional":true},
 {"key":"invested_capital","label":"Invested capital","type":"amount","optional":true},
 {"key":"wacc","label":"WACC % for EVA","type":"percent","optional":true}]',1),
('wacc','WACC and CAPM','Cost of equity by CAPM and the weighted cost of capital.','WACC',0,'[
 {"key":"risk_free_rate","label":"Risk-free rate %","type":"percent"},{"key":"beta","label":"Equity beta","type":"number"},
 {"key":"equity_risk_premium","label":"Equity risk premium %","type":"percent"},{"key":"pre_tax_cost_of_debt","label":"Pre-tax cost of debt %","type":"percent"},
 {"key":"tax_rate","label":"Tax rate %","type":"percent"},{"key":"equity_value","label":"Market value of equity","type":"amount"},{"key":"debt_value","label":"Market value of debt","type":"amount"}]',2),
('projection','Three-statement model','An integrated income statement, balance sheet and cash flow projection, with a balance check.','PROJECTION',0,'[
 {"key":"years","label":"Years","type":"number"},{"key":"base_revenue","label":"Base revenue","type":"amount"},{"key":"revenue_growth","label":"Revenue growth %","type":"percent"},
 {"key":"cost_of_sales_rate","label":"Cost of sales % of revenue","type":"percent"},{"key":"operating_cost_rate","label":"Operating costs % of revenue","type":"percent"},
 {"key":"tax_rate","label":"Tax rate %","type":"percent"},{"key":"capex_rate","label":"Capital spending % of revenue","type":"percent"},
 {"key":"depreciation_rate","label":"Depreciation % of opening fixed assets","type":"percent"},{"key":"interest_rate","label":"Interest rate %","type":"percent"},
 {"key":"dividend_payout","label":"Dividend payout %","type":"percent","optional":true},{"key":"receivable_days","label":"Receivable days","type":"number"},
 {"key":"inventory_days","label":"Inventory days","type":"number"},{"key":"payable_days","label":"Payable days","type":"number"},
 {"key":"opening_cash","label":"Opening cash","type":"amount"},{"key":"opening_receivables","label":"Opening receivables","type":"amount"},
 {"key":"opening_inventory","label":"Opening inventory","type":"amount"},{"key":"opening_fixed_assets","label":"Opening fixed assets","type":"amount"},
 {"key":"opening_payables","label":"Opening payables","type":"amount"},{"key":"opening_debt","label":"Opening debt","type":"amount"},
 {"key":"annual_debt_repayment","label":"Annual debt repayment","type":"amount","optional":true}]',3),
('dcf','Discounted cash flow','Enterprise and equity value with a sensitivity matrix.','DCF',1,'[
 {"key":"free_cash_flows","label":"Forecast free cash flows","type":"series"},{"key":"wacc","label":"WACC %","type":"percent"},
 {"key":"terminal_method","label":"Terminal value method","type":"choice","options":[{"value":"PERPETUITY","label":"Perpetuity growth"},{"value":"EXIT_MULTIPLE","label":"Exit multiple"}]},
 {"key":"terminal_growth","label":"Terminal growth %","type":"percent","optional":true},{"key":"terminal_metric","label":"Final-year EBITDA for exit multiple","type":"amount","optional":true},
 {"key":"exit_multiple","label":"Exit multiple","type":"number","optional":true},{"key":"net_debt","label":"Net debt","type":"amount","optional":true},
 {"key":"minorities_and_preferred","label":"Minorities and preferred","type":"amount","optional":true},{"key":"shares_outstanding","label":"Shares outstanding","type":"number","optional":true},
 {"key":"sensitivity_wacc_step","label":"Sensitivity step for WACC %","type":"percent","optional":true},{"key":"sensitivity_growth_step","label":"Sensitivity step for growth %","type":"percent","optional":true}]',4),
('comps','Comparable companies','Multiples from peers you enter. No market data feed is connected.','MULTIPLES',1,'[
 {"key":"target_metric","label":"Target metric, such as EBITDA","type":"amount"},{"key":"net_debt","label":"Target net debt","type":"amount","optional":true},
 {"key":"peers","label":"Peers","type":"rows","columns":[{"key":"name","label":"Company"},{"key":"enterprise_value","label":"Enterprise value"},{"key":"metric","label":"Metric"}]}]',5),
('precedents','Precedent transactions','Multiples from past deals you enter. No market data feed is connected.','MULTIPLES',1,'[
 {"key":"target_metric","label":"Target metric, such as EBITDA","type":"amount"},{"key":"net_debt","label":"Target net debt","type":"amount","optional":true},
 {"key":"peers","label":"Transactions","type":"rows","columns":[{"key":"name","label":"Transaction"},{"key":"enterprise_value","label":"Deal value"},{"key":"metric","label":"Metric"}]}]',6),
('lbo','Leveraged buyout','Sources and uses, debt schedule, sponsor IRR and money multiple.','LBO',0,'[
 {"key":"entry_ebitda","label":"Entry EBITDA","type":"amount"},{"key":"entry_multiple","label":"Entry multiple","type":"number"},{"key":"debt_multiple","label":"Debt as a multiple of EBITDA","type":"number"},
 {"key":"fees_rate","label":"Fees % of price","type":"percent","optional":true},{"key":"ebitda_growth","label":"EBITDA growth %","type":"percent"},{"key":"cash_conversion","label":"Cash conversion % of EBITDA","type":"percent"},
 {"key":"interest_rate","label":"Interest rate %","type":"percent"},{"key":"cash_sweep","label":"Cash sweep %","type":"percent","optional":true},{"key":"exit_multiple","label":"Exit multiple","type":"number"},{"key":"holding_years","label":"Holding period, years","type":"number"}]',7),
('merger','Merger model','Accretion and dilution, financing and synergies.','MERGER',0,'[
 {"key":"acquirer_net_income","label":"Acquirer net income","type":"amount"},{"key":"acquirer_shares","label":"Acquirer shares","type":"number"},{"key":"acquirer_share_price","label":"Acquirer share price","type":"amount"},
 {"key":"target_net_income","label":"Target net income","type":"amount"},{"key":"offer_value","label":"Offer value","type":"amount"},{"key":"stock_share","label":"Paid in stock %","type":"percent"},
 {"key":"cost_of_debt","label":"Cost of new debt %","type":"percent"},{"key":"tax_rate","label":"Tax rate %","type":"percent"},{"key":"pre_tax_synergies","label":"Pre-tax synergies","type":"amount","optional":true}]',8),
('sotp','Sum of the parts','Values each segment on its own multiple.','SOTP',1,'[
 {"key":"net_debt","label":"Net debt","type":"amount","optional":true},{"key":"shares_outstanding","label":"Shares outstanding","type":"number","optional":true},
 {"key":"segments","label":"Segments","type":"rows","columns":[{"key":"name","label":"Segment"},{"key":"metric","label":"Metric"},{"key":"multiple","label":"Multiple"}]}]',9),
('equity','Equity valuation','Dividend discount and earnings multiple values per share.','EQUITY',1,'[
 {"key":"next_dividend","label":"Next dividend per share","type":"amount"},{"key":"dividend_growth","label":"Dividend growth %","type":"percent"},{"key":"cost_of_equity","label":"Cost of equity %","type":"percent"},
 {"key":"earnings_per_share","label":"Earnings per share","type":"amount","optional":true},{"key":"target_pe","label":"Target price-to-earnings multiple","type":"number","optional":true}]',10),
('portfolio','Portfolio analysis','Beta, alpha, Sharpe, Sortino and Treynor from return series you enter.','PORTFOLIO',0,'[
 {"key":"portfolio_returns","label":"Portfolio returns %","type":"series"},{"key":"benchmark_returns","label":"Benchmark returns %","type":"series"},{"key":"risk_free_return","label":"Risk-free return % per period","type":"amount","optional":true},
 {"key":"holdings","label":"Holdings for allocation","type":"rows","optional":true,"columns":[{"key":"name","label":"Holding"},{"key":"value","label":"Value"}]}]',11),
('earnout','Earnout','Payouts against a threshold, with a cap and present value.','EARNOUT',0,'[
 {"key":"forecast_metric","label":"Forecast metric by year","type":"series"},{"key":"threshold","label":"Threshold","type":"amount"},{"key":"payout_rate","label":"Payout % above threshold","type":"amount"},
 {"key":"cap","label":"Cap","type":"amount","optional":true},{"key":"discount_rate","label":"Discount rate %","type":"percent"}]',12),
('purchase-price','Purchase price allocation','Allocates consideration to assets and goodwill.','PPA',0,'[
 {"key":"consideration","label":"Consideration","type":"amount"},{"key":"liabilities_assumed","label":"Liabilities assumed","type":"amount","optional":true},
 {"key":"assets","label":"Identifiable assets","type":"rows","columns":[{"key":"name","label":"Asset"},{"key":"fair_value","label":"Fair value"}]}]',13);
-- @@
CREATE TABLE finance_models (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  kind_code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_model_entity (entity_id, kind_code),
  CONSTRAINT uq_model_name UNIQUE (entity_id, kind_code, name),
  CONSTRAINT fk_model_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_model_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_model_kind FOREIGN KEY (kind_code) REFERENCES model_kinds(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE finance_model_versions (
  model_id CHAR(36) NOT NULL,
  version_no INT NOT NULL,
  assumptions LONGTEXT NOT NULL,
  result LONGTEXT NOT NULL,
  note VARCHAR(255) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (model_id, version_no),
  CONSTRAINT fk_model_version FOREIGN KEY (model_id) REFERENCES finance_models(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER finance_model_versions_guard_update BEFORE UPDATE ON finance_model_versions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A saved model version cannot change.';
-- @@
CREATE TRIGGER finance_model_versions_guard_delete BEFORE DELETE ON finance_model_versions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A saved model version cannot be deleted.';
-- @@
CREATE TABLE deal_types (code VARCHAR(24) PRIMARY KEY, label VARCHAR(64) NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO deal_types (code, label, sort_order) VALUES ('ACQUISITION','Acquisition',1),('DISPOSAL','Disposal',2),('MERGER','Merger',3),('FUNDRAISING','Capital raising',4),('JOINT_VENTURE','Joint venture',5);
-- @@
CREATE TABLE deal_stages (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  needs_approval BOOLEAN NOT NULL DEFAULT FALSE,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO deal_stages (code, label, needs_approval, is_closed, sort_order) VALUES
  ('ORIGINATION','Origination',0,0,1),('SCREENING','Screening',0,0,2),('DILIGENCE','Due diligence',1,0,3),('NEGOTIATION','Negotiation',0,0,4),
  ('SIGNED','Signed',1,0,5),('CLOSED','Completed',1,1,6),('ABANDONED','Abandoned',0,1,7);
-- @@
CREATE TABLE deal_task_areas (code VARCHAR(24) PRIMARY KEY, label VARCHAR(64) NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO deal_task_areas (code, label, sort_order) VALUES ('FINANCIAL','Financial',1),('TAX','Tax',2),('LEGAL','Legal',3),('COMMERCIAL','Commercial',4),('OPERATIONS','Operations',5),('PEOPLE','People',6);
-- @@
CREATE TABLE deals (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  stage_code VARCHAR(24) NOT NULL,
  counterparty VARCHAR(160) NOT NULL,
  counterparty_profile VARCHAR(1000) NULL,
  indicative_value DECIMAL(19,4) NULL,
  currency CHAR(3) NOT NULL,
  target_close_on DATE NULL,
  owner_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_deal_entity (entity_id, stage_code),
  CONSTRAINT uq_deal_code UNIQUE (entity_id, code),
  CONSTRAINT fk_deal_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_deal_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_deal_type FOREIGN KEY (type_code) REFERENCES deal_types(code),
  CONSTRAINT fk_deal_stage FOREIGN KEY (stage_code) REFERENCES deal_stages(code),
  CONSTRAINT fk_deal_owner FOREIGN KEY (owner_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE deal_tasks (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  area_code VARCHAR(24) NOT NULL,
  title VARCHAR(255) NOT NULL,
  owner_name VARCHAR(160) NULL,
  due_on DATE NULL,
  evidence_reference VARCHAR(255) NULL,
  is_done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_deal_task (deal_id),
  CONSTRAINT fk_task_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_task_area FOREIGN KEY (area_code) REFERENCES deal_task_areas(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE deal_stage_requests (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  from_stage VARCHAR(24) NOT NULL,
  to_stage VARCHAR(24) NOT NULL,
  note VARCHAR(255) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING',
  requested_by CHAR(36) NOT NULL,
  requested_at DATETIME(3) NOT NULL,
  decided_by CHAR(36) NULL,
  decided_at DATETIME(3) NULL,
  decision_note VARCHAR(255) NULL,
  CONSTRAINT chk_deal_request_status CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  CONSTRAINT chk_deal_request_checker CHECK (decided_by IS NULL OR decided_by <> requested_by),
  CONSTRAINT fk_request_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_request_stage FOREIGN KEY (to_stage) REFERENCES deal_stages(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO permissions (code, description) VALUES
  ('corporate.read','See financial models and valuation'),('corporate.edit','Build and version financial models'),
  ('deals.read','See the deal pipeline'),('deals.manage','Run deals and diligence'),('deals.approve','Approve a deal moving to a controlled stage');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','corporate.read'),('ADMIN','deals.read'),('ADMIN','deals.approve'),
  ('CFO','corporate.read'),('CFO','corporate.edit'),('CFO','deals.read'),('CFO','deals.manage'),('CFO','deals.approve'),
  ('CONTROLLER','corporate.read'),('CONTROLLER','corporate.edit'),('CONTROLLER','deals.read'),('CONTROLLER','deals.manage'),
  ('ACCOUNTANT','corporate.read'),('AUDITOR','corporate.read'),('AUDITOR','deals.read');
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/corporate','corporate'),('/api/deals','banking');
-- @@
UPDATE modules SET route = '/corporate', permission_code = 'corporate.read' WHERE code = 'corporate-overview';
-- @@
UPDATE modules SET route = '/corporate/capital-structure', permission_code = 'corporate.read' WHERE code = 'capital-structure';
-- @@
UPDATE modules SET route = '/corporate/capital-budget', permission_code = 'corporate.read' WHERE code = 'capital-budgeting';
-- @@
UPDATE modules SET route = '/treasury/facilities', permission_code = 'reports.read' WHERE code = 'debt-financing';
-- @@
UPDATE modules SET route = '/corporate/portfolio', permission_code = 'corporate.read' WHERE code = 'investment-analysis';
-- @@
UPDATE modules SET route = '/analysis/overview', permission_code = 'reports.read' WHERE code = 'business-performance';
-- @@
UPDATE modules SET route = '/corporate/projection', permission_code = 'corporate.read' WHERE code = 'modelling';
-- @@
UPDATE modules SET route = '/deals', permission_code = 'deals.read' WHERE code = 'deals';
-- @@
UPDATE modules SET route = '/deals?view=mna', permission_code = 'deals.read' WHERE code = 'mna';
-- @@
UPDATE modules SET route = '/deals?view=diligence', permission_code = 'deals.read' WHERE code = 'due-diligence';
-- @@
UPDATE modules SET route = '/deals?view=closed', permission_code = 'deals.read' WHERE code = 'transactions';
-- @@
UPDATE modules SET route = '/corporate/football-field', permission_code = 'corporate.read' WHERE code = 'valuation';
-- @@
UPDATE modules SET route = '/corporate/dcf', permission_code = 'corporate.read' WHERE code = 'dcf';
-- @@
UPDATE modules SET route = '/corporate/comps', permission_code = 'corporate.read' WHERE code = 'comps';
-- @@
UPDATE modules SET route = '/corporate/precedents', permission_code = 'corporate.read' WHERE code = 'precedents';
-- @@
UPDATE modules SET route = '/corporate/lbo', permission_code = 'corporate.read' WHERE code = 'lbo';
-- @@
UPDATE modules SET route = '/corporate/merger', permission_code = 'corporate.read' WHERE code = 'merger';
-- @@
INSERT INTO master_groups (code, label, sort_order) VALUES ('CORPORATE','Corporate finance & deals',8);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('model_kinds','CORPORATE','Model types','Financial model types, their wording and their input forms.','EDIT','engine_code,is_valuation',1),
  ('deal_types','CORPORATE','Deal types','Kinds of transaction.','FULL','',2),
  ('deal_stages','CORPORATE','Deal stages','The pipeline, and which stages need a second approval.','FULL','',3),
  ('deal_task_areas','CORPORATE','Diligence areas','Workstreams of the diligence tracker.','FULL','',4);
