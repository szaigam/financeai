-- Found loading Coca-Cola's 10-K: two lines shown in 2022 were merged into other lines in later statements, so their
-- later columns were blank and the ledger kept the 2022 balances; total assets came out 1,136 million too high while
-- every check passed, because V2 compares only the figures the statement states. V18 compares what will be posted.
INSERT INTO statement_checks (code, name, description, severity, is_implemented, resolution, sort_order) VALUES
('V18','Posted balance sheet','Total assets after posting, including balances kept from earlier periods, equal the stated total assets.','CRITICAL',1,
 'State 0 for a line the statement no longer shows, or map it as the statement now presents it.',18);
