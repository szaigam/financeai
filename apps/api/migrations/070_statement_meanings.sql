-- Each meaning a statement line can have, and whether it is a total: a total line (profit before tax, total assets) is
-- checked against, never posted, so the auto-map leaves it unposted. Found loading Apple Inc.'s 10-K, where
-- "Income before provision for income taxes" became a tax account and "Other non-current liabilities" a current one.
CREATE TABLE statement_meanings (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  is_total BOOLEAN NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO statement_meanings (code, label, is_total) VALUES
('NET_PROFIT','Profit for the period',1),('PROFIT_BEFORE_TAX','Profit before tax',1),('PROFIT_TO_OWNERS','Profit attributable to owners',1),
('TOTAL_ASSETS','Total assets',1),('TOTAL_CLAIMS','Total equity and liabilities',1),
('OPERATING_CASH','Net cash from operating activities',1),('INVESTING_CASH','Net cash from investing activities',1),
('FINANCING_CASH','Net cash from financing activities',1),('OPENING_CASH','Opening cash',1),('CLOSING_CASH','Closing cash',1),
('FX_ON_CASH','Exchange differences on cash',0),('RETAINED_EARNINGS','Retained earnings',0),('DIVIDENDS','Dividends',0),
('OTHER','Resembles a meaning but is not one',0);
-- @@
ALTER TABLE statement_line_meanings ADD CONSTRAINT fk_line_meaning_meaning FOREIGN KEY (meaning) REFERENCES statement_meanings (code);
-- @@
INSERT INTO statement_line_meanings (kind_code, pattern, meaning, sign_rule) VALUES
  ('INCOME','%before provision for income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','%before provision for taxes%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','%before income taxes%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('CASH_FLOW','%before provision for income tax%','PROFIT_BEFORE_TAX','AS_STATED');
-- @@
-- "Non-current liabilities" contains "current liabilities"; the longer phrase must be tried first.
INSERT INTO statement_line_rules (phrase, subtype_code, priority)
SELECT 'non current liabilit', 'OTHER_NON_CURRENT_LIABILITY', 30 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM statement_line_rules WHERE phrase = 'non current liabilit');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('statement_meanings','ACCOUNTING','Statement meanings','What a statement line can mean, and whether it is a total that is never posted.','EDIT','code',15);
