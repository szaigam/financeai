-- Fraud and anomaly detection: Benford tests on posted amounts and scored review rules over posted journals.
-- Every rule and parameter is data. A flag is an indicator for review, never a finding of wrongdoing.
CREATE TABLE anomaly_rules (
  code VARCHAR(24) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(400) NOT NULL,
  -- Points a journal scores when the rule applies to it, once however many lines trigger it.
  weight INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE anomaly_rule_params (
  rule_code VARCHAR(24) NOT NULL,
  param_key VARCHAR(32) NOT NULL,
  value VARCHAR(64) NOT NULL,
  description VARCHAR(200) NOT NULL,
  PRIMARY KEY (rule_code, param_key),
  CONSTRAINT fk_anomaly_param_rule FOREIGN KEY (rule_code) REFERENCES anomaly_rules (code)
) ENGINE=InnoDB;
-- @@
INSERT INTO anomaly_rules (code, name, description, weight, sort_order) VALUES
('WEEKEND','Dated on a non-working day','The journal date falls on a day the parameters list as a weekend.',15,1),
('OUTSIDE_PERIOD','Outside its period','The journal is dated outside its accounting period, or was posted more days after the period ended than allowed.',10,2),
('ROUND_AMOUNT','Round amount','A line is an exact multiple of a round figure and at least a minimum size.',10,3),
('BELOW_THRESHOLD','Just below an approval threshold','The journal total falls within a band just under an approval threshold set for the organisation.',25,4),
('SAME_USER','No independent approval','The journal was posted with no approver, or approved by the person who prepared or submitted it.',25,5),
('RARE_ACCOUNT','Manual entry to a rarely used account','A manual journal posts to an account with few posted lines in the period before it.',15,6),
('LARGE_VS_HISTORY','Large against the account''s history','A line exceeds the mean of the account''s earlier amounts by more than a number of sample standard deviations.',25,7),
('PERIOD_END','Period-end clustering','The journal is dated in the last days of a period in which an unusually high share of journals fall.',10,8);
-- @@
INSERT INTO anomaly_rule_params (rule_code, param_key, value, description) VALUES
('WEEKEND','weekend_days','6,7','ISO weekdays treated as non-working, 1 Monday to 7 Sunday'),
('OUTSIDE_PERIOD','days_after_period_end','10','Days after the period end within which posting is normal close activity'),
('ROUND_AMOUNT','multiple','1000','Round figure a line amount must be an exact multiple of'),
('ROUND_AMOUNT','min_amount','10000','Smallest line amount tested, in functional currency'),
('BELOW_THRESHOLD','band_percent','10','Width of the band under each approval threshold, in percent of the threshold'),
('SAME_USER','exempt_sources','REVERSAL','Journal sources not tested, comma separated'),
('RARE_ACCOUNT','sources','MANUAL','Journal sources tested, comma separated'),
('RARE_ACCOUNT','lookback_days','365','Days before the journal date counted as the account''s history'),
('RARE_ACCOUNT','min_prior_lines','3','An account with fewer earlier posted lines than this is rarely used'),
('LARGE_VS_HISTORY','std_devs','3','Sample standard deviations above the mean that count as unusually large'),
('LARGE_VS_HISTORY','lookback_days','365','Days before the journal date counted as the account''s history'),
('LARGE_VS_HISTORY','min_history','5','Fewest earlier amounts on the account needed to judge'),
('PERIOD_END','days_before_end','3','Final days of a period counted as period end'),
('PERIOD_END','max_share_percent','25','Share of a period''s journals in its final days above which they are flagged'),
('PERIOD_END','min_journals','5','Fewest journals a period needs before it is judged');
-- @@
-- Benford tests and Nigrini's mean absolute deviation conformity bands (Forensic Analytics, 2nd ed., 2020, table 5.3).
CREATE TABLE benford_tests (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  digits INT NOT NULL,
  -- Chi-square critical value at 5% for the test's degrees of freedom (8 and 89).
  chi_square_critical DECIMAL(10,4) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_benford_digits CHECK (digits IN (1,2))
) ENGINE=InnoDB;
-- @@
CREATE TABLE benford_bands (
  test_code VARCHAR(16) NOT NULL,
  code VARCHAR(16) NOT NULL,
  label VARCHAR(64) NOT NULL,
  -- The band holds a MAD up to and including this value; NULL is the open last band.
  max_mad DECIMAL(10,6) NULL,
  sort_order INT NOT NULL,
  PRIMARY KEY (test_code, code),
  CONSTRAINT fk_benford_band_test FOREIGN KEY (test_code) REFERENCES benford_tests (code)
) ENGINE=InnoDB;
-- @@
INSERT INTO benford_tests (code, label, digits, chi_square_critical, sort_order) VALUES
('FIRST','First digit',1,15.5073,1),('FIRST_TWO','First two digits',2,112.0220,2);
-- @@
INSERT INTO benford_bands (test_code, code, label, max_mad, sort_order) VALUES
('FIRST','CLOSE','Close conformity',0.006,1),('FIRST','ACCEPTABLE','Acceptable conformity',0.012,2),
('FIRST','MARGINAL','Marginally acceptable conformity',0.015,3),('FIRST','NONCONFORMITY','Nonconformity',NULL,4),
('FIRST_TWO','CLOSE','Close conformity',0.0012,1),('FIRST_TWO','ACCEPTABLE','Acceptable conformity',0.0018,2),
('FIRST_TWO','MARGINAL','Marginally acceptable conformity',0.0022,3),('FIRST_TWO','NONCONFORMITY','Nonconformity',NULL,4);
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
('benford_min_amount','10','Smallest absolute line amount, in functional currency, included in the Benford tests'),
('benford_min_records','300','Fewest amounts a Benford test needs before it states a conformity conclusion'),
('benford_z_critical','1.96','Z-statistic above which a digit''s deviation from Benford is marked significant (5%, two-tailed)');
-- @@
CREATE TABLE anomaly_review_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  -- A closed review no longer counts as open; a status that needs a note cannot be set without one.
  is_closed BOOLEAN NOT NULL,
  requires_note BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO anomaly_review_statuses (code, label, is_closed, requires_note, sort_order) VALUES
('OPEN','Open',0,0,1),('INVESTIGATING','Investigating',0,0,2),('CLEARED','Cleared',1,1,3),('ESCALATED','Escalated',0,1,4);
-- @@
CREATE TABLE anomaly_reviews (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  journal_id CHAR(36) NOT NULL,
  -- The rules the journal was flagged by when last reviewed; a rule flagging it later reopens the review.
  rule_codes VARCHAR(255) NOT NULL,
  status_code VARCHAR(16) NOT NULL,
  note VARCHAR(1000) NULL,
  reviewed_by CHAR(36) NOT NULL,
  reviewed_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_anomaly_review_journal (journal_id),
  KEY idx_anomaly_review_entity (tenant_id, entity_id),
  CONSTRAINT fk_anomaly_review_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_anomaly_review_entity FOREIGN KEY (entity_id) REFERENCES legal_entities (id),
  CONSTRAINT fk_anomaly_review_journal FOREIGN KEY (journal_id) REFERENCES journals (id),
  CONSTRAINT fk_anomaly_review_status FOREIGN KEY (status_code) REFERENCES anomaly_review_statuses (code),
  CONSTRAINT fk_anomaly_review_user FOREIGN KEY (reviewed_by) REFERENCES users (id)
) ENGINE=InnoDB;
-- @@
INSERT INTO modules (code, parent_code, label, icon, route, permission_code, sort_order) VALUES
  ('anomalies','risk','Fraud & Anomaly Detection','ShieldCheck','/risk-compliance/anomalies','risk.read',9);
-- @@
-- Plans that already include the risk pages include this one.
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'anomalies' FROM plan_modules WHERE module_code = 'financial-risk';
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/anomalies','anomalies');
