-- 086_navigation_views_and_preferences.sql
-- 1. Menu items that are views of one page carry the view in their route, the convention already used for
--    /investment-banking/deals?view=mna. Without it, three menu labels opened the same screen in the same state.
--    Migration 084 is not edited: it is applied on live; this corrects its routes forward.
-- 2. Favourites and recently visited menu items, kept per user on the server.
-- 3. Convergence: 084's file was edited after live applied it, so a fresh install gave six routes that differ from
--    live (FP&A under /fpa versus /finance; custom reports under /analytics versus /intelligence). These rows are set
--    explicitly here, so live and a fresh install end in the same state. FP&A takes the canonical /fpa namespace;
--    the older /finance addresses stay served by aliases in apps/web/src/lib/routes.ts.

UPDATE modules SET route = '/fpa' WHERE code = 'fpa';
-- @@
UPDATE modules SET route = '/fpa/budgets' WHERE code = 'budgeting';
-- @@
UPDATE modules SET route = '/fpa/forecasts' WHERE code = 'forecasting';
-- @@
UPDATE modules SET route = '/fpa/planning' WHERE code = 'planning';
-- @@
UPDATE modules SET route = '/fpa/scenarios' WHERE code = 'scenarios';
-- @@
UPDATE modules SET route = '/intelligence/reports' WHERE code = 'custom-reports';
-- @@

UPDATE modules SET route = '/investment-banking/deals?view=mna' WHERE code = 'mna';
-- @@
UPDATE modules SET route = '/investment-banking/deals?view=closed' WHERE code = 'transactions';
-- @@
UPDATE modules SET route = '/intelligence/reports?view=analytics' WHERE code = 'fin-analytics';
-- @@
UPDATE modules SET route = '/intelligence/reports?view=kpi' WHERE code = 'kpi-monitoring';
-- @@
UPDATE modules SET route = '/automation?view=rules' WHERE code = 'rules';
-- @@
UPDATE modules SET route = '/automation?view=jobs' WHERE code = 'jobs';
-- @@
UPDATE modules SET route = '/automation?view=approvals' WHERE code = 'approval-flows';
-- @@
UPDATE modules SET route = '/automation?view=exceptions' WHERE code = 'exceptions';
-- @@
UPDATE modules SET route = '/risk/compliance?view=regulatory' WHERE code = 'regulatory';
-- @@
UPDATE modules SET route = '/intelligence/assistant?persona=cfo' WHERE code = 'ai-cfo';
-- @@
UPDATE modules SET route = CONCAT('/intelligence/assistant?persona=', CASE code
    WHEN 'ai-accountant' THEN 'accountant' WHEN 'ai-analyst' THEN 'analyst' WHEN 'ai-fpa' THEN 'fpa'
    WHEN 'ai-controller' THEN 'controller' WHEN 'ai-auditor' THEN 'auditor' WHEN 'ai-tax' THEN 'tax'
    WHEN 'ai-treasury' THEN 'treasury' WHEN 'ai-valuation' THEN 'valuation' WHEN 'ai-banking' THEN 'banking'
    WHEN 'ai-risk' THEN 'risk' WHEN 'ai-cost' THEN 'cost_accountant' WHEN 'ai-working-capital' THEN 'working_capital' END)
  WHERE code IN ('ai-accountant','ai-analyst','ai-fpa','ai-controller','ai-auditor','ai-tax','ai-treasury','ai-valuation','ai-banking','ai-risk','ai-cost','ai-working-capital');
-- @@
CREATE TABLE user_navigation_items (
  user_id CHAR(36) NOT NULL,
  kind VARCHAR(12) NOT NULL,
  module_code VARCHAR(48) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  touched_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, kind, module_code),
  INDEX idx_nav_items_tenant (tenant_id),
  INDEX idx_nav_items_recent (user_id, kind, touched_at),
  CONSTRAINT chk_nav_item_kind CHECK (kind IN ('FAVOURITE','RECENT')),
  CONSTRAINT fk_nav_item_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_nav_item_module FOREIGN KEY (module_code) REFERENCES modules(code) ON DELETE CASCADE
) ENGINE=InnoDB;
-- @@
INSERT IGNORE INTO platform_settings (setting_key, value, description) VALUES
  ('nav_recent_limit', '8', 'Recently visited menu items kept per user'),
  ('nav_favourite_limit', '20', 'Favourite menu items a user may pin');
