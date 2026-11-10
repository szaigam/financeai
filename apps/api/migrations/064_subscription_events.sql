-- Subscription lifecycle: which stored status may follow which, from which source, and an append-only history of
-- every change. Finer states (grace period, expired, cancellation scheduled, payment pending, suspended) stay
-- derived from dates and facts by lifecycle() in billing-rules.ts; only stored status changes are governed here.
CREATE TABLE subscription_transitions (
  from_status VARCHAR(16) NOT NULL,
  to_status VARCHAR(16) NOT NULL,
  -- Comma-separated sources that may make the change: OPERATOR (Super Admin), GATEWAY (verified payment event),
  -- CUSTOMER, SYSTEM.
  allowed_sources VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  PRIMARY KEY (from_status, to_status),
  CONSTRAINT chk_transition_from CHECK (from_status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED')),
  CONSTRAINT chk_transition_to CHECK (to_status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED'))
) ENGINE=InnoDB;
-- @@
INSERT INTO subscription_transitions (from_status, to_status, allowed_sources, description) VALUES
('TRIAL','ACTIVE','GATEWAY,OPERATOR','A first payment is confirmed, or the operator activates the subscription.'),
('TRIAL','CANCELLED','GATEWAY,OPERATOR','The trial is ended.'),
('ACTIVE','PAST_DUE','GATEWAY,OPERATOR','A renewal charge failed; the grace period starts.'),
('ACTIVE','CANCELLED','GATEWAY,OPERATOR','The subscription is cancelled at the gateway or by the operator.'),
('ACTIVE','TRIAL','OPERATOR','The operator puts the organisation back on a trial.'),
('PAST_DUE','ACTIVE','GATEWAY,OPERATOR','The overdue payment is received.'),
('PAST_DUE','CANCELLED','GATEWAY,OPERATOR','The overdue subscription is cancelled.'),
('PAST_DUE','TRIAL','OPERATOR','The operator puts the organisation back on a trial.'),
('CANCELLED','ACTIVE','GATEWAY,OPERATOR','The organisation subscribes again.'),
('CANCELLED','TRIAL','OPERATOR','The operator grants a new trial.');
-- @@
CREATE TABLE subscription_event_types (
  code VARCHAR(48) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO subscription_event_types (code, label, description) VALUES
('HISTORY_STARTED','History started','The subscription as it stood when its history began to be kept.'),
('STARTED','Subscription started','The organisation signed up and was given the default plan.'),
('ACTIVATED','Activated by payment','A first payment was received and the subscription became active.'),
('RENEWED','Renewed by payment','A payment moved the paid-through date forward.'),
('PAYMENT_FAILED','Payment failed','A renewal charge failed and the grace period began.'),
('CANCELLED','Cancelled','The subscription was cancelled at the payment gateway.'),
('CANCELLATION_SCHEDULED','Cancellation scheduled','The organisation asked for the subscription to stop at the end of the paid or trial period.'),
('CANCELLATION_WITHDRAWN','Cancellation withdrawn','The organisation withdrew a scheduled cancellation.'),
('PLAN_CHANGED','Plan changed','The plan was changed by an approved request or a prorated change.'),
('ASSIGNED_BY_OPERATOR','Changed by the operator','A platform operator set the plan, status or dates directly.');
-- @@
CREATE TABLE subscription_events (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  event_code VARCHAR(48) NOT NULL,
  from_status VARCHAR(16) NULL,
  to_status VARCHAR(16) NULL,
  from_plan VARCHAR(32) NULL,
  to_plan VARCHAR(32) NULL,
  source VARCHAR(12) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  detail TEXT NULL,
  occurred_at DATETIME(3) NOT NULL,
  KEY idx_subscription_event_tenant (tenant_id, occurred_at),
  CONSTRAINT fk_subscription_event_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_subscription_event_type FOREIGN KEY (event_code) REFERENCES subscription_event_types (code),
  CONSTRAINT chk_subscription_event_source CHECK (source IN ('OPERATOR','GATEWAY','CUSTOMER','SYSTEM'))
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER subscription_events_no_update BEFORE UPDATE ON subscription_events FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'subscription events are a record and cannot change';
-- @@
CREATE TRIGGER subscription_events_no_delete BEFORE DELETE ON subscription_events FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'subscription events are a record and cannot be deleted';
-- @@
-- History starts here: one event per existing subscription recording the state it was found in.
INSERT INTO subscription_events (id, tenant_id, event_code, from_status, to_status, from_plan, to_plan, source, actor_name, detail, occurred_at)
SELECT UUID(), tenant_id, 'HISTORY_STARTED', NULL, status, NULL, plan_code, 'SYSTEM', 'Migration 064',
  CONCAT('{"trial_ends_on":', IF(trial_ends_on IS NULL, 'null', CONCAT('"', trial_ends_on, '"')), ',"renews_on":', IF(renews_on IS NULL, 'null', CONCAT('"', renews_on, '"')), '}'),
  NOW(3)
FROM tenant_subscriptions;
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('subscription_transitions','PLATFORM','Subscription transitions','Which subscription status may follow which, and who may make the change.','EDIT','from_status,to_status',68),
('subscription_event_types','PLATFORM','Subscription event types','The wording of each kind of change in a subscription''s history.','EDIT','code',69);
