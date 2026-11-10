-- The validation checks an uploaded set of statements must pass before it posts. Each says whether it runs today; a check
-- that needs figures the upload does not yet hold (notes, roll-forward schedules) is listed as not yet run, never as passed.
CREATE TABLE statement_checks (
  code VARCHAR(8) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(400) NOT NULL,
  -- CRITICAL failures stop the upload posting; HIGH and MEDIUM are shown for review.
  severity VARCHAR(12) NOT NULL,
  is_implemented BOOLEAN NOT NULL,
  resolution VARCHAR(400) NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO statement_checks (code, name, description, severity, is_implemented, resolution, sort_order) VALUES
('V1','Arithmetic integrity','A trial balance''s debits equal its credits.','HIGH',1,'Map every trial balance line, or correct the file so debits equal credits.',1),
('V2','Balance sheet equation','Assets equal liabilities plus equity for each balance sheet date.','CRITICAL',1,'Map every balance sheet line once, including retained earnings, and check the signs of contra lines.',2),
('V3','Income statement chain','Profit from the mapped lines equals the statement''s own net profit line.','CRITICAL',1,'Look for an income line mapped twice or a line left out, and for expenses entered with the wrong sign.',3),
('V4','Cash flow arithmetic','Operating, investing and financing cash flows add to the net change in cash.','HIGH',0,NULL,4),
('V5','Cash flow to balance sheet cash','The net change in cash equals the change in balance sheet cash.','HIGH',1,'Check that every cash and bank line on the balance sheet is mapped to a cash account.',5),
('V6','Opening cash to previous balance sheet','Opening cash in the cash flow equals closing cash on the previous balance sheet.','HIGH',0,NULL,6),
('V7','Cash flow to income statement','Profit in the cash flow statement equals the income statement profit.','HIGH',0,NULL,7),
('V8','Retained earnings roll-forward','Opening retained earnings plus profit less dividends equals closing retained earnings.','HIGH',0,NULL,8),
('V9','Comparative consistency','Each period is stated once in each statement, so no figure is counted twice.','CRITICAL',1,'Give each column its own period end, or remove the repeated column or file.',9),
('V10','Working capital tie','Working capital movements in the cash flow agree to the balance sheet.','MEDIUM',0,NULL,10),
('V11','PPE roll-forward','Opening fixed assets plus additions less depreciation and disposals equals closing.','MEDIUM',0,NULL,11),
('V12','Debt roll-forward','Opening debt plus drawings less repayments equals closing debt.','MEDIUM',0,NULL,12),
('V13','Tax tie','Tax charge, tax paid and tax balances agree.','MEDIUM',0,NULL,13),
('V14','Interest tie','Interest expense agrees with debt balances and interest paid.','MEDIUM',0,NULL,14),
('V15','EPS check','Earnings per share equals profit over weighted shares.','MEDIUM',0,NULL,15),
('V16','Scale and currency consistency','No line changes by a thousand times or more between periods, a sign of mixed units.','HIGH',1,'Check that every file uses the same units (such as thousands or lakhs) and currency.',16),
('V17','Entity identity','Every file belongs to the company chosen for the upload.','CRITICAL',0,NULL,17);
-- @@
-- Which total lines state the period's result, so V3 can compare the mapped lines with it. A loss line is stated as a positive loss.
ALTER TABLE statement_total_patterns ADD COLUMN meaning VARCHAR(16) NULL;
-- @@
UPDATE statement_total_patterns SET meaning = 'NET_PROFIT' WHERE pattern IN ('net profit','net income','profit after tax','profit for');
-- @@
UPDATE statement_total_patterns SET meaning = 'NET_LOSS' WHERE pattern = 'net loss';
-- @@
INSERT INTO statement_total_patterns (pattern, meaning) VALUES
  ('total assets','TOTAL_ASSETS'),('total equity and liabilities','TOTAL_CLAIMS'),('total liabilities and equity','TOTAL_CLAIMS'),
  ('total equity & liabilities','TOTAL_CLAIMS'),('total liabilities & equity','TOTAL_CLAIMS')
ON DUPLICATE KEY UPDATE meaning = VALUES(meaning);
