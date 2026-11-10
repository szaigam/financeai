-- Due diligence on a deal: checklist items now record when work started, and findings, remediation actions and
-- data-room documents sit beside them. Risk levels and document statuses are masters.
ALTER TABLE deal_tasks ADD COLUMN started_at DATETIME(3) NULL AFTER is_done;
-- @@
UPDATE deal_tasks SET started_at = created_at WHERE is_done = 1;
-- @@
INSERT INTO deal_task_areas (code, label, sort_order) VALUES ('IT','IT and cyber',7),('ESG','ESG',8);
-- @@
CREATE TABLE deal_risk_levels (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(40) NOT NULL,
  -- Higher ranks are more serious; an area's risk is the highest rank among its open findings.
  severity_rank INT NOT NULL,
  is_high BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;
-- @@
INSERT INTO deal_risk_levels (code, label, severity_rank, is_high) VALUES ('HIGH','High',3,1),('MEDIUM','Medium',2,0),('LOW','Low',1,0);
-- @@
CREATE TABLE deal_document_statuses (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(40) NOT NULL,
  sort_order INT NOT NULL,
  is_final BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;
-- @@
INSERT INTO deal_document_statuses (code, label, sort_order, is_final) VALUES ('RECEIVED','Received',1,0),('IN_REVIEW','In review',2,0),('REVIEWED','Reviewed',3,1);
-- @@
CREATE TABLE deal_findings (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  area_code VARCHAR(24) NOT NULL,
  title VARCHAR(255) NOT NULL,
  detail TEXT NULL,
  risk_code VARCHAR(16) NOT NULL,
  owner_name VARCHAR(160) NULL,
  raised_by CHAR(36) NOT NULL,
  raised_at DATETIME(3) NOT NULL,
  resolved_by CHAR(36) NULL,
  resolved_at DATETIME(3) NULL,
  resolution VARCHAR(500) NULL,
  CONSTRAINT fk_finding_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_finding_area FOREIGN KEY (area_code) REFERENCES deal_task_areas(code),
  CONSTRAINT fk_finding_risk FOREIGN KEY (risk_code) REFERENCES deal_risk_levels(code),
  CONSTRAINT fk_finding_raiser FOREIGN KEY (raised_by) REFERENCES users(id),
  CONSTRAINT fk_finding_resolver FOREIGN KEY (resolved_by) REFERENCES users(id),
  INDEX ix_finding_deal (deal_id, resolved_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE deal_actions (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  finding_id CHAR(36) NULL,
  title VARCHAR(255) NOT NULL,
  owner_name VARCHAR(160) NULL,
  due_on DATE NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  done_by CHAR(36) NULL,
  done_at DATETIME(3) NULL,
  CONSTRAINT fk_action_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_action_finding FOREIGN KEY (finding_id) REFERENCES deal_findings(id),
  CONSTRAINT fk_action_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_action_doer FOREIGN KEY (done_by) REFERENCES users(id),
  INDEX ix_action_deal (deal_id, done_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE deal_documents (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  area_code VARCHAR(24) NOT NULL,
  title VARCHAR(255) NOT NULL,
  -- Where the document is held, such as a data-room path or link. Files themselves stay in the data room.
  location VARCHAR(500) NOT NULL,
  version_no INT NOT NULL DEFAULT 1,
  status_code VARCHAR(16) NOT NULL,
  added_by CHAR(36) NOT NULL,
  added_at DATETIME(3) NOT NULL,
  reviewed_by CHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  CONSTRAINT fk_ddoc_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_ddoc_area FOREIGN KEY (area_code) REFERENCES deal_task_areas(code),
  CONSTRAINT fk_ddoc_status FOREIGN KEY (status_code) REFERENCES deal_document_statuses(code),
  CONSTRAINT fk_ddoc_adder FOREIGN KEY (added_by) REFERENCES users(id),
  CONSTRAINT fk_ddoc_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id),
  INDEX ix_ddoc_deal (deal_id, added_at)
) ENGINE=InnoDB;
