-- Wrong auto-map choices found loading Coca-Cola's and Walmart's 10-K statements. Rules match a phrase inside the line
-- name, most important first, so the narrower phrase must come before "payable" and "borrowing":
-- "Loans and notes payable" became a trade payable; "Current maturities of long-term debt", "Short-term borrowings" and
-- "Long-term debt due within one year" became long-term debt; "Other noncurrent liabilities" (no hyphen) became current.
INSERT INTO statement_line_rules (phrase, subtype_code, priority) VALUES
  ('loans and notes payable', 'SHORT_TERM_DEBT', 5),
  ('notes payable', 'SHORT_TERM_DEBT', 20),
  ('current maturities', 'SHORT_TERM_DEBT', 5),
  ('debt due within one year', 'SHORT_TERM_DEBT', 5),
  ('short term borrowing', 'SHORT_TERM_DEBT', 5),
  ('commercial paper', 'SHORT_TERM_DEBT', 10),
  ('noncurrent liabilit', 'OTHER_NON_CURRENT_LIABILITY', 30),
  ('long term liabilit', 'OTHER_NON_CURRENT_LIABILITY', 30)
ON DUPLICATE KEY UPDATE subtype_code = VALUES(subtype_code), priority = VALUES(priority);
-- @@
-- "Consolidated net income" is the result line of a group with minority shareholders.
INSERT INTO statement_line_meanings (kind_code, pattern, meaning, sign_rule) VALUES
  ('INCOME','consolidated net income%','NET_PROFIT','AS_STATED'),
  ('CASH_FLOW','consolidated net income%','NET_PROFIT','AS_STATED')
ON DUPLICATE KEY UPDATE meaning = VALUES(meaning);
