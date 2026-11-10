-- Tasks people give each other: assignment, due dates, priority, comments and references to supporting documents.
-- A task's history is read from the audit log, so there is one trail rather than two.

CREATE TABLE task_priorities (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO task_priorities (code, label, sort_order) VALUES ('URGENT','Urgent',1),('HIGH','High',2),('NORMAL','Normal',3),('LOW','Low',4);
-- @@
CREATE TABLE task_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  is_closed TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO task_statuses (code, label, is_closed, sort_order) VALUES ('OPEN','Open',0,1),('IN_PROGRESS','In progress',0,2),('WAITING','Waiting on someone',0,3),('DONE','Done',1,4),('CANCELLED','Cancelled',1,5);
-- @@
CREATE TABLE tasks (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  priority_code VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
  status_code VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  assignee_id CHAR(36) NULL,
  due_date DATE NULL,
  link VARCHAR(255) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  INDEX idx_task_assignee (tenant_id, assignee_id, status_code),
  INDEX idx_task_creator (tenant_id, created_by),
  CONSTRAINT fk_task_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_task_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_task_priority FOREIGN KEY (priority_code) REFERENCES task_priorities(code),
  CONSTRAINT fk_task_status FOREIGN KEY (status_code) REFERENCES task_statuses(code),
  CONSTRAINT fk_task_assignee FOREIGN KEY (assignee_id) REFERENCES users(id),
  CONSTRAINT fk_task_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_task_link CHECK (link IS NULL OR link LIKE '/%')
) ENGINE=InnoDB;
-- @@
CREATE TABLE task_comments (
  id CHAR(36) PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  author_id CHAR(36) NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_comment_task (task_id, created_at),
  CONSTRAINT fk_comment_task FOREIGN KEY (task_id) REFERENCES tasks(id),
  CONSTRAINT fk_comment_author FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE task_attachments (
  id CHAR(36) PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  location VARCHAR(500) NOT NULL,
  added_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_attachment_task FOREIGN KEY (task_id) REFERENCES tasks(id),
  CONSTRAINT fk_attachment_user FOREIGN KEY (added_by) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('task_priorities','PLATFORM','Task priorities','Priorities a task can have, most urgent first.','FULL','',20),
  ('task_statuses','PLATFORM','Task statuses','Stages of a task; closed ones count as finished.','EDIT','code,is_closed',21);
