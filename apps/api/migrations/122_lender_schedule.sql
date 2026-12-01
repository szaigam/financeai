-- A facility can carry the lender's own repayment schedule (uneven principal, step-ups, holidays, balloon) instead of one
-- the engine computes. The lines are entered or imported once, checked to repay exactly the facility amount, and are
-- then as immutable as a computed schedule.
INSERT INTO repayment_methods (code, label, has_schedule, sort_order)
SELECT 'LENDER_SCHEDULE', 'Lender''s schedule (variable instalments)', 1, 5
WHERE NOT EXISTS (SELECT 1 FROM repayment_methods WHERE code = 'LENDER_SCHEDULE');
