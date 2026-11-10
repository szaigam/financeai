-- Credit notes reduce what a subscription invoice asks for; refunds return money already paid. A refund always
-- follows a credit note on the invoice that was paid, so the books show why money went back. Amounts are computed
-- by the calculation engine at the invoice's own tax rate. Refunds through a gateway's API are not built (no sandbox
-- keys); a refund made in the gateway's dashboard or by bank transfer is recorded here with its reference.
CREATE TABLE credit_note_reasons (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO credit_note_reasons (code, label, description, sort_order) VALUES
('BILLING_ERROR','Billing error','The invoice charged the wrong plan, period, price or tax.',1),
('SERVICE_CREDIT','Service credit','Compensation for service that was unavailable or degraded.',2),
('DOWNGRADE','Plan downgrade','The unused part of a higher plan, after moving to a lower one.',3),
('CANCELLATION','Cancellation','The unused part of a period after the subscription was cancelled.',4),
('GOODWILL','Goodwill','A concession agreed with the customer.',5);
-- @@
CREATE TABLE subscription_credit_notes (
  id CHAR(36) PRIMARY KEY,
  number VARCHAR(32) NOT NULL UNIQUE,
  tenant_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NOT NULL,
  reason_code VARCHAR(32) NOT NULL,
  note VARCHAR(255) NULL,
  subtotal DECIMAL(19,4) NOT NULL,
  tax_amount DECIMAL(19,4) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  issued_by CHAR(36) NULL,
  issued_by_name VARCHAR(160) NOT NULL,
  issued_at DATETIME(3) NOT NULL,
  KEY idx_credit_note_tenant (tenant_id, issued_at),
  KEY idx_credit_note_invoice (invoice_id),
  CONSTRAINT fk_credit_note_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_credit_note_invoice FOREIGN KEY (invoice_id) REFERENCES subscription_invoices (id),
  CONSTRAINT fk_credit_note_reason FOREIGN KEY (reason_code) REFERENCES credit_note_reasons (code),
  CONSTRAINT chk_credit_note_amounts CHECK (subtotal >= 0 AND tax_amount >= 0 AND amount > 0 AND amount = subtotal + tax_amount)
) ENGINE=InnoDB;
-- @@
CREATE TABLE subscription_refunds (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  payment_id CHAR(36) NOT NULL,
  credit_note_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  method VARCHAR(8) NOT NULL,
  reference VARCHAR(96) NOT NULL,
  recorded_by CHAR(36) NULL,
  recorded_by_name VARCHAR(160) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY idx_refund_tenant (tenant_id, created_at),
  KEY idx_refund_payment (payment_id),
  KEY idx_refund_credit_note (credit_note_id),
  CONSTRAINT fk_refund_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_refund_payment FOREIGN KEY (payment_id) REFERENCES subscription_payments (id),
  CONSTRAINT fk_refund_credit_note FOREIGN KEY (credit_note_id) REFERENCES subscription_credit_notes (id),
  CONSTRAINT chk_refund_amount CHECK (amount > 0),
  CONSTRAINT chk_refund_method CHECK (method IN ('MANUAL'))
) ENGINE=InnoDB;
-- @@
-- Credit notes and refunds are records: corrected by a further document, never edited or removed.
CREATE TRIGGER credit_notes_no_update BEFORE UPDATE ON subscription_credit_notes FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a credit note cannot change; issue another document';
-- @@
CREATE TRIGGER credit_notes_no_delete BEFORE DELETE ON subscription_credit_notes FOR EACH ROW
IF @finai_company_purge IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a credit note cannot be deleted'; END IF;
-- @@
CREATE TRIGGER refunds_no_update BEFORE UPDATE ON subscription_refunds FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a refund cannot change; record another document';
-- @@
CREATE TRIGGER refunds_no_delete BEFORE DELETE ON subscription_refunds FOR EACH ROW
IF @finai_company_purge IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a refund cannot be deleted'; END IF;
-- @@
ALTER TABLE subscription_invoices DROP CONSTRAINT chk_invoice_status;
-- @@
ALTER TABLE subscription_invoices ADD CONSTRAINT chk_invoice_status CHECK (status IN ('ISSUED','PAID','VOID','CREDITED'));
-- @@
INSERT INTO status_labels (domain, code, label, description) VALUES
('INVOICE','CREDITED','Credited','Credit notes cover the whole invoice; nothing is owed on it.');
-- @@
INSERT INTO platform_sequences (sequence_key, next_value) VALUES ('SUBSCRIPTION_CREDIT_NOTE', 1);
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
('credit_note_number_prefix','CN','Prefix of subscription credit note numbers');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('credit_note_reasons','PLATFORM','Credit note reasons','Why a subscription invoice is credited.','EDIT','code',70);
