-- Roles held for one company. A user's organisation roles apply everywhere they can go; a company role adds its
-- permissions in that company only. Only COMPANY-scope permissions are granted this way: ORGANISATION-scope ones govern
-- data shared by the whole organisation (users, chart of accounts, exchange rates, billing and so on), so they cannot be
-- given for one company. AuthGuard narrows a request authorised only by company roles to the companies that granted it
-- (src/auth/auth.ts), and every entity check reads that narrowed list.
ALTER TABLE permissions
  ADD COLUMN scope VARCHAR(16) NOT NULL DEFAULT 'COMPANY',
  ADD CONSTRAINT chk_permission_scope CHECK (scope IN ('ORGANISATION','COMPANY'));
-- @@
UPDATE permissions SET scope = 'ORGANISATION' WHERE code IN (
  'accounts.manage','audit.read','automation.manage','billing.manage','consolidation.approve','consolidation.manage','copilot.use',
  'dimensions.manage','entities.manage','expenses.manage','formulas.read','imports.manage','integrations.manage','org.manage',
  'rates.manage','reports.build','standards.manage','tax.approve','tax.manage','users.manage');
-- @@
-- Scope is behaviour, not wording, so Super Admin may not change it.
UPDATE master_definitions SET locked_columns = 'scope' WHERE table_name = 'permissions';
-- @@
CREATE TABLE user_entity_roles (
  user_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  platform_role_code VARCHAR(32) NULL,
  tenant_role_code VARCHAR(32) NULL,
  role_code VARCHAR(32) AS (COALESCE(platform_role_code, tenant_role_code)) STORED,
  CONSTRAINT uq_user_entity_role UNIQUE (user_id, entity_id, role_code),
  CONSTRAINT chk_user_entity_role_one CHECK ((platform_role_code IS NULL) <> (tenant_role_code IS NULL)),
  CONSTRAINT fk_uer_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_uer_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_uer_platform_role FOREIGN KEY (platform_role_code) REFERENCES roles(code),
  CONSTRAINT fk_uer_tenant_role FOREIGN KEY (tenant_role_code) REFERENCES tenant_roles(code)
) ENGINE=InnoDB;
