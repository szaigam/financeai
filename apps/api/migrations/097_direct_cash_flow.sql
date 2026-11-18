-- 097_direct_cash_flow.sql
-- Direct-method cash flow statement (audit finding A-14). Each posted journal that moves a cash account is read line by
-- line: in a balanced journal, the cash effect of each non-cash line is minus its own debit less credit, so the lines add
-- up exactly to the cash movement with no allocation or rounding. The account's cash-flow tag decides the activity
-- (operating, investing, financing); its subtype decides the line within it, held here as data. Transfers between cash
-- accounts have no other lines and drop out. Forward-only.
CREATE TABLE IF NOT EXISTS direct_cash_flow_lines (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  activity VARCHAR(16) NOT NULL,
  label VARCHAR(96) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_dcf_activity CHECK (activity IN ('OPERATING', 'INVESTING', 'FINANCING', 'NON_CASH'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE IF NOT EXISTS direct_cash_flow_map (
  activity VARCHAR(16) NOT NULL,
  subtype_code VARCHAR(32) NOT NULL,
  line_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (activity, subtype_code),
  CONSTRAINT fk_dcf_map_subtype FOREIGN KEY (subtype_code) REFERENCES account_subtypes (code),
  CONSTRAINT fk_dcf_map_line FOREIGN KEY (line_code) REFERENCES direct_cash_flow_lines (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO direct_cash_flow_lines (code, activity, label, sort_order) VALUES
  ('CUSTOMERS', 'OPERATING', 'Cash received from customers', 1),
  ('OTHER_RECEIPTS', 'OPERATING', 'Other operating receipts', 2),
  ('SUPPLIERS_EMPLOYEES', 'OPERATING', 'Cash paid to suppliers and employees', 3),
  ('INTEREST', 'OPERATING', 'Interest paid', 4),
  ('TAX', 'OPERATING', 'Income taxes paid', 5),
  ('OTHER_OPERATING', 'OPERATING', 'Other operating cash flows', 6),
  ('NON_CURRENT_ASSETS', 'INVESTING', 'Purchase and sale of non-current assets', 10),
  ('INVESTMENTS', 'INVESTING', 'Purchase and sale of investments', 11),
  ('OTHER_INVESTING', 'INVESTING', 'Other investing cash flows', 12),
  ('BORROWINGS', 'FINANCING', 'Borrowings raised and repaid', 20),
  ('EQUITY', 'FINANCING', 'Equity issued, bought back and dividends paid', 21),
  ('OTHER_FINANCING', 'FINANCING', 'Other financing cash flows', 22),
  ('NON_CASH', 'NON_CASH', 'Non-cash items within cash journals', 30);
-- @@
INSERT IGNORE INTO direct_cash_flow_map (activity, subtype_code, line_code) VALUES
  ('OPERATING', 'REVENUE', 'CUSTOMERS'), ('OPERATING', 'RECEIVABLES', 'CUSTOMERS'),
  ('OPERATING', 'OTHER_INCOME', 'OTHER_RECEIPTS'),
  ('OPERATING', 'COGS', 'SUPPLIERS_EMPLOYEES'), ('OPERATING', 'OPEX', 'SUPPLIERS_EMPLOYEES'),
  ('OPERATING', 'INVENTORY', 'SUPPLIERS_EMPLOYEES'), ('OPERATING', 'PAYABLES', 'SUPPLIERS_EMPLOYEES'),
  ('OPERATING', 'FINANCE_COST', 'INTEREST'), ('OPERATING', 'TAX', 'TAX'),
  ('INVESTING', 'NON_CURRENT_ASSET', 'NON_CURRENT_ASSETS'), ('INVESTING', 'SHORT_TERM_INVESTMENT', 'INVESTMENTS'),
  ('FINANCING', 'LONG_TERM_DEBT', 'BORROWINGS'), ('FINANCING', 'SHORT_TERM_DEBT', 'BORROWINGS'), ('FINANCING', 'EQUITY', 'EQUITY');
