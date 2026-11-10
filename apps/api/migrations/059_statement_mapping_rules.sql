-- Statement total patterns and line rules for comprehensive automated financial statement mapping
INSERT IGNORE INTO statement_total_patterns (pattern) VALUES
  ('earnings per share'),
  ('eps'),
  ('shares'),
  ('share count'),
  ('gross profit margin'),
  ('operating profit margin'),
  ('profit margin'),
  ('margin'),
  ('as a % of'),
  ('as a % profit'),
  ('% of revenue'),
  ('% profit'),
  ('does assets = liabilities')
-- @@
INSERT IGNORE INTO statement_line_rules (phrase, subtype_code, priority) VALUES
  ('cost of good', 'COGS', 20),
  ('c.o.g.s', 'COGS', 20),
  ('cogs', 'COGS', 20),
  ('research and development', 'OPEX', 30),
  ('r&d', 'OPEX', 30),
  ('r and d', 'OPEX', 30),
  ('building', 'NON_CURRENT_ASSET', 40),
  ('land', 'NON_CURRENT_ASSET', 40),
  ('machine', 'NON_CURRENT_ASSET', 40),
  ('machinery', 'NON_CURRENT_ASSET', 40),
  ('common share', 'EQUITY', 20),
  ('common stock', 'EQUITY', 20),
  ('ordinary share', 'EQUITY', 20),
  ('taxes', 'TAX', 20)
