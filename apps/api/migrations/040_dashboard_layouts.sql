-- Dashboards people can arrange. dashboard_widgets is the catalogue of panels each dashboard offers, with its wording,
-- default width (columns of three), default order and whether it shows by default. dashboard_layouts keeps a layout
-- per person, or one for the organisation (scope_key 'ORGANISATION'); a person's own layout wins, then the
-- organisation's, then the catalogue's defaults.
CREATE TABLE dashboard_widgets (
  dashboard_code VARCHAR(24) NOT NULL,
  code VARCHAR(32) NOT NULL,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL,
  default_size TINYINT NOT NULL DEFAULT 1,
  default_order INT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT TRUE,
  permission_code VARCHAR(48) NULL,
  PRIMARY KEY (dashboard_code, code),
  CONSTRAINT chk_widget_size CHECK (default_size BETWEEN 1 AND 3),
  CONSTRAINT fk_widget_permission FOREIGN KEY (permission_code) REFERENCES permissions(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO dashboard_widgets (dashboard_code, code, label, description, default_size, default_order, is_default, permission_code) VALUES
  ('WORKSPACE','trend','Revenue & expenses trend','Revenue, expenses and gross profit by month, quarter or year.',1,1,TRUE,NULL),
  ('WORKSPACE','margins','Profitability analysis','Gross, EBITDA and net margin against the previous range.',1,2,TRUE,NULL),
  ('WORKSPACE','insights','Financial insights','Rule-based observations and recommended actions.',1,3,TRUE,NULL),
  ('WORKSPACE','cash_bridge','Cash flow analysis','Operating, investing and financing flows to the net change in cash.',1,4,TRUE,NULL),
  ('WORKSPACE','cash_runway','Cash & liquidity','Closing cash by month and the runway at the current rate.',1,5,TRUE,NULL),
  ('WORKSPACE','health','Financial health score','Weighted score from the health components.',1,6,TRUE,NULL),
  ('WORKSPACE','assets_liabilities','Assets vs liabilities','Month-end total assets and total liabilities.',1,7,TRUE,NULL),
  ('WORKSPACE','working_capital','Working capital','Current assets less current liabilities, with liquidity ratios.',1,8,TRUE,NULL),
  ('WORKSPACE','aging','A/R & A/P aging','Open invoices and bills by days overdue.',1,9,TRUE,'ledger.read'),
  ('WORKSPACE','data_quality','Data quality & reconciliation','Approvals, bank matching, months with figures and integrations.',1,10,TRUE,NULL);
-- @@
CREATE TABLE dashboard_layouts (
  dashboard_code VARCHAR(24) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  scope_key VARCHAR(36) NOT NULL,
  layout TEXT NOT NULL,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (dashboard_code, tenant_id, scope_key),
  CONSTRAINT fk_layout_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('dashboard_widgets','ACCESS','Dashboard panels','The panels each dashboard offers, their wording, default width and order, and the permission needed to see them.','EDIT','dashboard_code,code',30);
