-- QuickBooks and Xero official accounting connectors
INSERT IGNORE INTO modules (code, parent_code, label, route, permission_code, sort_order, always_included) VALUES
  ('int-quickbooks','connectors','QuickBooks Online','/integrations/quickbooks','integrations.read',9,0),
  ('int-xero','connectors','Xero','/integrations/xero','integrations.read',10,0);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code)
  SELECT p.code, m.code FROM plans p JOIN modules m ON m.code IN ('int-quickbooks','int-xero') WHERE p.is_active = 1;
-- @@
INSERT IGNORE INTO connector_types (code, slug, label, category, acquisition_method, priority_code, adapter, auth_kind, direction, supports_incremental, supports_schedule, settings_spec, credential_spec, oauth_spec, availability_note, module_code, sort_order) VALUES
('QUICKBOOKS','quickbooks','QuickBooks Online','Accounting','OAuth 2.0 API','CRITICAL','quickbooks','OAUTH2','IN',1,1,
 '[{"key":"realm_id","label":"QuickBooks Company ID (Realm ID)","required":true}]',
 '[{"key":"refresh_token","label":"OAuth Refresh Token","secret":true,"required":true}]',
 '{"auth":"https://appcenter.intuit.com/connect/oauth2","token":"https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer","api":"https://quickbooks.api.intuit.com/v3/company"}',
 'Live automated synchronization with QuickBooks Online via official Intuit API.','int-quickbooks',9),
('XERO','xero','Xero','Accounting','OAuth 2.0 API','CRITICAL','xero','OAUTH2','IN',1,1,
 '[{"key":"xero_tenant_id","label":"Xero Tenant ID","required":true}]',
 '[{"key":"refresh_token","label":"OAuth Refresh Token","secret":true,"required":true}]',
 '{"auth":"https://login.xero.com/identity/connect/authorize","token":"https://identity.xero.com/connect/token","api":"https://api.xero.com/api.xro/2.0"}',
 'Live automated synchronization with Xero via official Xero Accounting API.','int-xero',10);
-- @@
INSERT IGNORE INTO connector_datasets (connector_code, code, label, target_code, source_spec, default_map, sort_order) VALUES
('QUICKBOOKS','ACCOUNTS','Chart of accounts','ACCOUNTS','{"entity":"Account"}','{"code":"AcctNum","name":"Name","subtype":"AccountType"}',1),
('QUICKBOOKS','CUSTOMERS','Customers','CUSTOMERS','{"entity":"Customer"}','{"code":"Id","name":"DisplayName","email":"PrimaryEmailAddr.Address"}',2),
('QUICKBOOKS','VENDORS','Vendors','VENDORS','{"entity":"Vendor"}','{"code":"Id","name":"DisplayName","email":"PrimaryEmailAddr.Address"}',3),
('QUICKBOOKS','JOURNALS','Journal entries','JOURNALS','{"entity":"JournalEntry"}','{"journal_ref":"DocNumber","date":"TxnDate","narration":"PrivateNote"}',4),
('XERO','ACCOUNTS','Chart of accounts','ACCOUNTS','{"endpoint":"Accounts","id":"AccountID"}','{"code":"Code","name":"Name","subtype":"Type"}',1),
('XERO','CUSTOMERS','Customers','CUSTOMERS','{"endpoint":"Contacts","id":"ContactID"}','{"code":"ContactNumber","name":"Name","email":"EmailAddress"}',2),
('XERO','JOURNALS','Journals','JOURNALS','{"endpoint":"Journals","id":"JournalID"}','{"journal_ref":"JournalNumber","date":"JournalDate","narration":"Reference"}',3);
