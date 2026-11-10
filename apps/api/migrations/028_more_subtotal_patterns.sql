-- More lines an uploaded statement shows that are not amounts to post: subtotals of revenue and profit that would count a
-- figure twice, and settings such as a version number or a translation rate that summary sheets carry beside the figures.

INSERT IGNORE INTO statement_total_patterns (pattern) VALUES
  ('net operating revenue'),('net revenue'),('net revenues'),('operating income'),('operating loss'),('ebitda'),('profit after tax'),
  ('dataset version'),('fx translation rate'),('fx rate'),('exchange rate'),('translation rate');
