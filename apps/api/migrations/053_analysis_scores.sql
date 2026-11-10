-- Financial analysis scores: Altman Z, Piotroski F, Beneish M, earnings quality and growth. The engine holds each component's
-- formula; every coefficient, intercept, zone cut-off, label, applicability note and literature source is data here, so a
-- platform operator can review or correct them under Masters. Coefficients are the published values; they are not re-estimated.

CREATE TABLE score_models (
  code VARCHAR(32) PRIMARY KEY,
  family VARCHAR(16) NOT NULL,
  label VARCHAR(96) NOT NULL,
  method VARCHAR(16) NOT NULL,
  intercept DECIMAL(12,6) NOT NULL DEFAULT 0,
  higher_is_better BOOLEAN NULL,
  years_required TINYINT NOT NULL,
  applicability VARCHAR(1000) NOT NULL,
  source VARCHAR(600) NOT NULL,
  sort_order INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT chk_score_family CHECK (family IN ('ALTMAN','PIOTROSKI','BENEISH','QUALITY','GROWTH')),
  CONSTRAINT chk_score_method CHECK (method IN ('LINEAR','SIGNALS','INDICATORS','GROWTH')),
  CONSTRAINT chk_score_years CHECK (years_required BETWEEN 1 AND 10)
) ENGINE=InnoDB;
-- @@
-- component_key names the engine formula (LINEAR, SIGNALS, INDICATORS) or, for GROWTH, the analysis measure whose growth is shown.
CREATE TABLE score_components (
  model_code VARCHAR(32) NOT NULL,
  component_key VARCHAR(40) NOT NULL,
  label VARCHAR(96) NOT NULL,
  formula VARCHAR(255) NOT NULL,
  coefficient DECIMAL(12,6) NULL,
  unit_code VARCHAR(8) NOT NULL DEFAULT 'TIMES',
  sort_order INT NOT NULL,
  PRIMARY KEY (model_code, component_key),
  CONSTRAINT fk_score_component_model FOREIGN KEY (model_code) REFERENCES score_models(code),
  CONSTRAINT fk_score_component_unit FOREIGN KEY (unit_code) REFERENCES ratio_units(code)
) ENGINE=InnoDB;
-- @@
-- A score falls in the zone with the highest lower bound it passes. A null lower bound is the bottom zone.
CREATE TABLE score_zones (
  model_code VARCHAR(32) NOT NULL,
  zone_code VARCHAR(24) NOT NULL,
  label VARCHAR(64) NOT NULL,
  lower_bound DECIMAL(12,6) NULL,
  lower_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
  tone VARCHAR(16) NOT NULL,
  description VARCHAR(400) NOT NULL,
  sort_order INT NOT NULL,
  PRIMARY KEY (model_code, zone_code),
  CONSTRAINT chk_score_zone_tone CHECK (tone IN ('positive','warning','negative')),
  CONSTRAINT fk_score_zone_model FOREIGN KEY (model_code) REFERENCES score_models(code)
) ENGINE=InnoDB;
-- @@
-- Which Altman variant a company is read against. The analysis page asks for a profile; is_default answers when none is given.
CREATE TABLE score_profiles (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(400) NOT NULL,
  model_code VARCHAR(32) NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT fk_score_profile_model FOREIGN KEY (model_code) REFERENCES score_models(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO score_models (code, family, label, method, intercept, higher_is_better, years_required, applicability, source, sort_order) VALUES
  ('ALTMAN_Z_PRIME','ALTMAN','Altman Z′ (private firms)','LINEAR',0,1,1,
   'Altman''s re-estimate of the 1968 Z-score for private manufacturing companies: book value of equity replaces market value in X4, and asset turnover (X5) is kept. Use it for manufacturers. Built on US manufacturers, so read it as an indicator of distress risk, not a rating.',
   'Altman, E.I. (1983), Corporate Financial Distress, Wiley; restated in Altman (2000), "Predicting Financial Distress of Companies: Revisiting the Z-Score and ZETA Models", NYU Stern working paper: Z′ = 0.717X1 + 0.847X2 + 3.107X3 + 0.420X4 + 0.998X5; zones below 1.23 distress, 1.23 to 2.90 grey, above 2.90 safe.',1),
  ('ALTMAN_Z_DOUBLE_PRIME','ALTMAN','Altman Z″ (non-manufacturers)','LINEAR',0,1,1,
   'Four-variable model for non-manufacturing and emerging-market companies, private or listed. Asset turnover (X5) is left out because it varies so widely between industries; X4 uses book equity. The emerging-market bond-rating version adds a constant of 3.25, which is not applied here.',
   'Altman, E.I., Hartzell, J. and Peck, M. (1995), "Emerging Markets Corporate Bonds: A Scoring System", Salomon Brothers; restated in Altman (2000), NYU Stern working paper: Z″ = 6.56X1 + 3.26X2 + 6.72X3 + 1.05X4; zones below 1.10 distress, 1.10 to 2.60 grey, above 2.60 safe.',2),
  ('ALTMAN_Z','ALTMAN','Altman Z (original, listed manufacturers)','LINEAR',0,1,1,
   'The original 1968 model for publicly traded manufacturers. X4 needs the market value of equity (share price × shares outstanding), which the ledger does not hold, so this score is shown only to state what it would need.',
   'Altman, E.I. (1968), "Financial Ratios, Discriminant Analysis and the Prediction of Corporate Bankruptcy", Journal of Finance 23(4), 589-609: Z = 1.2X1 + 1.4X2 + 3.3X3 + 0.6X4 + 0.999X5; zones below 1.81 distress, 1.81 to 2.99 grey, above 2.99 safe.',3),
  ('PIOTROSKI_F','PIOTROSKI','Piotroski F-score','SIGNALS',0,1,2,
   'Nine pass/fail signals on profitability, funding and efficiency, each scoring one point. Needs two full years, and total assets at the start of each. Piotroski built it to separate stronger from weaker value (high book-to-market) shares; on other companies it is a general reading of fundamental strength.',
   'Piotroski, J.D. (2000), "Value Investing: The Use of Historical Financial Statement Information to Separate Winners from Losers", Journal of Accounting Research 38 (Supplement), 1-41. High score 8 to 9, low score 0 to 1.',4),
  ('BENEISH_M','BENEISH','Beneish M-score','LINEAR',-4.840000,0,2,
   'Eight-variable model of the likelihood that earnings have been manipulated. Needs two full years. A score above the cut-off flags the accounts for closer review; it is not evidence of manipulation. Estimated on US listed companies, excluding financial firms.',
   'Beneish, M.D. (1999), "The Detection of Earnings Manipulation", Financial Analysts Journal 55(5), 24-36: M = -4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI - 0.172 SGAI + 4.679 TATA - 0.327 LVGI; cut-off -1.78.',5),
  ('EARNINGS_QUALITY','QUALITY','Quality of earnings','INDICATORS',0,NULL,1,
   'How far profit is backed by operating cash. A large positive accruals ratio, or operating cash well below net income, means profit rests on accruals rather than cash. There is no single published cut-off, so no zone is given.',
   'Sloan, R.G. (1996), "Do Stock Prices Fully Reflect Information in Accruals and Cash Flows about Future Earnings?", The Accounting Review 71(3), 289-315 (accruals scaled by average total assets, here measured as net income less operating cash flow).',6),
  ('GROWTH','GROWTH','Compound annual growth','GROWTH',0,1,2,
   'Compound annual growth rate between the earliest and the latest full twelve-month periods the ledger covers. Needs at least two full years, and a positive figure at both ends.',
   'CAGR = (latest ÷ earliest)^(1 ÷ years between) - 1.',7);
-- @@
INSERT INTO score_components (model_code, component_key, label, formula, coefficient, unit_code, sort_order) VALUES
  ('ALTMAN_Z_PRIME','working_capital_to_assets','X1 Working capital ÷ total assets','(Current assets − current liabilities) ÷ total assets',0.717,'TIMES',1),
  ('ALTMAN_Z_PRIME','retained_earnings_to_assets','X2 Retained earnings ÷ total assets','Retained earnings ÷ total assets',0.847,'TIMES',2),
  ('ALTMAN_Z_PRIME','ebit_to_assets','X3 EBIT ÷ total assets','Operating profit (EBIT) ÷ total assets',3.107,'TIMES',3),
  ('ALTMAN_Z_PRIME','book_equity_to_liabilities','X4 Book equity ÷ total liabilities','Book value of equity ÷ total liabilities',0.420,'TIMES',4),
  ('ALTMAN_Z_PRIME','sales_to_assets','X5 Sales ÷ total assets','Revenue ÷ total assets',0.998,'TIMES',5),
  ('ALTMAN_Z_DOUBLE_PRIME','working_capital_to_assets','X1 Working capital ÷ total assets','(Current assets − current liabilities) ÷ total assets',6.56,'TIMES',1),
  ('ALTMAN_Z_DOUBLE_PRIME','retained_earnings_to_assets','X2 Retained earnings ÷ total assets','Retained earnings ÷ total assets',3.26,'TIMES',2),
  ('ALTMAN_Z_DOUBLE_PRIME','ebit_to_assets','X3 EBIT ÷ total assets','Operating profit (EBIT) ÷ total assets',6.72,'TIMES',3),
  ('ALTMAN_Z_DOUBLE_PRIME','book_equity_to_liabilities','X4 Book equity ÷ total liabilities','Book value of equity ÷ total liabilities',1.05,'TIMES',4),
  ('ALTMAN_Z','working_capital_to_assets','X1 Working capital ÷ total assets','(Current assets − current liabilities) ÷ total assets',1.2,'TIMES',1),
  ('ALTMAN_Z','retained_earnings_to_assets','X2 Retained earnings ÷ total assets','Retained earnings ÷ total assets',1.4,'TIMES',2),
  ('ALTMAN_Z','ebit_to_assets','X3 EBIT ÷ total assets','Operating profit (EBIT) ÷ total assets',3.3,'TIMES',3),
  ('ALTMAN_Z','market_equity_to_liabilities','X4 Market value of equity ÷ total liabilities','Share price × shares outstanding ÷ total liabilities',0.6,'TIMES',4),
  ('ALTMAN_Z','sales_to_assets','X5 Sales ÷ total assets','Revenue ÷ total assets',0.999,'TIMES',5),
  ('PIOTROSKI_F','roa_positive','Return on assets is positive','Net income ÷ total assets at the start of the year > 0',NULL,'PERCENT',1),
  ('PIOTROSKI_F','cfo_positive','Operating cash flow is positive','Operating cash flow ÷ total assets at the start of the year > 0',NULL,'PERCENT',2),
  ('PIOTROSKI_F','roa_improved','Return on assets improved','This year''s return on assets − last year''s > 0',NULL,'PERCENT',3),
  ('PIOTROSKI_F','accrual','Cash flow exceeds profit','Operating cash flow ÷ opening assets − return on assets > 0',NULL,'PERCENT',4),
  ('PIOTROSKI_F','leverage_fell','Long-term leverage fell','Long-term debt ÷ average total assets, this year − last year < 0',NULL,'PERCENT',5),
  ('PIOTROSKI_F','liquidity_improved','Current ratio improved','Current ratio at year end − current ratio a year earlier > 0',NULL,'TIMES',6),
  ('PIOTROSKI_F','no_equity_issued','No new shares issued','Net credits to equity accounts other than retained earnings during the year ≤ 0',NULL,'TIMES',7),
  ('PIOTROSKI_F','margin_improved','Gross margin improved','Gross profit ÷ revenue, this year − last year > 0',NULL,'PERCENT',8),
  ('PIOTROSKI_F','turnover_improved','Asset turnover improved','Revenue ÷ total assets at the start of the year, this year − last year > 0',NULL,'TIMES',9),
  ('BENEISH_M','dsri','DSRI Days sales in receivables index','(Receivables ÷ revenue) this year ÷ (receivables ÷ revenue) last year',0.920,'TIMES',1),
  ('BENEISH_M','gmi','GMI Gross margin index','Gross margin last year ÷ gross margin this year',0.528,'TIMES',2),
  ('BENEISH_M','aqi','AQI Asset quality index','[1 − (current assets + net PP&E) ÷ total assets] this year ÷ the same last year',0.404,'TIMES',3),
  ('BENEISH_M','sgi','SGI Sales growth index','Revenue this year ÷ revenue last year',0.892,'TIMES',4),
  ('BENEISH_M','depi','DEPI Depreciation index','[Depreciation ÷ (depreciation + net PP&E)] last year ÷ the same this year',0.115,'TIMES',5),
  ('BENEISH_M','sgai','SGAI SG&A expense index','(SG&A ÷ revenue) this year ÷ (SG&A ÷ revenue) last year',-0.172,'TIMES',6),
  ('BENEISH_M','lvgi','LVGI Leverage index','[(Current liabilities + long-term debt) ÷ total assets] this year ÷ the same last year',-0.327,'TIMES',7),
  ('BENEISH_M','tata','TATA Total accruals to total assets','(Net income − operating cash flow) ÷ total assets',4.679,'TIMES',8),
  ('EARNINGS_QUALITY','accruals_ratio','Accruals ratio','(Net income − operating cash flow) ÷ average total assets',NULL,'PERCENT',1),
  ('EARNINGS_QUALITY','cash_conversion','Operating cash flow ÷ net income','Operating cash flow ÷ net income (net income must be positive)',NULL,'TIMES',2),
  ('GROWTH','revenue','Revenue CAGR','(Latest revenue ÷ earliest revenue)^(1 ÷ years) − 1',NULL,'PERCENT',1),
  ('GROWTH','ebitda','EBITDA CAGR','(Latest EBITDA ÷ earliest EBITDA)^(1 ÷ years) − 1',NULL,'PERCENT',2),
  ('GROWTH','net_income','Net income CAGR','(Latest net income ÷ earliest net income)^(1 ÷ years) − 1',NULL,'PERCENT',3);
-- @@
INSERT INTO score_zones (model_code, zone_code, label, lower_bound, lower_inclusive, tone, description, sort_order) VALUES
  ('ALTMAN_Z_PRIME','DISTRESS','Distress zone',NULL,1,'negative','Below 1.23: the profile of companies that went on to fail in Altman''s sample.',1),
  ('ALTMAN_Z_PRIME','GREY','Grey zone',1.23,1,'warning','1.23 to 2.90: no clear signal either way.',2),
  ('ALTMAN_Z_PRIME','SAFE','Safe zone',2.90,0,'positive','Above 2.90: the profile of companies that did not fail.',3),
  ('ALTMAN_Z_DOUBLE_PRIME','DISTRESS','Distress zone',NULL,1,'negative','Below 1.10: the profile of companies that went on to fail.',1),
  ('ALTMAN_Z_DOUBLE_PRIME','GREY','Grey zone',1.10,1,'warning','1.10 to 2.60: no clear signal either way.',2),
  ('ALTMAN_Z_DOUBLE_PRIME','SAFE','Safe zone',2.60,0,'positive','Above 2.60: the profile of companies that did not fail.',3),
  ('ALTMAN_Z','DISTRESS','Distress zone',NULL,1,'negative','Below 1.81.',1),
  ('ALTMAN_Z','GREY','Grey zone',1.81,1,'warning','1.81 to 2.99.',2),
  ('ALTMAN_Z','SAFE','Safe zone',2.99,0,'positive','Above 2.99.',3),
  ('PIOTROSKI_F','LOW','Weak',NULL,1,'negative','0 to 1 points: Piotroski''s low group, whose shares did worst.',1),
  ('PIOTROSKI_F','MIDDLE','Middle',2,1,'warning','2 to 7 points: neither group in Piotroski''s tests.',2),
  ('PIOTROSKI_F','HIGH','Strong',8,1,'positive','8 to 9 points: Piotroski''s high group, whose shares did best.',3),
  ('BENEISH_M','UNLIKELY','Manipulation unlikely',NULL,1,'positive','At or below -1.78: the profile of companies that did not manipulate earnings.',1),
  ('BENEISH_M','LIKELY','Possible manipulator',-1.78,0,'negative','Above -1.78: the profile of companies later found to have manipulated earnings. Review the accounts; this is not evidence.',2);
-- @@
INSERT INTO score_profiles (code, label, description, model_code, is_default, sort_order) VALUES
  ('NON_MANUFACTURER','Non-manufacturer','Services, trading, software and other non-manufacturing companies, and companies in emerging markets: read against Altman Z″, which leaves out asset turnover.','ALTMAN_Z_DOUBLE_PRIME',1,1),
  ('MANUFACTURER','Private manufacturer','Manufacturing companies whose shares are not traded: read against Altman Z′, which uses book equity and keeps asset turnover.','ALTMAN_Z_PRIME',0,2);
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('analysis_score_years','5','Twelve-month periods the analysis scores look back over for compound growth (at least 2)');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('score_models','FORMULA','Analysis score models','Altman, Piotroski, Beneish and earnings-quality models: intercepts, applicability and literature sources.','EDIT','family,method',14),
  ('score_components','FORMULA','Analysis score components','Each score''s components and published coefficients. The engine holds the formula named by the key.','EDIT','component_key',15),
  ('score_zones','FORMULA','Analysis score zones','Published cut-offs that place a score in a zone.','FULL','',16),
  ('score_profiles','FORMULA','Analysis score profiles','Company profiles and the Altman variant each is read against.','FULL','',17);
