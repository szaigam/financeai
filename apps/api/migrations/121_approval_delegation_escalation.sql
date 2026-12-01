-- 121_approval_delegation_escalation.sql
-- The approval workflow (modules/workflows) had role-based, amount-based, sequential steps with maker-checker and a
-- full action history, but no way to cover an absent approver, no consequence when a step sat past its response time,
-- and no way for a preparer to take back a journal awaiting approval. This adds:
--   - delegation: a person who may approve hands that authority to a named colleague for a date range, optionally for
--     one kind of document; revocable; a person never delegates to themselves, and the preparer still never approves
--     their own journal, delegated or not. Each delegated approval records whose authority it used;
--   - escalation: a step past its response time is marked escalated once, by the scheduler, and shows as such;
--   - withdrawal: the preparer withdraws a journal awaiting approval; it returns to draft and its workflow closes.
-- Every action stays in workflow_actions, which is only ever inserted into.
CREATE TABLE approval_delegations (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  delegator_id CHAR(36) NOT NULL,
  delegate_id CHAR(36) NOT NULL,
  subject_type VARCHAR(32) NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reason VARCHAR(255) NOT NULL,
  revoked_at DATETIME(3) NULL,
  revoked_by CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY idx_delegation_delegate (tenant_id, delegate_id, starts_on, ends_on),
  CONSTRAINT fk_delegation_delegator FOREIGN KEY (delegator_id) REFERENCES users (id),
  CONSTRAINT fk_delegation_delegate FOREIGN KEY (delegate_id) REFERENCES users (id),
  CONSTRAINT chk_delegation_self CHECK (delegator_id <> delegate_id),
  CONSTRAINT chk_delegation_dates CHECK (ends_on >= starts_on)
);
-- @@
ALTER TABLE workflow_instances DROP CONSTRAINT chk_workflow_instance_status;
-- @@
ALTER TABLE workflow_instances ADD CONSTRAINT chk_workflow_instance_status CHECK (status IN ('RUNNING','APPROVED','REJECTED','CANCELLED','WITHDRAWN'));
-- @@
ALTER TABLE workflow_actions DROP CONSTRAINT chk_workflow_action;
-- @@
ALTER TABLE workflow_actions
  MODIFY action VARCHAR(12) NOT NULL,
  MODIFY actor_id CHAR(36) NULL,
  ADD COLUMN on_behalf_of_id CHAR(36) NULL AFTER actor_name,
  ADD COLUMN on_behalf_of_name VARCHAR(160) NULL AFTER on_behalf_of_id,
  ADD CONSTRAINT chk_workflow_action CHECK (action IN ('APPROVE','REJECT','WITHDRAW','ESCALATE'));
-- @@
ALTER TABLE workflow_instance_steps ADD COLUMN escalated_at DATETIME(3) NULL;
-- @@
INSERT INTO scheduled_jobs (code, label, interval_minutes, is_active) VALUES
  ('ESCALATE_APPROVALS', 'Mark approval steps past their response time as escalated', 60, 1)
ON DUPLICATE KEY UPDATE label = VALUES(label);
