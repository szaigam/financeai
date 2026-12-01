-- 116_ca_and_management_viewer_roles.sql
-- Two roles the product needs that the role list lacked.
--   CA: a chartered accountant who prepares and reviews - journals up to submission, tax, compliance, statement imports,
--       reports and read access to the audit trail - but cannot approve or post, so preparer and approver stay apart.
--   MANAGEMENT_VIEWER: read-only reporting for management - statements, plans, valuation, risk and deals - with the
--       assistant; no ledger edits, no payroll detail, no administration.
-- Neither role is assigned to anyone here; administrators assign roles in User Management.
INSERT INTO roles (code, name, description) VALUES
  ('CA', 'Chartered Accountant', 'Prepares journals, tax and compliance work; reviews reports and the audit trail; cannot approve or post'),
  ('MANAGEMENT_VIEWER', 'Management Viewer', 'Read-only reports, plans, valuation and risk')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);
-- @@
INSERT IGNORE INTO role_permissions (role_code, permission_code) VALUES
  ('CA', 'ledger.read'), ('CA', 'journal.create'), ('CA', 'journal.submit'), ('CA', 'reports.read'), ('CA', 'reports.build'),
  ('CA', 'statements.import'), ('CA', 'tax.manage'), ('CA', 'compliance.manage'), ('CA', 'assurance.read'), ('CA', 'audit.read'),
  ('CA', 'formulas.read'), ('CA', 'planning.read'), ('CA', 'corporate.read'), ('CA', 'risk.read'), ('CA', 'payroll.read'), ('CA', 'copilot.use'),
  ('MANAGEMENT_VIEWER', 'reports.read'), ('MANAGEMENT_VIEWER', 'planning.read'), ('MANAGEMENT_VIEWER', 'corporate.read'),
  ('MANAGEMENT_VIEWER', 'risk.read'), ('MANAGEMENT_VIEWER', 'deals.read'), ('MANAGEMENT_VIEWER', 'formulas.read'), ('MANAGEMENT_VIEWER', 'copilot.use');
