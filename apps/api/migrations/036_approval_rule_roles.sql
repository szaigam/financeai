-- Approval rules may name an organisation's own role as well as a platform role. Exactly one of the two is set, as on
-- user_entity_roles; approver_code is whichever it is.
ALTER TABLE approval_rules DROP FOREIGN KEY fk_approval_role;
-- @@
ALTER TABLE approval_rules
  MODIFY role_code VARCHAR(32) NULL,
  ADD COLUMN tenant_role_code VARCHAR(32) NULL,
  ADD COLUMN approver_code VARCHAR(32) AS (COALESCE(role_code, tenant_role_code)) STORED,
  ADD CONSTRAINT fk_approval_role FOREIGN KEY (role_code) REFERENCES roles(code),
  ADD CONSTRAINT fk_approval_tenant_role FOREIGN KEY (tenant_role_code) REFERENCES tenant_roles(code),
  ADD CONSTRAINT chk_approval_role_one CHECK ((role_code IS NULL) <> (tenant_role_code IS NULL));
