-- Roles an organisation defines for itself, beside the platform roles Super Admin maintains. They live apart from
-- `roles` because that table is a platform master, and masters refuse tables that hold organisation data. A user's
-- permissions are the union of their platform roles and their organisation roles (loadActor in src/auth/auth.ts).
CREATE TABLE tenant_roles (
  code VARCHAR(32) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_tenant_role_name UNIQUE (tenant_id, name),
  CONSTRAINT chk_tenant_role_code CHECK (code LIKE 'ORG\_%'),
  CONSTRAINT fk_tenant_role_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenant_role_permissions (
  role_code VARCHAR(32) NOT NULL,
  permission_code VARCHAR(48) NOT NULL,
  PRIMARY KEY (role_code, permission_code),
  CONSTRAINT fk_trp_role FOREIGN KEY (role_code) REFERENCES tenant_roles(code),
  CONSTRAINT fk_trp_permission FOREIGN KEY (permission_code) REFERENCES permissions(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_tenant_roles (
  user_id CHAR(36) NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, role_code),
  CONSTRAINT fk_utr_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_utr_role FOREIGN KEY (role_code) REFERENCES tenant_roles(code)
) ENGINE=InnoDB;
