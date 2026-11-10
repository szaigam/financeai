-- Data behind the Finance Overview, FP&A and Subscription pages.
--
-- finance_summary_lines: the measures the Finance Overview's statement summary compares, in order, with their wording.
-- Measures are names the calculation engine knows (overview _measures); an unknown one shows as not available.
CREATE TABLE finance_summary_lines (
  measure VARCHAR(48) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO finance_summary_lines (measure, label, sort_order) VALUES
  ('revenue','Revenue',1),('gross_profit','Gross profit',2),('operating_expenses','Operating expenses',3),('ebitda','EBITDA',4),
  ('net_income','Net income',5),('operating_cash_flow','Operating cash flow',6),('cash','Cash',7),('receivables','Receivables',8),
  ('inventory','Inventory',9),('payables','Payables',10),('total_assets','Total assets',11),('total_liabilities','Total liabilities',12),
  ('equity','Total equity',13),('total_debt','Total debt',14);
-- @@
-- FP&A views: which measures the page's cards show and which panels it shows, so a CFO, an accountant and a finance
-- team each see what they work with. Panels: trend, insights, plan_vs_actual, scenarios, drivers, shortcuts.
CREATE TABLE fpa_views (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL,
  measures VARCHAR(255) NOT NULL,
  sections VARCHAR(255) NOT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO fpa_views (code, label, description, measures, sections, is_custom, sort_order) VALUES
  ('CFO','CFO view','Executive KPIs, performance and planning','revenue,gross_profit,ebitda,net_income','trend,insights,plan_vs_actual,scenarios,drivers,shortcuts',FALSE,1),
  ('CA','CA view','Compliance, reporting and variance analysis','revenue,operating_expenses,net_income','plan_vs_actual,drivers,trend,insights',FALSE,2),
  ('FINANCE','Finance team view','Detailed analysis, budgets and forecasts','revenue,gross_profit,operating_expenses,ebitda,net_income','trend,plan_vs_actual,drivers,scenarios,insights,shortcuts',FALSE,3),
  ('CUSTOM','Custom view','Configure your own FP&A view','revenue,ebitda,net_income','trend,plan_vs_actual,insights',TRUE,4);
-- @@
-- The view each platform role opens with. A user's own choice, kept in user_fpa_views, wins.
CREATE TABLE role_fpa_views (
  role_code VARCHAR(32) PRIMARY KEY,
  view_code VARCHAR(24) NOT NULL,
  CONSTRAINT fk_rfv_role FOREIGN KEY (role_code) REFERENCES roles(code),
  CONSTRAINT fk_rfv_view FOREIGN KEY (view_code) REFERENCES fpa_views(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO role_fpa_views (role_code, view_code) VALUES
  ('CFO','CFO'),('ADMIN','FINANCE'),('CONTROLLER','FINANCE'),('ACCOUNTANT','FINANCE'),('AUDITOR','CA');
-- @@
CREATE TABLE user_fpa_views (
  user_id CHAR(36) PRIMARY KEY,
  view_code VARCHAR(24) NOT NULL,
  measures VARCHAR(255) NULL,
  sections VARCHAR(255) NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_ufv_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ufv_view FOREIGN KEY (view_code) REFERENCES fpa_views(code)
) ENGINE=InnoDB;
-- @@
ALTER TABLE plans ADD COLUMN is_recommended BOOLEAN NOT NULL DEFAULT FALSE;
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('fpa_forecast_months','6','Months of forecast the FP&A chart shows after the current period'),
  ('fpa_driver_count','4','Accounts listed on FP&A as the largest differences from budget');
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('finance_summary_lines','PLANNING','Finance overview summary lines','Measures in the Finance Overview statement summary, their wording and order.','EDIT','measure',30),
  ('fpa_views','PLANNING','FP&A views','What each FP&A view shows: the measures on its cards and its panels.','EDIT','code,is_custom',31),
  ('role_fpa_views','PLANNING','FP&A view by role','The FP&A view each role opens with.','FULL','',32);
