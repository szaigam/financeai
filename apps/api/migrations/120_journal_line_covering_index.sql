-- 120_journal_line_covering_index.sql
-- Every report sums journal lines by account for a range (ledger/balances.ts). The lines were reached through
-- uq_line (journal_id, line_no) and each one then read from the table for its account and amounts: on the 100,000-line
-- benchmark (apps/api/test/perf/ledger-scale.ts) the trial balance took 3.4 s and the overview 12.6 s. This index holds
-- everything that query reads from a line, so the sums are answered from the index alone. It changes no result.
CREATE INDEX idx_line_journal_cover ON journal_lines (journal_id, account_id, base_debit, base_credit);
