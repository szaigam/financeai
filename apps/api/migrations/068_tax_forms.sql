-- Statutory tax forms as data. The platform operator enters a form's boxes from the authority's published layout
-- (source_note says where from), versioned by effective date; a published version cannot change, a new version
-- replaces it. Each organisation maps its own tax codes to the form's SUM boxes. No form is seeded: a statutory
-- layout must come from the authority, not from memory.
CREATE TABLE tax_forms (
  id CHAR(36) PRIMARY KEY,
  code VARCHAR(32) NOT NULL,
  version INT NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  tax_type VARCHAR(16) NOT NULL,
  name VARCHAR(128) NOT NULL,
  authority VARCHAR(96) NOT NULL,
  source_note VARCHAR(255) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'DRAFT',
  created_by VARCHAR(160) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  published_by VARCHAR(160) NULL,
  published_at DATETIME(3) NULL,
  CONSTRAINT uq_tax_form_version UNIQUE (code, version),
  CONSTRAINT fk_tax_form_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions (code),
  CONSTRAINT fk_tax_form_type FOREIGN KEY (tax_type) REFERENCES tax_types (code),
  CONSTRAINT chk_tax_form_status CHECK (status IN ('DRAFT','PUBLISHED','RETIRED')),
  CONSTRAINT chk_tax_form_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  KEY idx_tax_form_lookup (jurisdiction_code, tax_type, status, effective_from)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_form_boxes (
  form_id CHAR(36) NOT NULL,
  box_code VARCHAR(16) NOT NULL,
  label VARCHAR(255) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  measure VARCHAR(8) NULL,
  ledger VARCHAR(2) NULL,
  whole_units BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  PRIMARY KEY (form_id, box_code),
  CONSTRAINT fk_tax_form_box_form FOREIGN KEY (form_id) REFERENCES tax_forms (id),
  CONSTRAINT chk_tax_form_box_kind CHECK (
    (kind = 'SUM' AND measure IN ('TAXABLE','TAX') AND (ledger IS NULL OR ledger IN ('AR','AP')))
    OR (kind = 'FORMULA' AND measure IS NULL AND ledger IS NULL))
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_form_box_terms (
  form_id CHAR(36) NOT NULL,
  box_code VARCHAR(16) NOT NULL,
  term_box_code VARCHAR(16) NOT NULL,
  sign TINYINT NOT NULL,
  PRIMARY KEY (form_id, box_code, term_box_code),
  CONSTRAINT fk_tax_form_term_box FOREIGN KEY (form_id, box_code) REFERENCES tax_form_boxes (form_id, box_code),
  CONSTRAINT fk_tax_form_term_target FOREIGN KEY (form_id, term_box_code) REFERENCES tax_form_boxes (form_id, box_code),
  CONSTRAINT chk_tax_form_term_sign CHECK (sign IN (1, -1))
) ENGINE=InnoDB;
-- @@
-- A form's boxes change only while it is a draft.
CREATE TRIGGER tax_form_boxes_guard_insert BEFORE INSERT ON tax_form_boxes FOR EACH ROW
IF (SELECT status FROM tax_forms WHERE id = NEW.form_id) <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version'; END IF;
-- @@
CREATE TRIGGER tax_form_boxes_guard_update BEFORE UPDATE ON tax_form_boxes FOR EACH ROW
IF (SELECT status FROM tax_forms WHERE id = OLD.form_id) <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version'; END IF;
-- @@
CREATE TRIGGER tax_form_boxes_guard_delete BEFORE DELETE ON tax_form_boxes FOR EACH ROW
IF (SELECT status FROM tax_forms WHERE id = OLD.form_id) <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version'; END IF;
-- @@
CREATE TRIGGER tax_form_terms_guard_insert BEFORE INSERT ON tax_form_box_terms FOR EACH ROW
IF (SELECT status FROM tax_forms WHERE id = NEW.form_id) <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version'; END IF;
-- @@
CREATE TRIGGER tax_form_terms_guard_delete BEFORE DELETE ON tax_form_box_terms FOR EACH ROW
IF (SELECT status FROM tax_forms WHERE id = OLD.form_id) <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version'; END IF;
-- @@
-- Once published, only retirement and the end date may change.
CREATE TRIGGER tax_forms_guard_update BEFORE UPDATE ON tax_forms FOR EACH ROW
IF OLD.status <> 'DRAFT' AND (NEW.code <> OLD.code OR NEW.version <> OLD.version OR NEW.jurisdiction_code <> OLD.jurisdiction_code
     OR NEW.tax_type <> OLD.tax_type OR NEW.name <> OLD.name OR NEW.authority <> OLD.authority OR NEW.source_note <> OLD.source_note
     OR NEW.effective_from <> OLD.effective_from OR (OLD.status = 'RETIRED' AND NEW.status <> 'RETIRED') OR NEW.status = 'DRAFT') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot change; create a new version';
END IF;
-- @@
CREATE TRIGGER tax_forms_guard_delete BEFORE DELETE ON tax_forms FOR EACH ROW
IF OLD.status <> 'DRAFT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a published tax form cannot be deleted'; END IF;
-- @@
-- Which of an organisation's tax codes go into which SUM box. Keyed by form code, so it carries to a new version
-- whose boxes keep their codes.
CREATE TABLE tax_form_mappings (
  tenant_id CHAR(36) NOT NULL,
  form_code VARCHAR(32) NOT NULL,
  box_code VARCHAR(16) NOT NULL,
  tax_code_id CHAR(36) NOT NULL,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (tenant_id, form_code, box_code, tax_code_id),
  KEY idx_tax_form_mapping_code (tax_code_id),
  CONSTRAINT fk_tax_form_mapping_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_tax_form_mapping_code FOREIGN KEY (tax_code_id) REFERENCES tax_codes (id)
) ENGINE=InnoDB;
-- @@
ALTER TABLE tax_returns ADD COLUMN form_id CHAR(36) NULL, ADD CONSTRAINT fk_tax_return_form FOREIGN KEY (form_id) REFERENCES tax_forms (id);
