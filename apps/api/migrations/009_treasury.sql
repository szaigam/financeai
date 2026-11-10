-- Financial statement analysis and treasury. Ratios, covenants, scenarios and every label are data;
-- the engine knows only the measure names its formulas need. Nothing here is market or industry data.

CREATE TABLE figure_bases (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO figure_bases (code, label, description, sort_order) VALUES
  ('MEASURED','Measured','Taken from posted journals, open documents or bank statements',1),
  ('MODELLED','Modelled','Calculated from the measured figures using stated assumptions or contract terms',2),
  ('MANUAL','Entered','Typed in by a person; not checked against any outside source',3);
-- @@
CREATE TABLE analysis_measures (
  measure_key VARCHAR(40) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  show_in_trend BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO analysis_measures (measure_key, label, show_in_trend, sort_order) VALUES
  ('revenue','Revenue',1,1),('cogs','Cost of sales',0,2),('gross_profit','Gross profit',1,3),('opex','Operating expenses',1,4),
  ('ebitda','EBITDA',1,5),('depreciation','Depreciation and amortisation',0,6),('ebit','Operating profit (EBIT)',0,7),
  ('other_income','Other income',0,8),('finance_cost','Finance costs',0,9),('profit_before_tax','Profit before tax',0,10),
  ('tax','Income tax',0,11),('net_income','Net income',1,12),('operating_cash_flow','Operating cash flow',1,13),
  ('free_cash_flow','Free cash flow',0,14),('accruals','Accruals (net income less operating cash flow)',0,15),
  ('debt_service','Debt service (finance costs plus principal repaid)',0,16),
  ('cash','Cash',1,17),('receivables','Receivables',1,18),('inventory','Inventory',1,19),('payables','Payables',1,20),
  ('quick_assets','Quick assets (current assets less inventory)',0,21),('current_assets','Current assets',0,22),
  ('total_assets','Total assets',1,23),('current_liabilities','Current liabilities',0,24),('total_liabilities','Total liabilities',1,25),
  ('total_equity','Total equity',1,26),('total_debt','Total debt',1,27),('net_debt','Net debt',0,28),('working_capital','Working capital',0,29);
-- @@
CREATE TABLE ratio_categories (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO ratio_categories (code, label, sort_order) VALUES
  ('LIQUIDITY','Liquidity',1),('SOLVENCY','Solvency',2),('PROFITABILITY','Profitability',3),('EFFICIENCY','Efficiency',4),
  ('WORKING_CAPITAL','Working capital cycle',5),('EARNINGS_QUALITY','Earnings quality',6);
-- @@
CREATE TABLE ratio_units (
  code VARCHAR(8) PRIMARY KEY,
  label VARCHAR(24) NOT NULL,
  suffix VARCHAR(8) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO ratio_units (code, label, suffix) VALUES ('TIMES','Times','x'),('PERCENT','Percent','%'),('DAYS','Days',' days');
-- @@
CREATE TABLE ratio_definitions (
  ratio_key VARCHAR(40) PRIMARY KEY,
  category_code VARCHAR(24) NOT NULL,
  label VARCHAR(80) NOT NULL,
  formula VARCHAR(255) NOT NULL,
  numerator_key VARCHAR(40) NULL,
  denominator_key VARCHAR(40) NULL,
  multiplier DECIMAL(12,4) NOT NULL DEFAULT 1,
  times_days BOOLEAN NOT NULL DEFAULT FALSE,
  use_average BOOLEAN NOT NULL DEFAULT FALSE,
  positive_denominator BOOLEAN NOT NULL DEFAULT FALSE,
  unit_code VARCHAR(8) NOT NULL DEFAULT 'TIMES',
  lower_is_better BOOLEAN NOT NULL DEFAULT FALSE,
  review_below DECIMAL(19,6) NULL,
  review_above DECIMAL(19,6) NULL,
  sort_order INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_ratio_category FOREIGN KEY (category_code) REFERENCES ratio_categories(code),
  CONSTRAINT fk_ratio_numerator FOREIGN KEY (numerator_key) REFERENCES analysis_measures(measure_key),
  CONSTRAINT fk_ratio_denominator FOREIGN KEY (denominator_key) REFERENCES analysis_measures(measure_key),
  CONSTRAINT fk_ratio_unit FOREIGN KEY (unit_code) REFERENCES ratio_units(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO ratio_definitions (ratio_key, category_code, label, formula, numerator_key, denominator_key, multiplier, times_days, use_average, positive_denominator, unit_code, lower_is_better, sort_order) VALUES
  ('current_ratio','LIQUIDITY','Current ratio','Current assets ÷ current liabilities','current_assets','current_liabilities',1,0,0,0,'TIMES',0,1),
  ('quick_ratio','LIQUIDITY','Quick ratio','(Current assets − inventory) ÷ current liabilities','quick_assets','current_liabilities',1,0,0,0,'TIMES',0,2),
  ('cash_ratio','LIQUIDITY','Cash ratio','Cash ÷ current liabilities','cash','current_liabilities',1,0,0,0,'TIMES',0,3),
  ('debt_to_equity','SOLVENCY','Debt to equity','Total debt ÷ total equity','total_debt','total_equity',1,0,0,1,'TIMES',1,10),
  ('debt_to_assets','SOLVENCY','Debt to assets','Total debt ÷ total assets','total_debt','total_assets',1,0,0,0,'TIMES',1,11),
  ('liabilities_to_assets','SOLVENCY','Liabilities to assets','Total liabilities ÷ total assets','total_liabilities','total_assets',1,0,0,0,'TIMES',1,12),
  ('equity_multiplier','SOLVENCY','Equity multiplier','Total assets ÷ total equity','total_assets','total_equity',1,0,0,1,'TIMES',1,13),
  ('interest_cover','SOLVENCY','Interest cover','EBIT ÷ finance costs','ebit','finance_cost',1,0,0,0,'TIMES',0,14),
  ('net_debt_to_ebitda','SOLVENCY','Net debt to EBITDA','Net debt ÷ EBITDA for the range, not annualised','net_debt','ebitda',1,0,0,1,'TIMES',1,15),
  ('debt_service_cover','SOLVENCY','Debt service cover','EBITDA ÷ (finance costs + principal repaid)','ebitda','debt_service',1,0,0,0,'TIMES',0,16),
  ('gross_margin','PROFITABILITY','Gross margin','Gross profit ÷ revenue × 100','gross_profit','revenue',100,0,0,0,'PERCENT',0,20),
  ('ebitda_margin','PROFITABILITY','EBITDA margin','EBITDA ÷ revenue × 100','ebitda','revenue',100,0,0,0,'PERCENT',0,21),
  ('ebit_margin','PROFITABILITY','Operating margin','EBIT ÷ revenue × 100','ebit','revenue',100,0,0,0,'PERCENT',0,22),
  ('net_margin','PROFITABILITY','Net margin','Net income ÷ revenue × 100','net_income','revenue',100,0,0,0,'PERCENT',0,23),
  ('return_on_assets','PROFITABILITY','Return on assets','Net income ÷ closing total assets × 100, for the range','net_income','total_assets',100,0,0,0,'PERCENT',0,24),
  ('return_on_equity','PROFITABILITY','Return on equity','Net income ÷ closing total equity × 100, for the range','net_income','total_equity',100,0,0,1,'PERCENT',0,25),
  ('asset_turnover','EFFICIENCY','Asset turnover','Revenue ÷ closing total assets, for the range','revenue','total_assets',1,0,0,0,'TIMES',0,30),
  ('receivables_turnover','EFFICIENCY','Receivables turnover','Revenue ÷ average receivables, for the range','revenue','receivables',1,0,1,0,'TIMES',0,31),
  ('inventory_turnover','EFFICIENCY','Inventory turnover','Cost of sales ÷ average inventory, for the range','cogs','inventory',1,0,1,0,'TIMES',0,32),
  ('payables_turnover','EFFICIENCY','Payables turnover','Cost of sales ÷ average payables, for the range','cogs','payables',1,0,1,0,'TIMES',0,33),
  ('dso','WORKING_CAPITAL','Days sales outstanding','Closing receivables ÷ revenue × days in range','receivables','revenue',1,1,0,0,'DAYS',1,40),
  ('dio','WORKING_CAPITAL','Days inventory outstanding','Closing inventory ÷ cost of sales × days in range','inventory','cogs',1,1,0,0,'DAYS',1,41),
  ('dpo','WORKING_CAPITAL','Days payables outstanding','Closing payables ÷ cost of sales × days in range. Purchases are not split out of cost of sales','payables','cogs',1,1,0,0,'DAYS',0,42),
  ('cash_conversion_cycle','WORKING_CAPITAL','Cash conversion cycle','DSO + DIO − DPO',NULL,NULL,1,0,0,0,'DAYS',1,43),
  ('cash_conversion','EARNINGS_QUALITY','Cash conversion of earnings','Operating cash flow ÷ net income','operating_cash_flow','net_income',1,0,0,1,'TIMES',0,50),
  ('accruals_ratio','EARNINGS_QUALITY','Accruals ratio','(Net income − operating cash flow) ÷ average total assets × 100','accruals','total_assets',100,0,1,0,'PERCENT',1,51),
  ('free_cash_to_income','EARNINGS_QUALITY','Free cash flow to net income','Free cash flow ÷ net income','free_cash_flow','net_income',1,0,0,1,'TIMES',0,52),
  ('non_operating_share','EARNINGS_QUALITY','Other income share of profit','Other income ÷ profit before tax × 100','other_income','profit_before_tax',100,0,0,1,'PERCENT',1,53);
-- @@
UPDATE ratio_definitions SET review_below = 1 WHERE ratio_key IN ('cash_conversion','free_cash_to_income');
-- @@
CREATE TABLE ratio_compositions (
  ratio_key VARCHAR(40) NOT NULL,
  component_key VARCHAR(40) NOT NULL,
  sign TINYINT NOT NULL,
  PRIMARY KEY (ratio_key, component_key),
  CONSTRAINT chk_ratio_sign CHECK (sign IN (1,-1)),
  CONSTRAINT fk_composition_ratio FOREIGN KEY (ratio_key) REFERENCES ratio_definitions(ratio_key),
  CONSTRAINT fk_composition_component FOREIGN KEY (component_key) REFERENCES ratio_definitions(ratio_key)
) ENGINE=InnoDB;
-- @@
INSERT INTO ratio_compositions (ratio_key, component_key, sign) VALUES
  ('cash_conversion_cycle','dso',1),('cash_conversion_cycle','dio',1),('cash_conversion_cycle','dpo',-1);
-- @@
CREATE TABLE dupont_models (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  result_ratio_key VARCHAR(40) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT fk_dupont_result FOREIGN KEY (result_ratio_key) REFERENCES ratio_definitions(ratio_key)
) ENGINE=InnoDB;
-- @@
CREATE TABLE dupont_steps (
  model_code VARCHAR(16) NOT NULL,
  step_no INT NOT NULL,
  label VARCHAR(64) NOT NULL,
  formula VARCHAR(160) NOT NULL,
  numerator_key VARCHAR(40) NOT NULL,
  denominator_key VARCHAR(40) NOT NULL,
  PRIMARY KEY (model_code, step_no),
  CONSTRAINT fk_step_model FOREIGN KEY (model_code) REFERENCES dupont_models(code),
  CONSTRAINT fk_step_numerator FOREIGN KEY (numerator_key) REFERENCES analysis_measures(measure_key),
  CONSTRAINT fk_step_denominator FOREIGN KEY (denominator_key) REFERENCES analysis_measures(measure_key)
) ENGINE=InnoDB;
-- @@
INSERT INTO dupont_models (code, label, result_ratio_key, sort_order) VALUES
  ('THREE_STEP','Three-step DuPont','return_on_equity',1),('FIVE_STEP','Five-step DuPont','return_on_equity',2);
-- @@
INSERT INTO dupont_steps (model_code, step_no, label, formula, numerator_key, denominator_key) VALUES
  ('THREE_STEP',1,'Net margin','Net income ÷ revenue','net_income','revenue'),
  ('THREE_STEP',2,'Asset turnover','Revenue ÷ total assets','revenue','total_assets'),
  ('THREE_STEP',3,'Equity multiplier','Total assets ÷ total equity','total_assets','total_equity'),
  ('FIVE_STEP',1,'Tax burden','Net income ÷ profit before tax','net_income','profit_before_tax'),
  ('FIVE_STEP',2,'Interest burden','Profit before tax ÷ EBIT','profit_before_tax','ebit'),
  ('FIVE_STEP',3,'Operating margin','EBIT ÷ revenue','ebit','revenue'),
  ('FIVE_STEP',4,'Asset turnover','Revenue ÷ total assets','revenue','total_assets'),
  ('FIVE_STEP',5,'Equity multiplier','Total assets ÷ total equity','total_assets','total_equity');
-- @@
CREATE TABLE peer_benchmarks (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  ratio_key VARCHAR(40) NOT NULL,
  peer_name VARCHAR(120) NOT NULL,
  period_label VARCHAR(48) NOT NULL,
  value DECIMAL(19,6) NOT NULL,
  source_note VARCHAR(255) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_peer_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_peer_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_peer_ratio FOREIGN KEY (ratio_key) REFERENCES ratio_definitions(ratio_key),
  INDEX idx_peer_entity (entity_id, ratio_key)
) ENGINE=InnoDB;
-- @@
CREATE TABLE facility_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO facility_types (code, label, sort_order) VALUES
  ('TERM_LOAN','Term loan',1),('REVOLVER','Revolving credit facility',2),('OVERDRAFT','Overdraft',3),('NOTE','Loan note',4);
-- @@
CREATE TABLE repayment_methods (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  has_schedule BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO repayment_methods (code, label, has_schedule, sort_order) VALUES
  ('ANNUITY','Level payments (annuity)',1,1),('EQUAL_PRINCIPAL','Equal principal',1,2),('BULLET','Interest only, principal at maturity',1,3),
  ('REVOLVING','Revolving, no fixed schedule',0,4);
-- @@
CREATE TABLE payment_frequencies (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  months INT NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_frequency_months CHECK (months > 0)
) ENGINE=InnoDB;
-- @@
INSERT INTO payment_frequencies (code, label, months, sort_order) VALUES
  ('MONTHLY','Monthly',1,1),('QUARTERLY','Quarterly',3,2),('SEMI_ANNUAL','Every six months',6,3),('ANNUAL','Annually',12,4);
-- @@
CREATE TABLE day_count_conventions (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO day_count_conventions (code, label, sort_order) VALUES
  ('ACT_365','Actual/365',1),('ACT_360','Actual/360',2),('THIRTY_360','30/360',3);
-- @@
CREATE TABLE rate_bases (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO rate_bases (code, label, sort_order) VALUES ('FIXED','Fixed',1),('FLOATING','Floating, all-in rate entered by hand',2);
-- @@
CREATE TABLE debt_transaction_kinds (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO debt_transaction_kinds (code, label, sort_order) VALUES ('DRAWDOWN','Drawdown',1),('REPAYMENT','Repayment',2),('ACCRUAL','Interest accrual',3);
-- @@
CREATE TABLE maturity_buckets (
  sort_order INT PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  from_days INT NOT NULL,
  to_days INT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO maturity_buckets (sort_order, label, from_days, to_days) VALUES
  (1,'Past due',-1000000,-1),(2,'Within 90 days',0,90),(3,'91 days to 1 year',91,365),(4,'1 to 2 years',366,730),
  (5,'2 to 5 years',731,1825),(6,'Over 5 years',1826,NULL);
-- @@
CREATE TABLE covenant_operators (
  code VARCHAR(8) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  symbol VARCHAR(8) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO covenant_operators (code, label, symbol) VALUES ('GTE','At least','≥'),('LTE','At most','≤');
-- @@
CREATE TABLE covenant_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO covenant_statuses (code, label, severity, sort_order) VALUES
  ('PASS','Compliant','positive',1),('WARNING','Close to limit','warning',2),('BREACH','Breach','negative',3),('NOT_AVAILABLE','Not testable','neutral',4);
-- @@
CREATE TABLE forecast_sources (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  flow VARCHAR(3) NOT NULL,
  basis_code VARCHAR(16) NOT NULL,
  note VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT fk_source_basis FOREIGN KEY (basis_code) REFERENCES figure_bases(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO forecast_sources (code, label, flow, basis_code, note, sort_order) VALUES
  ('AR_OPEN','Open receivables','IN','MODELLED','Open invoice balances, assumed to be collected on the due date; overdue items fall in the first week',1),
  ('SCHEDULED_IN','Scheduled receipts','IN','MANUAL','Entered by hand on this screen',2),
  ('AP_OPEN','Open payables','OUT','MODELLED','Open bill balances, assumed to be paid on the due date; overdue items fall in the first week',3),
  ('DEBT_SERVICE','Debt service','OUT','MODELLED','Principal and interest from loan schedules',4),
  ('SCHEDULED_OUT','Scheduled payments','OUT','MANUAL','Entered by hand on this screen',5);
-- @@
CREATE TABLE investment_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO investment_types (code, label, sort_order) VALUES
  ('TERM_DEPOSIT','Term deposit',1),('MONEY_MARKET','Money market fund',2),('BOND','Bond',3),('EQUITY','Listed equity',4),('OTHER','Other',5);
-- @@
CREATE TABLE rate_shocks (
  sort_order INT PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  basis_points INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO rate_shocks (sort_order, label, basis_points) VALUES
  (1,'Down 100 bp',-100),(2,'Up 100 bp',100),(3,'Up 200 bp',200);
-- @@
CREATE TABLE liquidity_scenario_templates (
  code VARCHAR(24) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  ar_delay_days INT NOT NULL DEFAULT 0,
  ar_haircut_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  ap_accelerate_days INT NOT NULL DEFAULT 0,
  inflow_haircut_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  outflow_uplift_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  facility_drawable_pct DECIMAL(7,4) NOT NULL DEFAULT 100,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO liquidity_scenario_templates (code, name, description, ar_delay_days, ar_haircut_pct, ap_accelerate_days, inflow_haircut_pct, outflow_uplift_pct, facility_drawable_pct, sort_order) VALUES
  ('SLOW_COLLECTIONS','Customers pay late','Illustrative assumption: every receipt from customers arrives 30 days late',30,0,0,0,0,100,1),
  ('CUSTOMER_LOSS','Collections fall short','Illustrative assumption: a fifth of open receivables is never collected',0,20,0,0,0,100,2),
  ('COMBINED','Combined squeeze','Illustrative assumption: late, reduced collections, suppliers paid early, undrawn facilities unavailable',30,10,14,10,10,0,3);
-- @@
CREATE TABLE liquidity_scenarios (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  ar_delay_days INT NOT NULL DEFAULT 0,
  ar_haircut_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  ap_accelerate_days INT NOT NULL DEFAULT 0,
  inflow_haircut_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  outflow_uplift_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  facility_drawable_pct DECIMAL(7,4) NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_scenario UNIQUE (tenant_id, code),
  CONSTRAINT chk_scenario_days CHECK (ar_delay_days >= 0 AND ap_accelerate_days >= 0),
  CONSTRAINT fk_scenario_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO liquidity_scenarios (id, tenant_id, code, name, description, ar_delay_days, ar_haircut_pct, ap_accelerate_days, inflow_haircut_pct, outflow_uplift_pct, facility_drawable_pct, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.description, x.ar_delay_days, x.ar_haircut_pct, x.ap_accelerate_days, x.inflow_haircut_pct, x.outflow_uplift_pct, x.facility_drawable_pct, UTC_TIMESTAMP(3)
  FROM tenants t CROSS JOIN liquidity_scenario_templates x;
-- @@
CREATE TABLE treasury_policies (
  entity_id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  minimum_cash DECIMAL(19,4) NOT NULL,
  note VARCHAR(255) NULL,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_treasury_policy_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_treasury_policy_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE debt_facilities (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  lender VARCHAR(160) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  currency CHAR(3) NOT NULL,
  limit_amount DECIMAL(19,4) NOT NULL,
  is_committed BOOLEAN NOT NULL DEFAULT TRUE,
  rate_basis VARCHAR(16) NOT NULL,
  interest_rate DECIMAL(9,6) NOT NULL,
  day_count VARCHAR(16) NOT NULL,
  method_code VARCHAR(24) NOT NULL,
  frequency_code VARCHAR(16) NULL,
  term_periods INT NULL,
  start_date DATE NOT NULL,
  maturity_date DATE NOT NULL,
  liability_account_id CHAR(36) NOT NULL,
  expense_account_id CHAR(36) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_facility UNIQUE (entity_id, code),
  CONSTRAINT chk_facility_dates CHECK (maturity_date > start_date),
  CONSTRAINT chk_facility_rate CHECK (interest_rate >= 0),
  CONSTRAINT fk_facility_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_facility_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_facility_type FOREIGN KEY (type_code) REFERENCES facility_types(code),
  CONSTRAINT fk_facility_currency FOREIGN KEY (currency) REFERENCES currencies(code),
  CONSTRAINT fk_facility_basis FOREIGN KEY (rate_basis) REFERENCES rate_bases(code),
  CONSTRAINT fk_facility_daycount FOREIGN KEY (day_count) REFERENCES day_count_conventions(code),
  CONSTRAINT fk_facility_method FOREIGN KEY (method_code) REFERENCES repayment_methods(code),
  CONSTRAINT fk_facility_frequency FOREIGN KEY (frequency_code) REFERENCES payment_frequencies(code),
  CONSTRAINT fk_facility_liability FOREIGN KEY (liability_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_facility_expense FOREIGN KEY (expense_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE loan_schedule_lines (
  facility_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  due_date DATE NOT NULL,
  opening_balance DECIMAL(19,4) NOT NULL,
  principal DECIMAL(19,4) NOT NULL,
  interest DECIMAL(19,4) NOT NULL,
  payment DECIMAL(19,4) NOT NULL,
  closing_balance DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (facility_id, line_no),
  CONSTRAINT fk_schedule_facility FOREIGN KEY (facility_id) REFERENCES debt_facilities(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER loan_schedule_lines_guard_update BEFORE UPDATE ON loan_schedule_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a loan schedule cannot change once generated';
-- @@
CREATE TRIGGER loan_schedule_lines_guard_delete BEFORE DELETE ON loan_schedule_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a loan schedule cannot change once generated';
-- @@
CREATE TABLE facility_rate_changes (
  id CHAR(36) PRIMARY KEY,
  facility_id CHAR(36) NOT NULL,
  old_rate DECIMAL(9,6) NOT NULL,
  new_rate DECIMAL(9,6) NOT NULL,
  effective_note VARCHAR(255) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_rate_change_facility FOREIGN KEY (facility_id) REFERENCES debt_facilities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE debt_transactions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  facility_id CHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  txn_date DATE NOT NULL,
  principal DECIMAL(19,4) NOT NULL DEFAULT 0,
  interest DECIMAL(19,4) NOT NULL DEFAULT 0,
  accrual_from DATE NULL,
  accrual_to DATE NULL,
  bank_account_id CHAR(36) NULL,
  journal_id CHAR(36) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_debt_txn_status CHECK (status IN ('SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT chk_debt_txn_amounts CHECK (principal >= 0 AND interest >= 0),
  CONSTRAINT fk_debt_txn_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_debt_txn_facility FOREIGN KEY (facility_id) REFERENCES debt_facilities(id),
  CONSTRAINT fk_debt_txn_kind FOREIGN KEY (kind) REFERENCES debt_transaction_kinds(code),
  CONSTRAINT fk_debt_txn_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  CONSTRAINT fk_debt_txn_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_debt_txn_facility (facility_id, status, txn_date),
  INDEX idx_debt_txn_journal (journal_id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER debt_transactions_guard_update BEFORE UPDATE ON debt_transactions FOR EACH ROW
BEGIN
  IF OLD.status IN ('REJECTED','VOID') OR (OLD.status = 'POSTED' AND NEW.status <> 'VOID')
     OR NEW.principal <> OLD.principal OR NEW.interest <> OLD.interest OR NEW.txn_date <> OLD.txn_date OR NEW.facility_id <> OLD.facility_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'debt transactions cannot change once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER debt_transactions_guard_delete BEFORE DELETE ON debt_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'debt transactions cannot be deleted';
-- @@
CREATE TABLE covenants (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  facility_id CHAR(36) NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  ratio_key VARCHAR(40) NOT NULL,
  operator_code VARCHAR(8) NOT NULL,
  threshold DECIMAL(19,6) NOT NULL,
  warning_margin_pct DECIMAL(7,4) NOT NULL DEFAULT 0,
  test_view VARCHAR(8) NOT NULL DEFAULT 'ltm',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_covenant UNIQUE (entity_id, code),
  CONSTRAINT chk_covenant_view CHECK (test_view IN ('period','ytd','ltm')),
  CONSTRAINT fk_covenant_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_covenant_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_covenant_facility FOREIGN KEY (facility_id) REFERENCES debt_facilities(id),
  CONSTRAINT fk_covenant_ratio FOREIGN KEY (ratio_key) REFERENCES ratio_definitions(ratio_key),
  CONSTRAINT fk_covenant_operator FOREIGN KEY (operator_code) REFERENCES covenant_operators(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE covenant_tests (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  covenant_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  ratio_value DECIMAL(19,6) NULL,
  threshold DECIMAL(19,6) NOT NULL,
  operator_code VARCHAR(8) NOT NULL,
  status_code VARCHAR(16) NOT NULL,
  tested_by CHAR(36) NOT NULL,
  tested_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_test_covenant FOREIGN KEY (covenant_id) REFERENCES covenants(id),
  CONSTRAINT fk_test_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_test_status FOREIGN KEY (status_code) REFERENCES covenant_statuses(code),
  INDEX idx_test_covenant (covenant_id, tested_at)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER covenant_tests_guard_update BEFORE UPDATE ON covenant_tests FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'covenant test results are a record and cannot change';
-- @@
CREATE TRIGGER covenant_tests_guard_delete BEFORE DELETE ON covenant_tests FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'covenant test results are a record and cannot change';
-- @@
CREATE TABLE scheduled_cash_items (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  description VARCHAR(255) NOT NULL,
  flow VARCHAR(3) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  due_date DATE NOT NULL,
  frequency_code VARCHAR(16) NULL,
  repeat_until DATE NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_item_flow CHECK (flow IN ('IN','OUT')),
  CONSTRAINT chk_item_amount CHECK (amount > 0),
  CONSTRAINT fk_cash_item_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_item_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_item_frequency FOREIGN KEY (frequency_code) REFERENCES payment_frequencies(code),
  INDEX idx_item_entity (entity_id, is_active, due_date)
) ENGINE=InnoDB;
-- @@
CREATE TABLE investment_holdings (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  cost DECIMAL(19,4) NOT NULL,
  purchase_date DATE NOT NULL,
  maturity_date DATE NULL,
  rate_percent DECIMAL(9,6) NULL,
  market_value DECIMAL(19,4) NULL,
  market_value_date DATE NULL,
  market_value_source VARCHAR(160) NULL,
  account_id CHAR(36) NOT NULL,
  bank_account_id CHAR(36) NULL,
  journal_id CHAR(36) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_holding UNIQUE (entity_id, code),
  CONSTRAINT chk_holding_status CHECK (status IN ('PENDING','ACTIVE','REJECTED','VOID')),
  CONSTRAINT fk_holding_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_holding_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_holding_type FOREIGN KEY (type_code) REFERENCES investment_types(code),
  CONSTRAINT fk_holding_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_holding_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  CONSTRAINT fk_holding_journal FOREIGN KEY (journal_id) REFERENCES journals(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','1270','Short-term investments','OTHER_CURRENT_ASSET','INVESTING'),
  ('STANDARD','2350','Accrued interest payable','OTHER_CURRENT_LIABILITY','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code IN ('1270','2350')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('ACCRUED_INTEREST','Accrued interest payable','2350',TRUE),
  ('DEBT_PRINCIPAL','Default loan liability','2500',FALSE),
  ('INTEREST_EXPENSE','Default interest expense','7000',FALSE),
  ('INVESTMENTS','Default investment holdings','1270',FALSE);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code
  WHERE r.code IN ('ACCRUED_INTEREST','DEBT_PRINCIPAL','INTEREST_EXPENSE','INVESTMENTS');
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('treasury_forecast_weeks','13','Weeks shown on the direct cash forecast'),
  ('treasury_runway_months','3','Completed months averaged to measure cash burn'),
  ('treasury_fx_shock_percent','10','Exchange rate move used for the FX sensitivity'),
  ('treasury_rate_horizon_months','12','Months over which interest rate sensitivity is measured'),
  ('analysis_trend_months','12','Months shown on trend analysis');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('treasury.manage','Maintain debt facilities, covenants, holdings, scheduled cash items, scenarios and peer figures');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','treasury.manage'),('CONTROLLER','treasury.manage');
-- @@
UPDATE modules SET route = '/analysis/overview', permission_code = 'reports.read' WHERE code = 'finance-overview';
-- @@
UPDATE modules SET route = '/analysis/statements', permission_code = 'reports.read' WHERE code = 'financial-analysis';
-- @@
UPDATE modules SET route = '/analysis/ratios', permission_code = 'reports.read' WHERE code = 'ratios';
-- @@
UPDATE modules SET route = '/analysis/working-capital', permission_code = 'reports.read' WHERE code = 'working-capital';
-- @@
UPDATE modules SET route = '/treasury/position', permission_code = 'reports.read' WHERE code = 'treasury';
-- @@
UPDATE modules SET route = '/treasury/forecast', permission_code = 'reports.read' WHERE code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET route = '/treasury/stress', permission_code = 'reports.read' WHERE code = 'liquidity-risk';
