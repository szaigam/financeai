-- 099_trial_balance_wording.sql
-- Taxes a company has paid or can recover are assets, ahead of the general "gst" and "tds" wording, which reads as a
-- liability. A "Fiscal period" column names the financial year a row belongs to; the period end comes from a
-- "Period end" column beside it when there is one. Additive only.
INSERT IGNORE INTO statement_line_rules (phrase, subtype_code, control_role, priority) VALUES
  ('input tax credit', 'OTHER_CURRENT_ASSET', NULL, 5), ('input credit', 'OTHER_CURRENT_ASSET', NULL, 5), ('itc', 'OTHER_CURRENT_ASSET', NULL, 5),
  ('gst receivable', 'OTHER_CURRENT_ASSET', NULL, 5), ('gst input', 'OTHER_CURRENT_ASSET', NULL, 5), ('tds receivable', 'OTHER_CURRENT_ASSET', NULL, 5),
  ('advance tax', 'OTHER_CURRENT_ASSET', NULL, 5), ('tax recoverable', 'OTHER_CURRENT_ASSET', NULL, 5), ('tax refund', 'OTHER_CURRENT_ASSET', NULL, 5);
-- @@
UPDATE import_column_aliases SET role_code = 'FINANCIAL_YEAR' WHERE phrase = 'fiscal period';
