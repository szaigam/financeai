-- Entitlements: module release states and dependencies, capabilities finer than menu items (each mapped to the API
-- paths that implement it), and add-ons that raise limits or open modules and capabilities. Plans and organisation
-- overrides already exist (plan_modules, tenant_module_overrides); this extends that one path rather than adding another.
CREATE TABLE module_release_states (
  code VARCHAR(20) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  description VARCHAR(255) NOT NULL,
  -- Only states that customers may receive. A module in any other state is closed and hidden whatever the plan says.
  is_customer_available BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO module_release_states (code, label, description, is_customer_available, sort_order) VALUES
('PLANNED','Planned','Named in the roadmap; nothing is built.',0,1),
('IN_DEVELOPMENT','Under development','Being built; not ready to test.',0,2),
('READY_FOR_TESTING','Ready for testing','Built; awaiting verification.',0,3),
('VERIFIED','Verified','Tested and verified; not yet released to customers.',0,4),
('PUBLISHED','Published','Released; available to customers whose plan includes it.',1,5),
('DEPRECATED','Deprecated','Still available to customers who have it; to be withdrawn.',1,6),
('DISABLED','Disabled','Switched off for every customer.',0,7);
-- @@
ALTER TABLE modules
  ADD COLUMN description VARCHAR(400) NULL,
  ADD COLUMN version VARCHAR(16) NOT NULL DEFAULT '1.0',
  ADD COLUMN release_state_code VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED',
  ADD CONSTRAINT fk_module_release_state FOREIGN KEY (release_state_code) REFERENCES module_release_states (code);
-- @@
-- A menu item with no screen is not built, whatever the plan says.
UPDATE modules SET release_state_code = 'PLANNED' WHERE parent_code IS NOT NULL AND route IS NULL;
-- @@
-- A module is open only when every module it depends on is open too.
CREATE TABLE module_dependencies (
  module_code VARCHAR(48) NOT NULL,
  depends_on_code VARCHAR(48) NOT NULL,
  PRIMARY KEY (module_code, depends_on_code),
  CONSTRAINT fk_dep_module FOREIGN KEY (module_code) REFERENCES modules (code),
  CONSTRAINT fk_dep_on FOREIGN KEY (depends_on_code) REFERENCES modules (code),
  CONSTRAINT chk_dep_self CHECK (module_code <> depends_on_code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE module_capabilities (
  code VARCHAR(64) PRIMARY KEY,
  module_code VARCHAR(48) NOT NULL,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(400) NOT NULL,
  release_state_code VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED',
  sort_order INT NOT NULL,
  CONSTRAINT fk_capability_module FOREIGN KEY (module_code) REFERENCES modules (code),
  CONSTRAINT fk_capability_release FOREIGN KEY (release_state_code) REFERENCES module_release_states (code)
) ENGINE=InnoDB;
-- @@
-- The API paths that belong to a capability. A path segment written * matches any one segment; a pattern matches the
-- path itself and anything below it. Method * means every method.
CREATE TABLE capability_api_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  capability_code VARCHAR(64) NOT NULL,
  http_method VARCHAR(8) NOT NULL DEFAULT '*',
  path_pattern VARCHAR(160) NOT NULL,
  UNIQUE KEY uq_capability_rule (capability_code, http_method, path_pattern),
  CONSTRAINT fk_rule_capability FOREIGN KEY (capability_code) REFERENCES module_capabilities (code),
  CONSTRAINT chk_rule_method CHECK (http_method IN ('*','GET','POST','PUT','PATCH','DELETE')),
  CONSTRAINT chk_rule_path CHECK (path_pattern LIKE '/api/%')
) ENGINE=InnoDB;
-- @@
CREATE TABLE plan_capabilities (
  plan_code VARCHAR(32) NOT NULL,
  capability_code VARCHAR(64) NOT NULL,
  PRIMARY KEY (plan_code, capability_code),
  CONSTRAINT fk_plan_capability_plan FOREIGN KEY (plan_code) REFERENCES plans (code),
  CONSTRAINT fk_plan_capability FOREIGN KEY (capability_code) REFERENCES module_capabilities (code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenant_capability_overrides (
  tenant_id CHAR(36) NOT NULL,
  capability_code VARCHAR(64) NOT NULL,
  is_enabled BOOLEAN NOT NULL,
  reason VARCHAR(255) NULL,
  set_by VARCHAR(160) NOT NULL,
  set_at DATETIME(3) NOT NULL,
  PRIMARY KEY (tenant_id, capability_code),
  CONSTRAINT fk_tco_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_tco_capability FOREIGN KEY (capability_code) REFERENCES module_capabilities (code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE add_ons (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  description VARCHAR(400) NOT NULL,
  -- Commercial terms are the operator's to set; none are seeded.
  price DECIMAL(19,4) NULL,
  currency CHAR(3) NULL,
  billing_period VARCHAR(12) NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 100,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_add_on_currency FOREIGN KEY (currency) REFERENCES currencies (code),
  CONSTRAINT chk_add_on_price CHECK (price IS NULL OR price >= 0)
) ENGINE=InnoDB;
-- @@
-- What one unit of an add-on gives: more of a plan limit (quantity per unit), or a module or capability opened.
CREATE TABLE add_on_grants (
  add_on_code VARCHAR(32) NOT NULL,
  grant_kind VARCHAR(12) NOT NULL,
  target_code VARCHAR(64) NOT NULL,
  quantity INT NULL,
  PRIMARY KEY (add_on_code, grant_kind, target_code),
  CONSTRAINT fk_grant_add_on FOREIGN KEY (add_on_code) REFERENCES add_ons (code),
  CONSTRAINT chk_grant_kind CHECK (grant_kind IN ('LIMIT','MODULE','CAPABILITY')),
  CONSTRAINT chk_grant_quantity CHECK ((grant_kind = 'LIMIT' AND quantity > 0) OR (grant_kind <> 'LIMIT' AND quantity IS NULL))
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenant_add_ons (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  add_on_code VARCHAR(32) NOT NULL,
  quantity INT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
  starts_on DATE NOT NULL,
  ends_on DATE NULL,
  source VARCHAR(12) NOT NULL,
  note VARCHAR(255) NULL,
  created_by VARCHAR(160) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  ended_by VARCHAR(160) NULL,
  ended_at DATETIME(3) NULL,
  KEY idx_tenant_add_on (tenant_id, status),
  CONSTRAINT fk_tao_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_tao_add_on FOREIGN KEY (add_on_code) REFERENCES add_ons (code),
  CONSTRAINT chk_tao_quantity CHECK (quantity > 0),
  CONSTRAINT chk_tao_status CHECK (status IN ('ACTIVE','ENDED')),
  CONSTRAINT chk_tao_source CHECK (source IN ('ADMIN','PURCHASE')),
  CONSTRAINT chk_tao_dates CHECK (ends_on IS NULL OR ends_on >= starts_on)
) ENGINE=InnoDB;
-- @@
-- Capabilities of modules that exist today, each tied to the endpoints that implement it.
INSERT INTO module_capabilities (code, module_code, label, description, sort_order) VALUES
('tax.codes','tax','Tax codes and rates','Maintain tax codes and their dated rates, with approval of each rate.',1),
('tax.packs','tax','Country tax packs','Install a country''s published tax codes and rates as a pack.',2),
('tax.registrations','tax','Tax registrations','Record the company''s registrations with each tax authority.',3),
('tax.returns','tax','Tax returns','Prepare, review and file tax returns from posted transactions.',4),
('consolidation.groups','consolidated-statements','Consolidation groups','Define groups, members, ownership and holders.',10),
('consolidation.report','consolidated-statements','Consolidated statements','Produce consolidated statements for a group.',11),
('consolidation.adjustments','consolidated-statements','Consolidation adjustments','Raise, approve and void consolidation adjustments.',12),
('consolidation.intercompany','intercompany','Intercompany transactions','Record paired intercompany transactions across companies.',13),
('consolidation.revaluation','fx-revaluation','Currency revaluation','Revalue foreign currency balances at period end.',14),
('reports.export','custom-reports','Report and pack export','Export report definitions and report packs to files.',20),
('planning.statistical','budgeting','Statistical forecasting','Generate forecast lines from history with statistical methods.',30),
('statements.onboard','statement-upload','One-step company onboarding','Create a company and post its statements from one uploaded file.',40),
('anomalies.benford','anomalies','Benford analysis','Test posted amounts against Benford''s law.',50);
-- @@
INSERT INTO capability_api_rules (capability_code, http_method, path_pattern) VALUES
('tax.codes','*','/api/tax/codes'),('tax.codes','*','/api/tax/rates'),
('tax.packs','*','/api/tax/packs'),
('tax.registrations','*','/api/tax/registrations'),
('tax.returns','*','/api/tax/returns'),
('consolidation.groups','*','/api/consolidation/groups'),('consolidation.groups','*','/api/consolidation/members'),
('consolidation.report','*','/api/consolidation/report'),
('consolidation.adjustments','*','/api/consolidation/adjustments'),
('consolidation.intercompany','*','/api/consolidation/transactions'),
('consolidation.revaluation','*','/api/consolidation/revaluations'),
('reports.export','GET','/api/report-builder/definitions/*/export'),('reports.export','GET','/api/report-builder/packs/*/export'),
('planning.statistical','*','/api/planning/statistical'),('planning.statistical','POST','/api/planning/versions/*/statistical'),
('statements.onboard','POST','/api/statement-imports/onboard'),
('anomalies.benford','*','/api/anomalies/benford');
-- @@
-- Every plan keeps what it has today: each plan gets every capability of the modules it already includes.
INSERT INTO plan_capabilities (plan_code, capability_code)
SELECT pm.plan_code, c.code FROM plan_modules pm JOIN module_capabilities c ON c.module_code = pm.module_code;
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('module_release_states','PLATFORM','Module release states','Readiness of a module or capability, and whether customers may receive it.','EDIT','code,is_customer_available',64),
('module_capabilities','PLATFORM','Module capabilities','Parts of a module that plans can include separately.','EDIT','code,module_code',65),
('capability_api_rules','PLATFORM','Capability API rules','The API paths that implement each capability, which the platform gate checks.','FULL','',66);
