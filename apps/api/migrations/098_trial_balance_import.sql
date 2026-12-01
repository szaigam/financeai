-- 098_trial_balance_import.sql
-- Trial balance import: which heading names which column, what an "Account type" in a file means, and what an upload read.
-- Everything a person may want to extend (a new heading, a new account type wording) is data here, not code. Additive only.

-- What a trial balance column holds. A heading is matched to the role whose phrase it contains as whole words; the longest
-- phrase wins, so "Opening Debit" is an opening debit and not a closing one, and "Year Debit" is the year's movement.
CREATE TABLE IF NOT EXISTS import_column_roles (
  code VARCHAR(24) NOT NULL PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO import_column_roles (code, label, description, sort_order) VALUES
  ('ACCOUNT_CODE', 'Account code', 'The account number. Always read as text, so leading zeros stay and it is never an amount or a date.', 1),
  ('ACCOUNT_NAME', 'Account name', 'The account or ledger name.', 2),
  ('ACCOUNT_TYPE', 'Account type', 'Asset, liability, equity, income or expense as the file states it; helps classify new accounts.', 3),
  ('OPENING_DEBIT', 'Opening debit', 'Debit balance at the start of the period.', 4),
  ('OPENING_CREDIT', 'Opening credit', 'Credit balance at the start of the period.', 5),
  ('PERIOD_DEBIT', 'Period debit', 'Debits posted during the period (the movement).', 6),
  ('PERIOD_CREDIT', 'Period credit', 'Credits posted during the period (the movement).', 7),
  ('CLOSING_DEBIT', 'Closing debit', 'Debit balance at the end of the period.', 8),
  ('CLOSING_CREDIT', 'Closing credit', 'Credit balance at the end of the period.', 9),
  ('DEBIT', 'Debit', 'A debit column with no opening, movement or closing wording: the closing debit in a trial balance, the line debit in a ledger.', 10),
  ('CREDIT', 'Credit', 'A credit column with no opening, movement or closing wording.', 11),
  ('CLOSING_BALANCE', 'Closing balance (signed)', 'One balance column: debit positive, or marked Dr / Cr.', 12),
  ('PERIOD', 'Reporting period', 'The month or period end the row reports (Apr-2021, 31/03/2026).', 13),
  ('FINANCIAL_YEAR', 'Financial year', 'The financial year the row belongs to (FY2021-22).', 14),
  ('TRANSACTION_DATE', 'Transaction date', 'The date of a single posting. A sheet with one is a ledger listing, not a trial balance.', 15),
  ('JOURNAL_REF', 'Journal reference', 'The journal or voucher number of a posting.', 16),
  ('CURRENCY', 'Currency', 'The currency the row is stated in.', 17);
-- @@
CREATE TABLE IF NOT EXISTS import_column_aliases (
  phrase VARCHAR(64) NOT NULL PRIMARY KEY,
  role_code VARCHAR(24) NOT NULL,
  CONSTRAINT fk_import_alias_role FOREIGN KEY (role_code) REFERENCES import_column_roles (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO import_column_aliases (phrase, role_code) VALUES
  ('account code', 'ACCOUNT_CODE'), ('acct code', 'ACCOUNT_CODE'), ('a c code', 'ACCOUNT_CODE'), ('code', 'ACCOUNT_CODE'),
  ('account no', 'ACCOUNT_CODE'), ('account number', 'ACCOUNT_CODE'), ('acct no', 'ACCOUNT_CODE'), ('gl code', 'ACCOUNT_CODE'),
  ('ledger code', 'ACCOUNT_CODE'), ('gl account', 'ACCOUNT_CODE'), ('account id', 'ACCOUNT_CODE'),
  ('account name', 'ACCOUNT_NAME'), ('account', 'ACCOUNT_NAME'), ('acct name', 'ACCOUNT_NAME'), ('ledger name', 'ACCOUNT_NAME'),
  ('ledger', 'ACCOUNT_NAME'), ('particulars', 'ACCOUNT_NAME'), ('particular', 'ACCOUNT_NAME'), ('account head', 'ACCOUNT_NAME'),
  ('head of account', 'ACCOUNT_NAME'), ('name', 'ACCOUNT_NAME'), ('description', 'ACCOUNT_NAME'), ('account description', 'ACCOUNT_NAME'),
  ('account type', 'ACCOUNT_TYPE'), ('type', 'ACCOUNT_TYPE'), ('classification', 'ACCOUNT_TYPE'), ('account class', 'ACCOUNT_TYPE'),
  ('account group', 'ACCOUNT_TYPE'), ('group', 'ACCOUNT_TYPE'), ('nature', 'ACCOUNT_TYPE'), ('category', 'ACCOUNT_TYPE'),
  ('opening debit', 'OPENING_DEBIT'), ('opening dr', 'OPENING_DEBIT'), ('debit opening', 'OPENING_DEBIT'), ('opening balance debit', 'OPENING_DEBIT'),
  ('opening credit', 'OPENING_CREDIT'), ('opening cr', 'OPENING_CREDIT'), ('credit opening', 'OPENING_CREDIT'), ('opening balance credit', 'OPENING_CREDIT'),
  ('period debit', 'PERIOD_DEBIT'), ('year debit', 'PERIOD_DEBIT'), ('month debit', 'PERIOD_DEBIT'), ('movement debit', 'PERIOD_DEBIT'),
  ('debit movement', 'PERIOD_DEBIT'), ('transactions debit', 'PERIOD_DEBIT'), ('debit transactions', 'PERIOD_DEBIT'), ('during the period debit', 'PERIOD_DEBIT'),
  ('debit during', 'PERIOD_DEBIT'), ('ytd debit', 'PERIOD_DEBIT'), ('current period debit', 'PERIOD_DEBIT'), ('turnover debit', 'PERIOD_DEBIT'),
  ('period credit', 'PERIOD_CREDIT'), ('year credit', 'PERIOD_CREDIT'), ('month credit', 'PERIOD_CREDIT'), ('movement credit', 'PERIOD_CREDIT'),
  ('credit movement', 'PERIOD_CREDIT'), ('transactions credit', 'PERIOD_CREDIT'), ('credit transactions', 'PERIOD_CREDIT'), ('during the period credit', 'PERIOD_CREDIT'),
  ('credit during', 'PERIOD_CREDIT'), ('ytd credit', 'PERIOD_CREDIT'), ('current period credit', 'PERIOD_CREDIT'), ('turnover credit', 'PERIOD_CREDIT'),
  ('closing debit', 'CLOSING_DEBIT'), ('closing dr', 'CLOSING_DEBIT'), ('debit closing', 'CLOSING_DEBIT'), ('closing balance debit', 'CLOSING_DEBIT'),
  ('debit balance', 'CLOSING_DEBIT'), ('balance debit', 'CLOSING_DEBIT'), ('ending debit', 'CLOSING_DEBIT'),
  ('closing credit', 'CLOSING_CREDIT'), ('closing cr', 'CLOSING_CREDIT'), ('credit closing', 'CLOSING_CREDIT'), ('closing balance credit', 'CLOSING_CREDIT'),
  ('credit balance', 'CLOSING_CREDIT'), ('balance credit', 'CLOSING_CREDIT'), ('ending credit', 'CLOSING_CREDIT'),
  ('debit', 'DEBIT'), ('dr', 'DEBIT'), ('debit amount', 'DEBIT'), ('debits', 'DEBIT'),
  ('credit', 'CREDIT'), ('cr', 'CREDIT'), ('credit amount', 'CREDIT'), ('credits', 'CREDIT'),
  ('closing balance', 'CLOSING_BALANCE'), ('balance', 'CLOSING_BALANCE'), ('net balance', 'CLOSING_BALANCE'), ('ending balance', 'CLOSING_BALANCE'),
  ('month', 'PERIOD'), ('period', 'PERIOD'), ('period end', 'PERIOD'), ('period ending', 'PERIOD'), ('as of date', 'PERIOD'),
  ('as at date', 'PERIOD'), ('as at', 'PERIOD'), ('reporting date', 'PERIOD'), ('reporting period', 'PERIOD'), ('fiscal period', 'PERIOD'),
  ('month end', 'PERIOD'), ('tb date', 'PERIOD'),
  ('financial year', 'FINANCIAL_YEAR'), ('fiscal year', 'FINANCIAL_YEAR'), ('fy', 'FINANCIAL_YEAR'), ('year', 'FINANCIAL_YEAR'), ('accounting year', 'FINANCIAL_YEAR'),
  ('transaction date', 'TRANSACTION_DATE'), ('posting date', 'TRANSACTION_DATE'), ('voucher date', 'TRANSACTION_DATE'), ('entry date', 'TRANSACTION_DATE'),
  ('journal date', 'TRANSACTION_DATE'), ('date', 'TRANSACTION_DATE'), ('txn date', 'TRANSACTION_DATE'),
  ('journal id', 'JOURNAL_REF'), ('journal no', 'JOURNAL_REF'), ('journal number', 'JOURNAL_REF'), ('voucher no', 'JOURNAL_REF'),
  ('voucher number', 'JOURNAL_REF'), ('entry no', 'JOURNAL_REF'), ('journal ref', 'JOURNAL_REF'), ('voucher', 'JOURNAL_REF'),
  ('currency', 'CURRENCY'), ('ccy', 'CURRENCY'), ('curr', 'CURRENCY');
-- @@
-- What an account type written in a file means. A class narrows the kinds of account a line can be; the wording rules
-- (statement_line_rules) then pick the kind within it, so "Income Tax Payable" of type Liability is a tax liability and
-- never income tax expense, and a code alone never decides anything.
CREATE TABLE IF NOT EXISTS account_classes (
  code VARCHAR(16) NOT NULL PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  statement CHAR(2) NOT NULL,
  balance_side VARCHAR(6) NOT NULL,
  default_subtype VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_account_class_side CHECK (balance_side IN ('DEBIT', 'CREDIT')),
  CONSTRAINT fk_account_class_subtype FOREIGN KEY (default_subtype) REFERENCES account_subtypes (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO account_classes (code, label, statement, balance_side, default_subtype, sort_order) VALUES
  ('ASSET', 'Asset', 'BS', 'DEBIT', 'OTHER_CURRENT_ASSET', 1),
  ('CONTRA_ASSET', 'Contra asset', 'BS', 'CREDIT', 'NON_CURRENT_ASSET', 2),
  ('LIABILITY', 'Liability', 'BS', 'CREDIT', 'OTHER_CURRENT_LIABILITY', 3),
  ('EQUITY', 'Equity', 'BS', 'CREDIT', 'EQUITY', 4),
  ('INCOME', 'Income', 'PL', 'CREDIT', 'REVENUE', 5),
  ('EXPENSE', 'Expense', 'PL', 'DEBIT', 'OPEX', 6);
-- @@
CREATE TABLE IF NOT EXISTS account_class_subtypes (
  class_code VARCHAR(16) NOT NULL,
  subtype_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (class_code, subtype_code),
  CONSTRAINT fk_class_subtype_class FOREIGN KEY (class_code) REFERENCES account_classes (code),
  CONSTRAINT fk_class_subtype_subtype FOREIGN KEY (subtype_code) REFERENCES account_subtypes (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO account_class_subtypes (class_code, subtype_code) VALUES
  ('ASSET', 'CASH'), ('ASSET', 'SHORT_TERM_INVESTMENT'), ('ASSET', 'RECEIVABLES'), ('ASSET', 'INVENTORY'), ('ASSET', 'OTHER_CURRENT_ASSET'), ('ASSET', 'NON_CURRENT_ASSET'),
  ('CONTRA_ASSET', 'NON_CURRENT_ASSET'), ('CONTRA_ASSET', 'RECEIVABLES'), ('CONTRA_ASSET', 'INVENTORY'), ('CONTRA_ASSET', 'OTHER_CURRENT_ASSET'),
  ('LIABILITY', 'PAYABLES'), ('LIABILITY', 'OTHER_CURRENT_LIABILITY'), ('LIABILITY', 'SHORT_TERM_DEBT'), ('LIABILITY', 'LONG_TERM_DEBT'), ('LIABILITY', 'OTHER_NON_CURRENT_LIABILITY'),
  ('EQUITY', 'EQUITY'),
  ('INCOME', 'REVENUE'), ('INCOME', 'OTHER_INCOME'),
  ('EXPENSE', 'COGS'), ('EXPENSE', 'OPEX'), ('EXPENSE', 'DEPRECIATION'), ('EXPENSE', 'FINANCE_COST'), ('EXPENSE', 'TAX');
-- @@
CREATE TABLE IF NOT EXISTS account_class_aliases (
  phrase VARCHAR(64) NOT NULL PRIMARY KEY,
  class_code VARCHAR(16) NOT NULL,
  CONSTRAINT fk_class_alias_class FOREIGN KEY (class_code) REFERENCES account_classes (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO account_class_aliases (phrase, class_code) VALUES
  ('asset', 'ASSET'), ('assets', 'ASSET'), ('current asset', 'ASSET'), ('current assets', 'ASSET'), ('fixed asset', 'ASSET'), ('fixed assets', 'ASSET'),
  ('non current asset', 'ASSET'), ('non current assets', 'ASSET'), ('bank', 'ASSET'), ('cash', 'ASSET'), ('debtor', 'ASSET'), ('debtors', 'ASSET'),
  ('contra asset', 'CONTRA_ASSET'), ('contra assets', 'CONTRA_ASSET'), ('contra', 'CONTRA_ASSET'),
  ('liability', 'LIABILITY'), ('liabilities', 'LIABILITY'), ('current liability', 'LIABILITY'), ('current liabilities', 'LIABILITY'),
  ('non current liability', 'LIABILITY'), ('non current liabilities', 'LIABILITY'), ('loan', 'LIABILITY'), ('loans', 'LIABILITY'),
  ('creditor', 'LIABILITY'), ('creditors', 'LIABILITY'), ('duties and taxes', 'LIABILITY'), ('provisions', 'LIABILITY'),
  ('equity', 'EQUITY'), ('capital', 'EQUITY'), ('capital account', 'EQUITY'), ('reserves', 'EQUITY'), ('reserves and surplus', 'EQUITY'), ('shareholders funds', 'EQUITY'),
  ('income', 'INCOME'), ('revenue', 'INCOME'), ('sales', 'INCOME'), ('other income', 'INCOME'), ('direct income', 'INCOME'), ('indirect income', 'INCOME'), ('sales accounts', 'INCOME'),
  ('expense', 'EXPENSE'), ('expenses', 'EXPENSE'), ('expenditure', 'EXPENSE'), ('direct expense', 'EXPENSE'), ('direct expenses', 'EXPENSE'),
  ('indirect expense', 'EXPENSE'), ('indirect expenses', 'EXPENSE'), ('cost of sales', 'EXPENSE'), ('purchase accounts', 'EXPENSE'), ('purchases', 'EXPENSE');
-- @@
-- More wording for Indian books (Tally groups and common ledger names). Lower priority is tried first.
INSERT IGNORE INTO statement_line_rules (phrase, subtype_code, control_role, priority) VALUES
  ('purchases', 'COGS', NULL, 25), ('purchase', 'COGS', NULL, 26), ('freight inward', 'COGS', NULL, 20),
  ('gst', 'OTHER_CURRENT_LIABILITY', NULL, 35), ('cgst', 'OTHER_CURRENT_LIABILITY', NULL, 35), ('sgst', 'OTHER_CURRENT_LIABILITY', NULL, 35),
  ('igst', 'OTHER_CURRENT_LIABILITY', NULL, 35), ('tds', 'OTHER_CURRENT_LIABILITY', NULL, 35), ('duties and taxes', 'OTHER_CURRENT_LIABILITY', NULL, 35),
  ('cash credit', 'SHORT_TERM_DEBT', NULL, 15), ('bank od', 'SHORT_TERM_DEBT', NULL, 15),
  ('securities premium', 'EQUITY', NULL, 40), ('share premium', 'EQUITY', NULL, 40), ('surplus', 'EQUITY', NULL, 45),
  ('selling', 'OPEX', NULL, 60), ('commission', 'OPEX', NULL, 60), ('conveyance', 'OPEX', NULL, 60), ('telephone', 'OPEX', NULL, 60),
  ('printing', 'OPEX', NULL, 60), ('audit fee', 'OPEX', NULL, 60), ('power', 'OPEX', NULL, 60), ('electricity', 'OPEX', NULL, 60),
  ('general', 'OPEX', NULL, 70);
-- @@
-- A new account whose kind the file's own account type and the wording agree on is as sure as a matching name.
INSERT IGNORE INTO mapping_methods (code, label, description, confidence, needs_review, sort_order) VALUES
  ('TYPE_AND_WORDING', 'Account type and wording agree', 'No account matched; a new account was created of the kind both the file''s account type and the line''s wording name.', 'HIGH', 0, 5);
-- @@
-- What a trial balance line carried besides its closing balance: the movement for each period (posted to income and
-- expense accounts, so a ledger that never closes its profit into retained earnings posts each period's own figure) and
-- the account type the file stated.
ALTER TABLE statement_import_lines ADD COLUMN IF NOT EXISTS movements TEXT NULL, ADD COLUMN IF NOT EXISTS source_type VARCHAR(64) NULL;
-- @@
-- Where an upload came from and what reading it found, so a repeated file is recognised and the checks are shown before Analyse.
ALTER TABLE statement_imports ADD COLUMN IF NOT EXISTS source_file VARCHAR(190) NULL, ADD COLUMN IF NOT EXISTS source_hash CHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS validation LONGTEXT NULL, ADD INDEX IF NOT EXISTS idx_statement_import_hash (entity_id, source_hash);
-- @@
INSERT IGNORE INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('import_column_aliases', 'ACCOUNTING', 'Import column headings', 'Headings that say what a trial balance column holds. The longest matching phrase wins.', 'FULL', '', 17),
  ('account_class_aliases', 'ACCOUNTING', 'Account type wording', 'What an "Account type" written in an uploaded file means.', 'FULL', '', 18),
  ('account_classes', 'ACCOUNTING', 'Account classes', 'Asset, liability, equity, income and expense, with the kind of account each defaults to.', 'EDIT', 'code,statement', 19);
