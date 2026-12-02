-- The report builder's catalogue. Each source names its columns, which of them are amounts (added up when grouping or
-- combining companies, compared against a prior period, usable in calculated fields), the column that identifies a
-- line across periods and companies, and where a line opens for drill-down ({column} is filled from the line).
ALTER TABLE report_sources
  MODIFY columns_spec VARCHAR(500) NOT NULL,
  ADD COLUMN numeric_spec VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN key_column VARCHAR(64) NULL,
  ADD COLUMN drill_route VARCHAR(160) NULL;
-- @@
ALTER TABLE report_definitions
  MODIFY columns_json VARCHAR(2000) NOT NULL,
  ADD COLUMN config_json JSON NULL;
-- @@
INSERT INTO report_sources (code, label, columns_spec, sort_order, numeric_spec, key_column, drill_route) VALUES
  ('TRIAL_BALANCE','Trial balance','code,name,type,closing_debit,closing_credit',1,'closing_debit,closing_credit','code','/accounts/ledger?account={account_id}'),
  ('INCOME_STATEMENT','Income statement','label,current,comparative',2,'current,comparative','label','/accounts/ledger?account={account_id}'),
  ('BALANCE_SHEET','Balance sheet','label,current,comparative',3,'current,comparative','label','/accounts/ledger?account={account_id}'),
  ('CASH_FLOW','Cash flow statement','label,current,comparative',4,'current,comparative','label',NULL),
  ('GENERAL_LEDGER','General ledger','journal_date,number,reference,narration,source,code,name,type,debit,credit,net,currency',5,'debit,credit,net','journal_id','/accounts/journals/{journal_id}'),
  ('AR_AGING','Receivables ageing','number,party,type,document_date,due_date,days_overdue,bucket,outstanding',6,'days_overdue,outstanding','document_id','/ledgers/{ledger}'),
  ('AP_AGING','Payables ageing','number,party,type,document_date,due_date,days_overdue,bucket,outstanding',7,'days_overdue,outstanding','document_id','/ledgers/{ledger}'),
  ('FIXED_ASSETS','Fixed asset register','code,name,class,in_service_date,status,cost,accumulated_depreciation,net_book_value',8,'cost,accumulated_depreciation,net_book_value','code','/assets'),
  ('INVENTORY','Inventory valuation','sku,name,warehouse,unit,quantity,unit_cost,value,nrv_shortfall',9,'quantity,unit_cost,value,nrv_shortfall','sku','/inventory'),
  ('BANK_BALANCES','Bank balances','name,account_number,account_code,currency,book_balance,book_balance_base,statement_balance',10,'book_balance,book_balance_base,statement_balance','account_code','/banking'),
  ('DEBT_FACILITIES','Debt facilities','code,name,lender,limit_amount,outstanding,undrawn,accrued_interest,maturity_date',11,'limit_amount,outstanding,undrawn,accrued_interest','code','/treasury/facilities'),
  ('CASH_FORECAST','13-week cash forecast','week,start,end,opening,inflows,outflows,net,closing,status',12,'opening,inflows,outflows,net,closing','week','/treasury/forecast'),
  ('RATIOS','Financial ratios','label,category,value,comparative,unit,status',13,'value,comparative','ratio_key','/analysis/ratios'),
  ('BUDGET_VARIANCE','Budget against actual','code,name,group,plan,actual,variance,variance_percent,direction',14,'plan,actual,variance,variance_percent','code','/accounts/ledger?account={account_id}'),
  ('RISK_REGISTER','Risk register','code,title,category,likelihood,impact,score,owner,open',15,'likelihood,impact,score','code','/risk'),
  ('VALUATION','Valuations','name,method,kind,version,enterprise_value,equity_value,weight',16,'enterprise_value,equity_value,weight','name','/corporate/football-field')
ON DUPLICATE KEY UPDATE label = VALUES(label), columns_spec = VALUES(columns_spec), sort_order = VALUES(sort_order),
  numeric_spec = VALUES(numeric_spec), key_column = VALUES(key_column), drill_route = VALUES(drill_route);
