-- Super Admin roles. Each operator route belongs to an area (see OperatorArea in src/modules/platform/operator.ts); a role
-- may view an area, or view and change it. Grants are not a master: an operator able to edit masters must not be able to
-- widen their own access. Only SUPER_ADMIN may manage operators. Existing operators keep full access.
CREATE TABLE operator_roles (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO operator_roles (code, label, description, sort_order) VALUES
  ('SUPER_ADMIN','Super Admin','Everything, including adding operators and changing their roles.',1),
  ('SUPPORT','Support Admin','Answers support requests and posts announcements; sees organisations and plans.',2),
  ('BILLING','Billing Admin','Plans, prices, invoices, payments and payment gateways; sees organisations.',3),
  ('SECURITY','Security Admin','Security overview and the platform audit log; sees organisations and configuration.',4);
-- @@
CREATE TABLE operator_areas (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO operator_areas (code, label, description, sort_order) VALUES
  ('overview','Overview','Dashboard and system monitoring.',1),
  ('tenants','Organisations','Organisations, their workspace summary, creation, suspension and administrator invitations.',2),
  ('plans','Plans','Plans, their features and limits, plan assignment and per-organisation feature overrides.',3),
  ('billing','Billing','Payment gateways, tax rules, invoices, payments and plan change requests.',4),
  ('support','Support','Support requests and announcements.',5),
  ('configuration','Configuration','Masters, the organisation role matrix, status labels, notification topics and platform settings.',6),
  ('security','Security','Security overview and the platform audit log.',7),
  ('operators','Operators','Adding operators, changing their roles, switching them off and on.',8);
-- @@
CREATE TABLE operator_role_areas (
  role_code VARCHAR(32) NOT NULL,
  area_code VARCHAR(32) NOT NULL,
  can_manage BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (role_code, area_code),
  CONSTRAINT fk_ora_role FOREIGN KEY (role_code) REFERENCES operator_roles(code),
  CONSTRAINT fk_ora_area FOREIGN KEY (area_code) REFERENCES operator_areas(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO operator_role_areas (role_code, area_code, can_manage)
  SELECT 'SUPER_ADMIN', code, TRUE FROM operator_areas;
-- @@
INSERT INTO operator_role_areas (role_code, area_code, can_manage) VALUES
  ('SUPPORT','overview',FALSE),('SUPPORT','tenants',FALSE),('SUPPORT','plans',FALSE),('SUPPORT','support',TRUE),
  ('BILLING','overview',FALSE),('BILLING','tenants',FALSE),('BILLING','plans',TRUE),('BILLING','billing',TRUE),
  ('SECURITY','overview',FALSE),('SECURITY','tenants',FALSE),('SECURITY','configuration',FALSE),('SECURITY','security',TRUE);
-- @@
ALTER TABLE platform_operators
  ADD COLUMN role_code VARCHAR(32) NOT NULL DEFAULT 'SUPER_ADMIN',
  ADD CONSTRAINT fk_operator_role FOREIGN KEY (role_code) REFERENCES operator_roles(code);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('operator_roles','PLATFORM','Super Admin roles','Names and descriptions of the operator roles. What each role may do is fixed by migration.','EDIT','code',40),
  ('operator_areas','PLATFORM','Super Admin areas','Names and descriptions of the areas operator roles are granted.','EDIT','code',41);
