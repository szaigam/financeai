-- Ensure the standard chart of accounts includes a Short-term debt account (2410), so roles without
-- permission to create accounts (e.g. Accountant / CFO) can auto-map Short-term debt lines directly.
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag)
VALUES ('STANDARD', '2410', 'Short-term debt', 'SHORT_TERM_DEBT', 'FINANCING')
ON DUPLICATE KEY UPDATE subtype = VALUES(subtype), cash_flow_tag = VALUES(cash_flow_tag);
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t
  JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code = '2410'
  WHERE NOT EXISTS (
    SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND (a.code = x.code OR a.subtype = 'SHORT_TERM_DEBT')
  );
