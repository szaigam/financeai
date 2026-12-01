-- 113_consistent_balance_direction.sql
-- One metric read in opposite directions on different pages: the payables balance coloured a rise red on Accounts
-- Payable and green on the Accounting overview, and a rise in receivables was green everywhere although it ties up cash
-- (the overview's observations, migration 112, already read it as a warning). A metric now reads the same way on every
-- page: a rise in receivables or payables balances is unfavourable (cash tied up; suppliers stretched).
UPDATE module_metrics SET lower_is_better = 1 WHERE metric_key IN ('receivables_balance', 'payables_balance');
