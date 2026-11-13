-- Financial intelligence assumptions, KPI targets, Schedule III/F09 measures & corporate model kinds.
-- All assumption columns are nullable so unconfigured entities preserve explicit NOT_AVAILABLE / INCOMPLETE states.

CREATE TABLE entity_financial_assumptions (
  entity_id CHAR(36) PRIMARY KEY,
  share_price DECIMAL(19,6) NULL,
  shares_outstanding DECIMAL(19,4) NULL,
  risk_free_rate DECIMAL(9,6) NULL,
  equity_beta DECIMAL(9,4) NULL,
  equity_risk_premium DECIMAL(9,6) NULL,
  terminal_growth_rate DECIMAL(9,6) NULL,
  forecast_da_rate DECIMAL(9,6) NULL,
  scheduled_ltd_repayment DECIMAL(19,4) NULL,
  dividend_payout_ratio DECIMAL(9,6) NULL,
  revenue_growth_y1 DECIMAL(9,6) NULL,
  growth_fade_pp DECIMAL(9,6) NULL,
  capex_pct_revenue DECIMAL(9,6) NULL,
  sti_market_yield DECIMAL(9,6) NULL,
  min_operating_cash_days DECIMAL(9,2) NULL,
  audit_materiality_pct DECIMAL(9,6) NULL,
  days_in_year SMALLINT NOT NULL DEFAULT 365,
  ratio_basis VARCHAR(16) NOT NULL DEFAULT 'average',
  score_convention VARCHAR(16) NOT NULL DEFAULT 'strict',
  updated_by CHAR(36) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_assump_ratio_basis CHECK (ratio_basis IN ('average', 'closing')),
  CONSTRAINT chk_assump_score_conv CHECK (score_convention IN ('strict', 'workbook')),
  CONSTRAINT fk_assump_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id) ON DELETE CASCADE
) ENGINE=InnoDB;
-- @@
CREATE TABLE entity_kpi_targets (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  kpi_key VARCHAR(48) NOT NULL,
  label VARCHAR(96) NOT NULL,
  target_value DECIMAL(19,6) NOT NULL,
  tolerance_pct DECIMAL(9,4) NOT NULL DEFAULT 10.0000,
  direction VARCHAR(8) NOT NULL DEFAULT 'HIGHER',
  unit_code VARCHAR(16) NOT NULL DEFAULT 'PERCENT',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 1,
  updated_by CHAR(36) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_kpi_target (entity_id, kpi_key),
  CONSTRAINT chk_kpi_target_dir CHECK (direction IN ('HIGHER', 'LOWER')),
  CONSTRAINT fk_kpi_target_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_kpi_target_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id) ON DELETE CASCADE
) ENGINE=InnoDB;
-- @@
INSERT IGNORE INTO analysis_measures (measure_key, label, sort_order, in_growth) VALUES
  ('purchases', 'Derived purchases (cost of sales + change in inventory)', 39, 0);
-- @@
INSERT IGNORE INTO ratio_definitions (ratio_key, category_code, label, formula, numerator_key, denominator_key, multiplier, times_days, use_average, positive_denominator, unit_code, lower_is_better, sort_order) VALUES
  ('net_capital_turnover', 'EFFICIENCY', 'Net capital turnover', 'Revenue ÷ working capital, for the range', 'revenue', 'working_capital', 1, 0, 0, 1, 'TIMES', 0, 35);
-- @@
INSERT INTO model_kinds (code, label, description, engine_code, is_valuation, fields_json, sort_order) VALUES
('capital-structure','Capital structure & optimal debt','Current leverage (book & market) and Hamada WACC curve locating the cost-minimising debt ratio.','CAP_STRUCTURE',0,'[
 {"key":"risk_free_rate","label":"Risk-free rate %","type":"percent"},
 {"key":"equity_beta","label":"Levered equity beta","type":"number"},
 {"key":"equity_risk_premium","label":"Equity risk premium %","type":"percent"},
 {"key":"tax_rate","label":"Tax rate %","type":"percent"},
 {"key":"equity_value","label":"Market value of equity","type":"amount"},
 {"key":"debt_value","label":"Total debt","type":"amount"},
 {"key":"size_premium","label":"Size/company premium %","type":"percent","optional":true}]',14),
('debt-financing','Debt capacity & EBIT-EPS analysis','Debt headroom on maximum leverage multiple and EBIT-EPS indifference between debt and equity funding.','DEBT_FINANCING',0,'[
 {"key":"ebitda","label":"EBITDA","type":"amount"},
 {"key":"total_debt","label":"Current debt","type":"amount"},
 {"key":"max_debt_ebitda","label":"Max debt / EBITDA multiple","type":"number"},
 {"key":"new_financing","label":"New capital required","type":"amount"},
 {"key":"debt_interest_rate","label":"New debt interest rate %","type":"percent"},
 {"key":"issue_price","label":"Equity issue price per share","type":"amount"},
 {"key":"existing_interest","label":"Existing annual interest","type":"amount"},
 {"key":"existing_shares","label":"Existing shares outstanding","type":"number"},
 {"key":"expected_ebit","label":"Expected EBIT after investment","type":"amount"},
 {"key":"tax_rate","label":"Tax rate %","type":"percent"}]',15),
('eva','Economic Value Added (EVA & MVA)','NOPAT, Invested Capital, ROIC vs WACC spread, Economic Value Added and Market Value Added.','EVA',0,'[
 {"key":"nopat","label":"Net operating profit after tax (NOPAT)","type":"amount"},
 {"key":"invested_capital","label":"Invested capital (Debt + Equity - Cash - STI)","type":"amount"},
 {"key":"wacc","label":"WACC %","type":"percent"},
 {"key":"market_cap","label":"Market capitalisation","type":"amount","optional":true},
 {"key":"book_equity","label":"Book value of equity","type":"amount","optional":true}]',16)
ON DUPLICATE KEY UPDATE label=VALUES(label), description=VALUES(description), engine_code=VALUES(engine_code), fields_json=VALUES(fields_json), sort_order=VALUES(sort_order);
