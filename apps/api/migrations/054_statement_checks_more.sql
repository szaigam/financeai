-- What a statement line means, read from its wording, for the validation checks: totals, profit lines, cash flow section
-- totals, opening and closing cash, retained earnings and dividends. Kept apart from the subtotal wording, because a line
-- such as "Retained earnings" has a meaning but is still an account to post. A pattern is the whole line name, with %
-- standing for any text; the longest pattern (by its letters) decides, except that OTHER marks wording that resembles a
-- meaning but is not one, and wins whenever it matches. Sign rules: AS_STATED takes the sign written; REDUCTION reads a
-- positive figure as a decrease ("net loss", "cash used in"); MAGNITUDE takes the size only (dividends).
CREATE TABLE statement_line_meanings (
  kind_code VARCHAR(16) NOT NULL,
  pattern VARCHAR(96) NOT NULL,
  meaning VARCHAR(32) NOT NULL,
  sign_rule VARCHAR(12) NOT NULL DEFAULT 'AS_STATED',
  PRIMARY KEY (kind_code, pattern),
  CONSTRAINT fk_line_meaning_kind FOREIGN KEY (kind_code) REFERENCES statement_kinds(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO statement_line_meanings (kind_code, pattern, meaning, sign_rule) VALUES
  ('INCOME','net profit%','NET_PROFIT','AS_STATED'),('INCOME','net income%','NET_PROFIT','AS_STATED'),('INCOME','net earnings%','NET_PROFIT','AS_STATED'),
  ('INCOME','profit after tax%','NET_PROFIT','AS_STATED'),('INCOME','profit for%','NET_PROFIT','AS_STATED'),('INCOME','profit/(loss) for%','NET_PROFIT','AS_STATED'),
  ('INCOME','profit/(loss) after tax%','NET_PROFIT','AS_STATED'),('INCOME','net loss%','NET_PROFIT','REDUCTION'),('INCOME','loss for%','NET_PROFIT','REDUCTION'),
  ('INCOME','profit before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('INCOME','profit before income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','profit/(loss) before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('INCOME','net profit before tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','net income before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('INCOME','income before income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','income before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('INCOME','earnings before income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('INCOME','earnings before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('INCOME','loss before tax%','PROFIT_BEFORE_TAX','REDUCTION'),
  ('INCOME','%attributable to owners%','PROFIT_TO_OWNERS','AS_STATED'),('INCOME','%attributable to equity holders%','PROFIT_TO_OWNERS','AS_STATED'),
  ('INCOME','owners of the%','PROFIT_TO_OWNERS','AS_STATED'),('INCOME','equity holders of the%','PROFIT_TO_OWNERS','AS_STATED'),
  ('INCOME','dividends paid%','DIVIDENDS','MAGNITUDE'),('INCOME','dividends declared%','DIVIDENDS','MAGNITUDE'),('INCOME','dividends proposed%','DIVIDENDS','MAGNITUDE'),
  ('INCOME','proposed dividend%','DIVIDENDS','MAGNITUDE'),('INCOME','interim dividend%','DIVIDENDS','MAGNITUDE'),('INCOME','final dividend%','DIVIDENDS','MAGNITUDE'),
  ('INCOME','equity dividends%','DIVIDENDS','MAGNITUDE'),
  ('INCOME','%non-controlling interest%','OTHER','AS_STATED'),('INCOME','%minority interest%','OTHER','AS_STATED'),
  ('INCOME','%discontinued operation%','OTHER','AS_STATED'),('INCOME','%continuing operation%','OTHER','AS_STATED'),
  ('BALANCE','total assets%','TOTAL_ASSETS','AS_STATED'),('BALANCE','total assets less%','OTHER','AS_STATED'),('BALANCE','%held for sale%','OTHER','AS_STATED'),
  ('BALANCE','total equity and liabilities%','TOTAL_CLAIMS','AS_STATED'),('BALANCE','total liabilities and equity%','TOTAL_CLAIMS','AS_STATED'),
  ('BALANCE','total equity & liabilities%','TOTAL_CLAIMS','AS_STATED'),('BALANCE','total liabilities & equity%','TOTAL_CLAIMS','AS_STATED'),
  ('BALANCE','retained earnings%','RETAINED_EARNINGS','AS_STATED'),('BALANCE','retained profit%','RETAINED_EARNINGS','AS_STATED'),
  ('BALANCE','accumulated profit%','RETAINED_EARNINGS','AS_STATED'),('BALANCE','profit and loss account%','RETAINED_EARNINGS','AS_STATED'),
  ('BALANCE','surplus in the statement of profit and loss%','RETAINED_EARNINGS','AS_STATED'),('BALANCE','surplus in statement of profit and loss%','RETAINED_EARNINGS','AS_STATED'),
  ('BALANCE','accumulated deficit%','RETAINED_EARNINGS','REDUCTION'),('BALANCE','accumulated losses%','RETAINED_EARNINGS','REDUCTION'),
  ('CASH_FLOW','net cash%operating activities%','OPERATING_CASH','AS_STATED'),('CASH_FLOW','net cash%operations%','OPERATING_CASH','AS_STATED'),
  ('CASH_FLOW','net cash used in operating activities%','OPERATING_CASH','REDUCTION'),('CASH_FLOW','net cash outflow%operating activities%','OPERATING_CASH','REDUCTION'),
  ('CASH_FLOW','net cash used in operations%','OPERATING_CASH','REDUCTION'),
  ('CASH_FLOW','net cash%investing activities%','INVESTING_CASH','AS_STATED'),('CASH_FLOW','net cash used in investing activities%','INVESTING_CASH','REDUCTION'),
  ('CASH_FLOW','net cash used for investing activities%','INVESTING_CASH','REDUCTION'),('CASH_FLOW','net cash outflow%investing activities%','INVESTING_CASH','REDUCTION'),
  ('CASH_FLOW','net cash%financing activities%','FINANCING_CASH','AS_STATED'),('CASH_FLOW','net cash used in financing activities%','FINANCING_CASH','REDUCTION'),
  ('CASH_FLOW','net cash used for financing activities%','FINANCING_CASH','REDUCTION'),('CASH_FLOW','net cash outflow%financing activities%','FINANCING_CASH','REDUCTION'),
  ('CASH_FLOW','effect of exchange rate%','FX_ON_CASH','AS_STATED'),('CASH_FLOW','effects of exchange rate%','FX_ON_CASH','AS_STATED'),
  ('CASH_FLOW','effect of foreign exchange%','FX_ON_CASH','AS_STATED'),('CASH_FLOW','effect of movements in exchange rates%','FX_ON_CASH','AS_STATED'),
  ('CASH_FLOW','exchange differences on cash%','FX_ON_CASH','AS_STATED'),
  ('CASH_FLOW','opening cash%','OPENING_CASH','AS_STATED'),('CASH_FLOW','cash%at beginning%','OPENING_CASH','AS_STATED'),('CASH_FLOW','cash%at the beginning%','OPENING_CASH','AS_STATED'),
  ('CASH_FLOW','cash%at start%','OPENING_CASH','AS_STATED'),('CASH_FLOW','cash%at the start%','OPENING_CASH','AS_STATED'),('CASH_FLOW','cash%, beginning%','OPENING_CASH','AS_STATED'),
  ('CASH_FLOW','closing cash%','CLOSING_CASH','AS_STATED'),('CASH_FLOW','cash%at end%','CLOSING_CASH','AS_STATED'),('CASH_FLOW','cash%at the end%','CLOSING_CASH','AS_STATED'),
  ('CASH_FLOW','cash%, end of%','CLOSING_CASH','AS_STATED'),
  ('CASH_FLOW','net profit%','NET_PROFIT','AS_STATED'),('CASH_FLOW','net income%','NET_PROFIT','AS_STATED'),('CASH_FLOW','profit for%','NET_PROFIT','AS_STATED'),
  ('CASH_FLOW','profit after tax%','NET_PROFIT','AS_STATED'),('CASH_FLOW','profit/(loss) for%','NET_PROFIT','AS_STATED'),('CASH_FLOW','net loss%','NET_PROFIT','REDUCTION'),
  ('CASH_FLOW','loss for%','NET_PROFIT','REDUCTION'),
  ('CASH_FLOW','profit before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('CASH_FLOW','profit before income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('CASH_FLOW','profit/(loss) before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('CASH_FLOW','net profit before tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('CASH_FLOW','net income before tax%','PROFIT_BEFORE_TAX','AS_STATED'),('CASH_FLOW','income before income tax%','PROFIT_BEFORE_TAX','AS_STATED'),
  ('CASH_FLOW','loss before tax%','PROFIT_BEFORE_TAX','REDUCTION'),
  ('CASH_FLOW','dividends paid%','DIVIDENDS','MAGNITUDE'),('CASH_FLOW','dividend paid%','DIVIDENDS','MAGNITUDE'),('CASH_FLOW','equity dividends paid%','DIVIDENDS','MAGNITUDE'),
  ('CASH_FLOW','payment of dividend%','DIVIDENDS','MAGNITUDE'),
  ('CASH_FLOW','%non-controlling%','OTHER','AS_STATED'),('CASH_FLOW','%minority%','OTHER','AS_STATED'),('CASH_FLOW','%discontinued operation%','OTHER','AS_STATED');
-- @@
-- The meanings now live in statement_line_meanings; the subtotal wording goes back to saying only what is a subtotal.
ALTER TABLE statement_total_patterns DROP COLUMN meaning;
-- @@
INSERT IGNORE INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('statement_line_meanings','ACCOUNTING','Statement line meanings','Wording the upload checks read as totals, profit, opening cash, retained earnings or dividends.','FULL','',14);
-- @@
UPDATE statement_checks SET is_implemented = 1,
  resolution = 'Check the sign of each section total (outflows negative), and whether the net change in cash is stated before or after exchange differences.' WHERE code = 'V4';
-- @@
UPDATE statement_checks SET is_implemented = 1,
  description = 'Opening and closing cash in the cash flow equal cash on the previous and current balance sheets.',
  resolution = 'Map every cash and bank line on the balance sheet to a cash account; bank overdrafts netted in the cash flow can also explain a difference.' WHERE code = 'V6';
-- @@
UPDATE statement_checks SET is_implemented = 1,
  resolution = 'The cash flow should start from the same profit as the income statement; check for a restated year or a different profit line.' WHERE code = 'V7';
-- @@
UPDATE statement_checks SET is_implemented = 1,
  resolution = 'Look for dividends, transfers to reserves or other comprehensive income taken to retained earnings, and compare with the statement of changes in equity.' WHERE code = 'V8';
