-- Subscription lifecycle. The state shown to organisations and operators is derived from stored facts by lifecycle() in
-- src/modules/platform/billing-rules.ts, so it cannot disagree with the dates it comes from; only a scheduled
-- cancellation needed new columns. The state names are status labels (domain LIFECYCLE), editable as wording.
ALTER TABLE tenant_subscriptions
  ADD COLUMN cancel_at DATE NULL,
  ADD COLUMN cancel_requested_by CHAR(36) NULL,
  ADD COLUMN cancel_requested_at DATETIME(3) NULL;
-- @@
INSERT INTO status_labels (domain, code, label, description) VALUES
  ('LIFECYCLE','TRIAL','Trial','On a free trial that has not ended.'),
  ('LIFECYCLE','ACTIVE','Active','Paid up, or on a plan that needs no payment.'),
  ('LIFECYCLE','PAYMENT_PENDING','Payment pending','A checkout was started and has not completed yet.'),
  ('LIFECYCLE','GRACE_PERIOD','Grace period','A payment failed or the renewal date passed; everything works until the grace period ends.'),
  ('LIFECYCLE','PAST_DUE','Past due','A payment failed and no grace period applies.'),
  ('LIFECYCLE','CANCEL_SCHEDULED','Cancellation scheduled','Works until the cancellation date, then stops renewing.'),
  ('LIFECYCLE','CANCELLED','Cancelled','Cancelled. Plan limits apply until a plan is bought again.'),
  ('LIFECYCLE','EXPIRED','Expired','The trial or grace period ended without payment. Plan limits apply until it is renewed.'),
  ('LIFECYCLE','SUSPENDED','Suspended','Suspended by the platform. Nobody in the organisation can sign in.');
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('checkout_pending_hours','24','How long an unfinished checkout shows the subscription as payment pending');
