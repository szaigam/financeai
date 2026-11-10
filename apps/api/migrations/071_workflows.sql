-- Multi-step approval workflows. An organisation defines, per subject type, a chain of steps; each step names the role
-- that approves it, may apply only from an amount upward, and may carry a response time. A workflow instance is started
-- when a subject is submitted, from the definition in force then, and keeps its own copy of the steps that apply, so a
-- later change to the definition does not move a document already in flight. Every approval or rejection is recorded
-- and cannot change. The subject's own final approval is the last step.
CREATE TABLE workflow_subject_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO workflow_subject_types (code, label, description) VALUES
('JOURNAL','Journals','Manual, adjustment and system journals submitted for approval. The amount is the journal''s total debits in the functional currency.');
-- @@
CREATE TABLE workflow_definitions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  subject_type VARCHAR(24) NOT NULL,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  -- One active definition per subject type in an organisation.
  active_key VARCHAR(64) GENERATED ALWAYS AS (IF(is_active, CONCAT(tenant_id, ':', subject_type), NULL)) STORED,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_workflow_active (active_key),
  KEY idx_workflow_tenant (tenant_id),
  CONSTRAINT fk_workflow_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_workflow_subject FOREIGN KEY (subject_type) REFERENCES workflow_subject_types (code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE workflow_steps (
  definition_id CHAR(36) NOT NULL,
  step_no INT NOT NULL,
  name VARCHAR(96) NOT NULL,
  role_code VARCHAR(32) NULL,
  tenant_role_code VARCHAR(32) NULL,
  approver_code VARCHAR(32) GENERATED ALWAYS AS (COALESCE(role_code, tenant_role_code)) STORED,
  min_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  sla_hours INT NULL,
  PRIMARY KEY (definition_id, step_no),
  CONSTRAINT fk_workflow_step_definition FOREIGN KEY (definition_id) REFERENCES workflow_definitions (id),
  CONSTRAINT fk_workflow_step_role FOREIGN KEY (role_code) REFERENCES roles (code),
  CONSTRAINT fk_workflow_step_tenant_role FOREIGN KEY (tenant_role_code) REFERENCES tenant_roles (code),
  CONSTRAINT chk_workflow_step_role CHECK ((role_code IS NULL) <> (tenant_role_code IS NULL)),
  CONSTRAINT chk_workflow_step_amount CHECK (min_amount >= 0),
  CONSTRAINT chk_workflow_step_sla CHECK (sla_hours IS NULL OR sla_hours > 0)
) ENGINE=InnoDB;
-- @@
CREATE TABLE workflow_instances (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  subject_type VARCHAR(24) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  definition_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'RUNNING',
  current_step INT NULL,
  step_started_at DATETIME(3) NULL,
  started_by CHAR(36) NOT NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  KEY idx_workflow_instance_subject (subject_type, subject_id),
  KEY idx_workflow_instance_tenant (tenant_id, status),
  KEY idx_workflow_instance_entity (entity_id),
  CONSTRAINT fk_workflow_instance_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_workflow_instance_entity FOREIGN KEY (entity_id) REFERENCES legal_entities (id),
  CONSTRAINT fk_workflow_instance_definition FOREIGN KEY (definition_id) REFERENCES workflow_definitions (id),
  CONSTRAINT chk_workflow_instance_status CHECK (status IN ('RUNNING','APPROVED','REJECTED','CANCELLED'))
) ENGINE=InnoDB;
-- @@
-- The steps an instance must pass, copied from the definition when it started.
CREATE TABLE workflow_instance_steps (
  instance_id CHAR(36) NOT NULL,
  step_no INT NOT NULL,
  name VARCHAR(96) NOT NULL,
  approver_code VARCHAR(32) NOT NULL,
  approver_name VARCHAR(96) NOT NULL,
  sla_hours INT NULL,
  PRIMARY KEY (instance_id, step_no),
  CONSTRAINT fk_workflow_instance_step FOREIGN KEY (instance_id) REFERENCES workflow_instances (id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE workflow_actions (
  id CHAR(36) PRIMARY KEY,
  instance_id CHAR(36) NOT NULL,
  step_no INT NOT NULL,
  action VARCHAR(8) NOT NULL,
  actor_id CHAR(36) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  note VARCHAR(255) NULL,
  acted_at DATETIME(3) NOT NULL,
  KEY idx_workflow_action_instance (instance_id),
  CONSTRAINT fk_workflow_action_instance FOREIGN KEY (instance_id) REFERENCES workflow_instances (id),
  CONSTRAINT chk_workflow_action CHECK (action IN ('APPROVE','REJECT'))
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER workflow_actions_no_update BEFORE UPDATE ON workflow_actions FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'workflow actions are a record and cannot change';
-- @@
CREATE TRIGGER workflow_actions_no_delete BEFORE DELETE ON workflow_actions FOR EACH ROW
IF @finai_company_purge IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'workflow actions are a record and cannot be deleted'; END IF;
-- @@
INSERT INTO permissions (code, description, scope) VALUES ('workflows.manage', 'Define approval workflows', 'ORGANISATION');
-- @@
INSERT INTO role_permissions (role_code, permission_code) SELECT role_code, 'workflows.manage' FROM role_permissions WHERE permission_code = 'automation.manage';
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('workflow_subject_types','PLATFORM','Workflow subject types','What an approval workflow can govern.','EDIT','code',71);
