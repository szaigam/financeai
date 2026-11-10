-- Collections: overdue reminders and bad-debt write-off. A write-off is an ordinary credit note through approval, then applied to
-- the invoice the way any credit is, so aging, the control account and the allowance stay in agreement.

CREATE TABLE reminder_levels (
  level INT PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  days_overdue INT NOT NULL,
  letter TEXT NOT NULL,
  CONSTRAINT chk_reminder_days CHECK (days_overdue >= 0)
) ENGINE=InnoDB;
-- @@
INSERT INTO reminder_levels (level, label, days_overdue, letter) VALUES
  (1,'Friendly reminder',1,'Dear {{customer}},\n\nOur records show {{amount}} {{currency}} overdue as at {{date}}:\n\n{{invoices}}\n\nIf you have already paid, please ignore this note. Otherwise we would be grateful for payment at your earliest convenience.\n\n{{company}}'),
  (2,'Second reminder',30,'Dear {{customer}},\n\nWe have not yet received payment of {{amount}} {{currency}}, now more than 30 days overdue as at {{date}}:\n\n{{invoices}}\n\nPlease arrange payment within seven days, or contact us if there is a problem with any invoice.\n\n{{company}}'),
  (3,'Final notice',60,'Dear {{customer}},\n\nDespite earlier reminders, {{amount}} {{currency}} remains unpaid as at {{date}}:\n\n{{invoices}}\n\nUnless payment is received within seven days we may suspend further supplies and take steps to recover the debt.\n\n{{company}}');
-- @@
CREATE TABLE collection_reminders (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  party_id CHAR(36) NOT NULL,
  level INT NOT NULL,
  as_of DATE NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  letter TEXT NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_reminder_party (party_id, created_at),
  CONSTRAINT fk_reminder_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_reminder_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_reminder_party FOREIGN KEY (party_id) REFERENCES parties(id),
  CONSTRAINT fk_reminder_level FOREIGN KEY (level) REFERENCES reminder_levels(level)
) ENGINE=InnoDB;
-- @@
CREATE TABLE bad_debt_writeoffs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NOT NULL,
  credit_note_id CHAR(36) NOT NULL,
  allocation_payment_id CHAR(36) NULL,
  charge_to VARCHAR(12) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_writeoff_charge CHECK (charge_to IN ('EXPENSE','ALLOWANCE')),
  CONSTRAINT fk_writeoff_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_writeoff_invoice FOREIGN KEY (invoice_id) REFERENCES documents(id),
  CONSTRAINT fk_writeoff_note FOREIGN KEY (credit_note_id) REFERENCES documents(id),
  CONSTRAINT fk_writeoff_payment FOREIGN KEY (allocation_payment_id) REFERENCES payments(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO permissions (code, description) VALUES ('collections.manage','Send overdue reminders and write off bad debts');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES ('ADMIN','collections.manage'),('ACCOUNTANT','collections.manage'),('CONTROLLER','collections.manage'),('CFO','collections.manage');
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES ('collections','accounts','Collections & Bad Debts','/collections','ledger.read',8);
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/collections','collections');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT DISTINCT plan_code, 'collections' FROM plan_modules WHERE module_code = 'receivable';
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('reminder_levels','ACCOUNTING','Reminder letters','Overdue reminder stages, when each is due and its wording. Placeholders: {{customer}}, {{amount}}, {{currency}}, {{date}}, {{invoices}}, {{company}}.','FULL','',14);
