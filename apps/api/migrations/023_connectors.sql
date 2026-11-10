-- Connectors: one framework for every outside system. Each connection keeps its own encrypted credentials, the datasets
-- chosen from it, how their fields map, a schedule, and a log of every run. Inbound data enters through the existing
-- import pipeline, so it is validated the same way as an uploaded file and journals still need a second person.

CREATE TABLE connector_priorities (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO connector_priorities (code, label, sort_order) VALUES ('CRITICAL','Critical',1),('HIGH','High',2),('MEDIUM','Medium',3),('LOW','Low',4);
-- @@
CREATE TABLE sync_frequencies (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  minutes INT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_sync_minutes CHECK (minutes IS NULL OR minutes >= 5)
) ENGINE=InnoDB;
-- @@
INSERT INTO sync_frequencies (code, label, minutes, sort_order) VALUES
  ('MANUAL','Only when refreshed by hand',NULL,1),('HOURLY','Every hour',60,2),('DAILY','Every day',1440,3),('WEEKLY','Every week',10080,4);
-- @@
CREATE TABLE sync_targets (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  import_kind VARCHAR(24) NULL,
  columns_spec VARCHAR(255) NOT NULL,
  needs_entity TINYINT(1) NOT NULL DEFAULT 0,
  direction VARCHAR(8) NOT NULL DEFAULT 'IN',
  sort_order INT NOT NULL,
  CONSTRAINT chk_target_direction CHECK (direction IN ('IN','OUT')),
  CONSTRAINT fk_target_import_kind FOREIGN KEY (import_kind) REFERENCES import_kinds(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO sync_targets (code, label, import_kind, columns_spec, needs_entity, direction, sort_order) VALUES
  ('ACCOUNTS','Chart of accounts','ACCOUNTS','code,name,subtype',0,'IN',1),
  ('CUSTOMERS','Customers','CUSTOMERS','code,name,currency,email,tax_id,payment_terms_days',0,'IN',2),
  ('VENDORS','Vendors','VENDORS','code,name,currency,email,tax_id,payment_terms_days',0,'IN',3),
  ('OPENING_BALANCES','Opening balances','OPENING_BALANCES','date,account_code,debit,credit,description',1,'IN',4),
  ('JOURNALS','Journals','JOURNALS','journal_ref,date,narration,account_code,debit,credit,description',1,'IN',5),
  ('MARKET_PRICES','Market prices',NULL,'symbol,date,close,currency',0,'IN',6),
  ('FEED','Data delivered to a reporting tool',NULL,'',0,'OUT',7);
-- @@
CREATE TABLE connector_types (
  code VARCHAR(24) PRIMARY KEY,
  slug VARCHAR(32) NOT NULL UNIQUE,
  label VARCHAR(64) NOT NULL,
  category VARCHAR(48) NOT NULL,
  acquisition_method VARCHAR(160) NOT NULL,
  priority_code VARCHAR(16) NOT NULL,
  adapter VARCHAR(24) NOT NULL,
  auth_kind VARCHAR(16) NOT NULL,
  direction VARCHAR(8) NOT NULL DEFAULT 'IN',
  supports_incremental TINYINT(1) NOT NULL DEFAULT 0,
  supports_schedule TINYINT(1) NOT NULL DEFAULT 1,
  settings_spec TEXT NOT NULL,
  credential_spec TEXT NOT NULL,
  oauth_spec TEXT NULL,
  availability_note VARCHAR(400) NOT NULL,
  module_code VARCHAR(48) NOT NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL,
  CONSTRAINT chk_connector_auth CHECK (auth_kind IN ('OAUTH2','API_KEY','BASIC','FEED_TOKEN','FILE','NONE')),
  CONSTRAINT chk_connector_direction CHECK (direction IN ('IN','OUT')),
  CONSTRAINT fk_connector_priority FOREIGN KEY (priority_code) REFERENCES connector_priorities(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connector_datasets (
  connector_code VARCHAR(24) NOT NULL,
  code VARCHAR(24) NOT NULL,
  label VARCHAR(96) NOT NULL,
  target_code VARCHAR(24) NOT NULL,
  source_spec TEXT NOT NULL,
  default_map TEXT NOT NULL,
  sort_order INT NOT NULL,
  PRIMARY KEY (connector_code, code),
  CONSTRAINT fk_dataset_connector FOREIGN KEY (connector_code) REFERENCES connector_types(code),
  CONSTRAINT fk_dataset_target FOREIGN KEY (target_code) REFERENCES sync_targets(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connections (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NULL,
  connector_code VARCHAR(24) NOT NULL,
  name VARCHAR(96) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'NEW',
  settings TEXT NOT NULL,
  credentials_enc TEXT NULL,
  credentials_updated_at DATETIME(3) NULL,
  feed_token_hash CHAR(64) NULL,
  oauth_state CHAR(43) NULL,
  last_test_at DATETIME(3) NULL,
  last_test_ok TINYINT(1) NULL,
  last_test_message VARCHAR(500) NULL,
  last_success_at DATETIME(3) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  disconnected_at DATETIME(3) NULL,
  UNIQUE KEY uq_connection_name (tenant_id, name),
  UNIQUE KEY uq_connection_feed (feed_token_hash),
  UNIQUE KEY uq_connection_oauth (oauth_state),
  CONSTRAINT chk_connection_status CHECK (status IN ('NEW','CONNECTED','ERROR','DISCONNECTED')),
  CONSTRAINT fk_connection_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_connection_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_connection_type FOREIGN KEY (connector_code) REFERENCES connector_types(code),
  CONSTRAINT fk_connection_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connection_datasets (
  connection_id CHAR(36) NOT NULL,
  dataset_code VARCHAR(24) NOT NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  source_config TEXT NOT NULL,
  field_map TEXT NOT NULL,
  frequency_code VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  auto_commit TINYINT(1) NOT NULL DEFAULT 1,
  next_run_at DATETIME(3) NULL,
  cursor_value VARCHAR(64) NULL,
  initial_done TINYINT(1) NOT NULL DEFAULT 0,
  last_success_at DATETIME(3) NULL,
  PRIMARY KEY (connection_id, dataset_code),
  INDEX idx_dataset_due (is_enabled, next_run_at),
  CONSTRAINT fk_cds_connection FOREIGN KEY (connection_id) REFERENCES connections(id),
  CONSTRAINT fk_cds_frequency FOREIGN KEY (frequency_code) REFERENCES sync_frequencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connection_value_maps (
  connection_id CHAR(36) NOT NULL,
  column_name VARCHAR(32) NOT NULL,
  source_value VARCHAR(190) NOT NULL,
  target_value VARCHAR(64) NOT NULL,
  PRIMARY KEY (connection_id, column_name, source_value),
  CONSTRAINT fk_value_map_connection FOREIGN KEY (connection_id) REFERENCES connections(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE sync_runs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  connection_id CHAR(36) NOT NULL,
  dataset_code VARCHAR(24) NULL,
  trigger_code VARCHAR(12) NOT NULL,
  mode VARCHAR(12) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'RUNNING',
  attempt INT NOT NULL DEFAULT 1,
  retry_of CHAR(36) NULL,
  next_retry_at DATETIME(3) NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  records_read INT NOT NULL DEFAULT 0,
  records_new INT NOT NULL DEFAULT 0,
  records_skipped INT NOT NULL DEFAULT 0,
  records_failed INT NOT NULL DEFAULT 0,
  import_batch_id CHAR(36) NULL,
  cursor_before VARCHAR(64) NULL,
  cursor_after VARCHAR(64) NULL,
  error VARCHAR(1000) NULL,
  created_by CHAR(36) NULL,
  INDEX idx_run_connection (connection_id, started_at),
  INDEX idx_run_retry (status, next_retry_at),
  CONSTRAINT chk_run_trigger CHECK (trigger_code IN ('MANUAL','SCHEDULE','RETRY','INITIAL','UPLOAD','TEST','FEED')),
  CONSTRAINT chk_run_mode CHECK (mode IN ('FULL','INCREMENTAL','TEST','FEED')),
  CONSTRAINT chk_run_status CHECK (status IN ('RUNNING','SUCCEEDED','FAILED','PARTIAL')),
  CONSTRAINT fk_run_connection FOREIGN KEY (connection_id) REFERENCES connections(id),
  CONSTRAINT fk_run_batch FOREIGN KEY (import_batch_id) REFERENCES import_batches(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE sync_run_logs (
  run_id CHAR(36) NOT NULL,
  seq INT NOT NULL,
  level VARCHAR(8) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (run_id, seq),
  CONSTRAINT chk_log_level CHECK (level IN ('INFO','WARN','ERROR')),
  CONSTRAINT fk_log_run FOREIGN KEY (run_id) REFERENCES sync_runs(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connection_records (
  connection_id CHAR(36) NOT NULL,
  dataset_code VARCHAR(24) NOT NULL,
  external_id VARCHAR(190) NOT NULL,
  fingerprint CHAR(64) NOT NULL,
  run_id CHAR(36) NOT NULL,
  imported_at DATETIME(3) NOT NULL,
  PRIMARY KEY (connection_id, dataset_code, external_id),
  CONSTRAINT fk_record_connection FOREIGN KEY (connection_id) REFERENCES connections(id),
  CONSTRAINT fk_record_run FOREIGN KEY (run_id) REFERENCES sync_runs(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE market_prices (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  connection_id CHAR(36) NULL,
  symbol VARCHAR(32) NOT NULL,
  price_date DATE NOT NULL,
  close DECIMAL(19,6) NOT NULL,
  currency CHAR(3) NULL,
  source VARCHAR(96) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_market_price (tenant_id, symbol, price_date, source),
  CONSTRAINT fk_price_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_price_connection FOREIGN KEY (connection_id) REFERENCES connections(id),
  CONSTRAINT fk_price_currency FOREIGN KEY (currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('sync_max_attempts','3','Attempts for a connector sync that fails on a network or service error before it stops retrying'),
  ('sync_retry_minutes','5','Minutes before the first retry of a failed connector sync; each later retry waits twice as long'),
  ('sync_max_records','20000','Most records one connector sync reads, so a runaway source cannot fill the database'),
  ('connector_timeout_seconds','30','Seconds to wait for an outside system before a connector request fails'),
  ('connector_allow_private_hosts','0','1 lets connectors call private and local network addresses, such as Tally on the same network. Leave 0 on a shared server');
-- @@
INSERT INTO scheduled_jobs (code, label, interval_minutes, is_active) VALUES ('SYNC_CONNECTORS','Run connector syncs that are due, and their retries',5,1);
-- @@
INSERT INTO permissions (code, description) VALUES ('integrations.manage','Connect outside systems, set their mapping and schedule, and run syncs');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES ('ADMIN','integrations.manage'),('CONTROLLER','integrations.manage'),('CONTROLLER','integrations.read'),('CFO','integrations.read');
-- @@
INSERT INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included) VALUES ('connectors',NULL,'Integrations','Plug',NULL,NULL,9,0);
-- @@
UPDATE modules SET label = 'Platform Services' WHERE code = 'integrations';
-- @@
UPDATE modules SET sort_order = 10 WHERE code = 'copilot';
-- @@
UPDATE modules SET sort_order = 11 WHERE code = 'admin';
-- @@
UPDATE modules SET parent_code = 'connectors', label = 'Excel / CSV', route = '/integrations/files', sort_order = 1 WHERE code = 'data-imports';
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order, always_included) VALUES
  ('int-pdf','connectors','PDF Documents','/integrations/pdf','statements.import',2,1),
  ('int-zoho','connectors','Zoho Books','/integrations/zoho-books','integrations.read',3,0),
  ('int-tally','connectors','Tally','/integrations/tally','integrations.read',4,0),
  ('int-sap','connectors','SAP','/integrations/sap','integrations.read',5,0),
  ('int-sheets','connectors','Google Sheets','/integrations/google-sheets','integrations.read',6,0),
  ('int-powerbi','connectors','Power BI','/integrations/power-bi','integrations.read',7,0),
  ('int-market','connectors','Market Data','/integrations/market-data','integrations.read',8,0);
-- @@
UPDATE modules SET always_included = 1 WHERE code = 'data-imports';
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/connections','connectors');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code)
  SELECT p.code, m.code FROM plans p JOIN modules m ON m.code IN ('int-zoho','int-tally','int-sap','int-sheets','int-powerbi','int-market') WHERE p.is_active = 1;
-- @@
INSERT INTO connector_types (code, slug, label, category, acquisition_method, priority_code, adapter, auth_kind, direction, supports_incremental, supports_schedule, settings_spec, credential_spec, oauth_spec, availability_note, module_code, sort_order) VALUES
('FILES','files','Excel / CSV','Files','Upload and mapping','CRITICAL','files','FILE','IN',0,0,
 '[]','[]',NULL,
 'Excel workbooks (.xlsx) and CSV files. The older .xls format is not read; save it as .xlsx first.','data-imports',1),
('PDF','pdf','PDF documents','Files','Document extraction','CRITICAL','pdf','FILE','IN',0,0,
 '[]','[]',NULL,
 'Financial statements in PDF with selectable text. Scanned images are not read, because no OCR service is connected.','int-pdf',2),
('ZOHO_BOOKS','zoho-books','Zoho Books','Accounting system','API and scheduled sync','HIGH','zoho','OAUTH2','IN',1,1,
 '[{"key":"data_center","label":"Data centre","type":"select","required":true,"choices":[{"value":"com","label":"United States (zoho.com)","accounts":"https://accounts.zoho.com","api":"https://www.zohoapis.com"},{"value":"eu","label":"Europe (zoho.eu)","accounts":"https://accounts.zoho.eu","api":"https://www.zohoapis.eu"},{"value":"in","label":"India (zoho.in)","accounts":"https://accounts.zoho.in","api":"https://www.zohoapis.in"},{"value":"com.au","label":"Australia (zoho.com.au)","accounts":"https://accounts.zoho.com.au","api":"https://www.zohoapis.com.au"},{"value":"jp","label":"Japan (zoho.jp)","accounts":"https://accounts.zoho.jp","api":"https://www.zohoapis.jp"}]},{"key":"organization_id","label":"Organisation ID","type":"text","required":true,"hint":"Zoho Books, Settings, Organisation profile"}]',
 '[{"key":"client_id","label":"Client ID","hint":"Only if the platform has no Zoho client, for example a Zoho self client"},{"key":"client_secret","label":"Client secret"},{"key":"refresh_token","label":"Refresh token","hint":"Filled in when you sign in with Zoho, or paste one generated for a self client"}]',
 '{"authorize":"{accounts}/oauth/v2/auth","token":"{accounts}/oauth/v2/token","scope":"ZohoBooks.accountants.READ,ZohoBooks.contacts.READ,ZohoBooks.settings.READ","client_env":"ZOHO","extra":{"access_type":"offline","prompt":"consent"}}',
 'Uses the Zoho Books API v3. Available on Zoho Books editions with API access; the user who connects needs permission to read accounts, contacts and journals. API call limits depend on the edition.','int-zoho',3),
('TALLY','tally','Tally','Accounting system','Tally XML over HTTP, or an XML export file','HIGH','tally','NONE','IN',1,1,
 '[{"key":"mode","label":"How to reach Tally","type":"select","required":true,"choices":[{"value":"http","label":"Tally running as an XML server (port 9000)"},{"value":"file","label":"Upload an XML export from Tally"}]},{"key":"url","label":"Tally address","type":"url","hint":"For example http://192.168.1.20:9000. Tally must be open with the company loaded"},{"key":"company","label":"Company name in Tally","type":"text"},{"key":"from_date","label":"Vouchers from","type":"date","hint":"First voucher date to import"}]',
 '[]',NULL,
 'TallyPrime and Tally.ERP 9 answer XML requests when the XML server is enabled (F1 Help, Settings, Connectivity). A cloud server cannot reach Tally inside an office network without a tunnel; use an XML export file instead.','int-tally',4),
('SAP','sap','SAP','ERP','OData service or a controlled export','HIGH','odata','BASIC','IN',1,1,
 '[{"key":"service_url","label":"OData service address","type":"url","required":true,"hint":"For example https://my-host/sap/opu/odata/sap/API_JOURNALENTRYITEMBASIC_SRV"},{"key":"version","label":"OData version","type":"select","required":true,"choices":[{"value":"v2","label":"OData V2"},{"value":"v4","label":"OData V4"}]},{"key":"auth","label":"Sign-in","type":"select","required":true,"choices":[{"value":"basic","label":"Communication user and password"},{"value":"client_credentials","label":"OAuth client credentials"}]},{"key":"token_url","label":"OAuth token address","type":"url","hint":"Only for OAuth client credentials"},{"key":"sap_client","label":"SAP client","type":"text","hint":"Optional, for example 100"}]',
 '[{"key":"username","label":"User or client ID"},{"key":"password","label":"Password or client secret"}]',NULL,
 'Which OData services exist depends on the SAP product, release and the communication arrangements your SAP team activates. Give each dataset the entity set your SAP exposes. Controlled exports can be uploaded under Excel / CSV.','int-sap',5),
('GOOGLE_SHEETS','google-sheets','Google Sheets','Spreadsheet','API-based import','MEDIUM','sheets','OAUTH2','IN',0,1,
 '[{"key":"spreadsheet_id","label":"Spreadsheet ID","type":"text","required":true,"hint":"The long code in the sheet address between /d/ and /edit"}]',
 '[{"key":"api_key","label":"API key","hint":"For a sheet shared with anyone who has the link; no sign-in needed"},{"key":"client_id","label":"Client ID","hint":"Only if the platform has no Google client"},{"key":"client_secret","label":"Client secret"},{"key":"refresh_token","label":"Refresh token","hint":"Filled in when you sign in with Google"}]',
 '{"authorize":"https://accounts.google.com/o/oauth2/v2/auth","token":"https://oauth2.googleapis.com/token","api":"https://sheets.googleapis.com/v4","scope":"https://www.googleapis.com/auth/spreadsheets.readonly","client_env":"GOOGLE","extra":{"access_type":"offline","prompt":"consent"}}',
 'Uses the Google Sheets API v4, read only. The signed-in Google account must be able to open the sheet. The first row of each range is read as column names.','int-sheets',6),
('POWER_BI','power-bi','Power BI','Reporting','Data delivered to Power BI through an authenticated web feed','MEDIUM','feed','FEED_TOKEN','OUT',0,0,
 '[]','[]',NULL,
 'Power BI Desktop and the Power BI service read the feed with Get data, Web, sending the token in an Authorization header. Scheduled refresh in the Power BI service needs the feed to be reachable from the internet.','int-powerbi',7),
('MARKET_DATA','market-data','Market data','Market data','Licensed market data API','MEDIUM','market','API_KEY','IN',1,1,
 '[{"key":"provider","label":"Provider name","type":"text","required":true},{"key":"url_template","label":"Price address","type":"url","required":true,"hint":"Use {symbol} where the symbol goes, and {apikey} if the key goes in the address"},{"key":"format","label":"Response format","type":"select","required":true,"choices":[{"value":"csv","label":"CSV with a header row"},{"value":"json-array","label":"JSON list of prices"},{"value":"json-keyed","label":"JSON object keyed by date"}]},{"key":"records_path","label":"Where the prices sit in the JSON","type":"text","hint":"Dot path, for example data or Time Series (Daily)"},{"key":"date_field","label":"Date field","type":"text","required":true},{"key":"close_field","label":"Closing price field","type":"text","required":true},{"key":"key_header","label":"Header that carries the key","type":"text","hint":"Leave empty when the key is in the address"},{"key":"symbols","label":"Symbols","type":"text","required":true,"hint":"Separated by commas"},{"key":"currency","label":"Currency of the prices","type":"text"}]',
 '[{"key":"api_key","label":"API key"}]',NULL,
 'Prices come only from a provider you hold a licence for, under its terms. FinanceAI does not supply market data.','int-market',8);
-- @@
INSERT INTO connector_datasets (connector_code, code, label, target_code, source_spec, default_map, sort_order) VALUES
('FILES','ACCOUNTS','Chart of accounts','ACCOUNTS','{}','{"code":"code","name":"name","subtype":"subtype"}',1),
('FILES','CUSTOMERS','Customers','CUSTOMERS','{}','{"code":"code","name":"name","currency":"currency","email":"email","tax_id":"tax_id","payment_terms_days":"payment_terms_days"}',2),
('FILES','VENDORS','Vendors','VENDORS','{}','{"code":"code","name":"name","currency":"currency","email":"email","tax_id":"tax_id","payment_terms_days":"payment_terms_days"}',3),
('FILES','OPENING_BALANCES','Opening balances','OPENING_BALANCES','{}','{"date":"date","account_code":"account_code","debit":"debit","credit":"credit","description":"description"}',4),
('FILES','JOURNALS','Journals','JOURNALS','{}','{"journal_ref":"journal_ref","date":"date","narration":"narration","account_code":"account_code","debit":"debit","credit":"credit","description":"description"}',5),
('ZOHO_BOOKS','ACCOUNTS','Chart of accounts','ACCOUNTS','{"path":"chartofaccounts","list_key":"chartofaccounts","id":"account_id","modified":"last_modified_time"}','{"code":"account_code","name":"account_name","subtype":"account_type"}',1),
('ZOHO_BOOKS','CUSTOMERS','Customers','CUSTOMERS','{"path":"contacts","list_key":"contacts","query":{"contact_type":"customer"},"id":"contact_id","modified":"last_modified_time"}','{"code":"contact_id","name":"contact_name","currency":"currency_code","email":"email","payment_terms_days":"payment_terms"}',2),
('ZOHO_BOOKS','VENDORS','Vendors','VENDORS','{"path":"contacts","list_key":"contacts","query":{"contact_type":"vendor"},"id":"contact_id","modified":"last_modified_time"}','{"code":"contact_id","name":"contact_name","currency":"currency_code","email":"email","payment_terms_days":"payment_terms"}',3),
('ZOHO_BOOKS','JOURNALS','Manual journals','JOURNALS','{"path":"journals","list_key":"journals","id":"journal_id","modified":"last_modified_time","detail":{"path":"journals/{id}","key":"journal"},"lines":{"key":"line_items","side":"debit_or_credit","amount":"amount","debit_value":"debit"}}','{"journal_ref":"journal_number","date":"journal_date","narration":"notes","account_code":"line.account_name","debit":"line._debit","credit":"line._credit","description":"line.description"}',4),
('TALLY','ACCOUNTS','Ledgers','ACCOUNTS','{"collection":"Ledger","fetch":"NAME,PARENT,GUID,ALTERID","id":"GUID","modified":"ALTERID"}','{"code":"NAME","name":"NAME","subtype":"PARENT"}',1),
('TALLY','CUSTOMERS','Sundry debtors','CUSTOMERS','{"collection":"Ledger","fetch":"NAME,PARENT,GUID,ALTERID,EMAIL,CURRENCYNAME","id":"GUID","modified":"ALTERID","where":{"PARENT":"Sundry Debtors"}}','{"code":"NAME","name":"NAME","currency":"CURRENCYNAME","email":"EMAIL"}',2),
('TALLY','VENDORS','Sundry creditors','VENDORS','{"collection":"Ledger","fetch":"NAME,PARENT,GUID,ALTERID,EMAIL,CURRENCYNAME","id":"GUID","modified":"ALTERID","where":{"PARENT":"Sundry Creditors"}}','{"code":"NAME","name":"NAME","currency":"CURRENCYNAME","email":"EMAIL"}',3),
('TALLY','JOURNALS','Vouchers','JOURNALS','{"collection":"Voucher","fetch":"DATE,VOUCHERNUMBER,VOUCHERTYPENAME,NARRATION,GUID,ALTERID,ALLLEDGERENTRIES.LIST","id":"GUID","modified":"ALTERID","dated":true,"lines":{"key":"ALLLEDGERENTRIES.LIST","signed":"AMOUNT","negative_is":"DEBIT"}}','{"journal_ref":"VOUCHERNUMBER","date":"DATE","narration":"NARRATION","account_code":"line.LEDGERNAME","debit":"line._debit","credit":"line._credit"}',4),
('SAP','ACCOUNTS','G/L accounts','ACCOUNTS','{"entity_set":"","id":"GLAccount"}','{"code":"GLAccount","name":"GLAccountName","subtype":"GLAccountType"}',1),
('SAP','CUSTOMERS','Customers','CUSTOMERS','{"entity_set":"","id":"Customer"}','{"code":"Customer","name":"CustomerName","currency":"Currency"}',2),
('SAP','VENDORS','Suppliers','VENDORS','{"entity_set":"","id":"Supplier"}','{"code":"Supplier","name":"SupplierName","currency":"Currency"}',3),
('SAP','JOURNALS','Journal entry items','JOURNALS','{"entity_set":"","id":"AccountingDocument","line_rows":true,"modified":"LastChangeDateTime","lines":{"side":"DebitCreditCode","amount":"AmountInCompanyCodeCurrency","debit_value":"S","absolute":true}}','{"journal_ref":"AccountingDocument","date":"PostingDate","narration":"AccountingDocumentHeaderText","account_code":"GLAccount","debit":"_debit","credit":"_credit","description":"DocumentItemText"}',4),
('GOOGLE_SHEETS','ACCOUNTS','Chart of accounts','ACCOUNTS','{"range_required":true}','{"code":"code","name":"name","subtype":"subtype"}',1),
('GOOGLE_SHEETS','CUSTOMERS','Customers','CUSTOMERS','{"range_required":true}','{"code":"code","name":"name","currency":"currency","email":"email","tax_id":"tax_id","payment_terms_days":"payment_terms_days"}',2),
('GOOGLE_SHEETS','VENDORS','Vendors','VENDORS','{"range_required":true}','{"code":"code","name":"name","currency":"currency","email":"email","tax_id":"tax_id","payment_terms_days":"payment_terms_days"}',3),
('GOOGLE_SHEETS','OPENING_BALANCES','Opening balances','OPENING_BALANCES','{"range_required":true}','{"date":"date","account_code":"account_code","debit":"debit","credit":"credit","description":"description"}',4),
('GOOGLE_SHEETS','JOURNALS','Journals','JOURNALS','{"range_required":true}','{"journal_ref":"journal_ref","date":"date","narration":"narration","account_code":"account_code","debit":"debit","credit":"credit","description":"description"}',5),
('POWER_BI','ACCOUNTS','Chart of accounts','FEED','{"feed":"accounts"}','{}',1),
('POWER_BI','TRIAL_BALANCE','Trial balance by period','FEED','{"feed":"trial_balance"}','{}',2),
('POWER_BI','GENERAL_LEDGER','Posted ledger lines','FEED','{"feed":"general_ledger"}','{}',3),
('MARKET_DATA','DAILY_PRICES','Daily closing prices','MARKET_PRICES','{}','{"symbol":"symbol","date":"date","close":"close","currency":"currency"}',1);
-- @@
INSERT INTO master_groups (code, label, sort_order) VALUES ('INTEGRATIONS','Integrations',12);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('connector_types','INTEGRATIONS','Connectors','Each outside system: how data is obtained, its priority, the settings and credentials it asks for, and its availability note.','EDIT','code,slug,adapter,auth_kind,direction,module_code',1),
  ('connector_datasets','INTEGRATIONS','Connector datasets','What each connector can bring in, where it lands, where it is read from and the default field mapping.','EDIT','connector_code,code,target_code',2),
  ('sync_targets','INTEGRATIONS','Sync targets','Where synced data lands and the columns it needs.','EDIT','code,import_kind,columns_spec,needs_entity,direction',3),
  ('sync_frequencies','INTEGRATIONS','Sync frequencies','How often a scheduled sync may run.','FULL','',4),
  ('connector_priorities','INTEGRATIONS','Connector priorities','Priority labels for connectors.','FULL','',5);
