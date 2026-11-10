-- The overview's financial health score. Each component scores its full weight at or beyond its good threshold, nothing at
-- or beyond its weak one, and a straight-line share between. These thresholds are general analyst rules of thumb, not a
-- credit rating; a platform operator can change them, and the overview shows every component behind the score.

CREATE TABLE health_score_components (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  metric VARCHAR(32) NOT NULL,
  good_threshold DECIMAL(12,4) NOT NULL,
  weak_threshold DECIMAL(12,4) NOT NULL,
  higher_is_better TINYINT(1) NOT NULL,
  weight DECIMAL(6,2) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL,
  CONSTRAINT chk_health_metric CHECK (metric IN ('current_ratio','quick_ratio','net_margin','gross_margin','ebitda_margin','debt_to_equity','interest_cover','ocf_margin')),
  CONSTRAINT chk_health_weight CHECK (weight > 0),
  CONSTRAINT chk_health_thresholds CHECK (good_threshold <> weak_threshold)
) ENGINE=InnoDB;
-- @@
INSERT INTO health_score_components (code, label, metric, good_threshold, weak_threshold, higher_is_better, weight, sort_order) VALUES
  ('LIQUIDITY','Current ratio','current_ratio',1.5,1.0,1,20,1),
  ('QUICK','Quick ratio','quick_ratio',1.0,0.5,1,15,2),
  ('PROFITABILITY','Net margin (%)','net_margin',10,0,1,20,3),
  ('LEVERAGE','Debt to equity','debt_to_equity',0.5,2.0,0,15,4),
  ('INTEREST','Interest cover','interest_cover',5,1.5,1,15,5),
  ('CASH','Operating cash margin (%)','ocf_margin',10,0,1,15,6);
-- @@
CREATE TABLE health_score_bands (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  min_score DECIMAL(5,2) NOT NULL,
  tone VARCHAR(16) NOT NULL,
  CONSTRAINT chk_health_tone CHECK (tone IN ('positive','warning','negative'))
) ENGINE=InnoDB;
-- @@
INSERT INTO health_score_bands (code, label, min_score, tone) VALUES ('HEALTHY','Healthy',70,'positive'),('WATCH','Watch',40,'warning'),('AT_RISK','At risk',0,'negative');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('health_score_components','FORMULA','Health score components','What the overview health score measures, the thresholds that score full and no points, and each weight. Rules of thumb, not a credit rating.','FULL','',12),
  ('health_score_bands','FORMULA','Health score bands','The score at which the overview calls a company healthy, to watch, or at risk.','FULL','',13);
