-- The three-statement model now takes growth by year, labels financial years, gives earnings per share, a revenue mix and
-- scenarios, and is the basis of the financial and cash flow forecasting pages.
UPDATE model_kinds SET fields_json = '[
 {"key":"first_year","label":"First financial year forecast, such as 2026","type":"number","optional":true},
 {"key":"years","label":"Years","type":"number"},
 {"key":"base_revenue","label":"Base-year revenue","type":"amount"},
 {"key":"revenue_growth","label":"Revenue growth %","type":"series","hint":"One rate for every year, or one per year"},
 {"key":"cost_of_sales_rate","label":"Cost of sales % of revenue","type":"percent"},
 {"key":"operating_cost_rate","label":"Operating costs % of revenue","type":"percent"},
 {"key":"tax_rate","label":"Tax rate %","type":"percent"},
 {"key":"capex_rate","label":"Capital spending % of revenue","type":"percent"},
 {"key":"depreciation_rate","label":"Depreciation % of opening fixed assets","type":"percent"},
 {"key":"interest_rate","label":"Interest rate % on opening debt","type":"percent"},
 {"key":"dividend_payout","label":"Dividend payout %","type":"percent","optional":true},
 {"key":"receivable_days","label":"Receivable days","type":"number"},
 {"key":"inventory_days","label":"Inventory days","type":"number"},
 {"key":"payable_days","label":"Payable days","type":"number"},
 {"key":"opening_cash","label":"Opening cash","type":"amount"},
 {"key":"opening_receivables","label":"Opening receivables","type":"amount"},
 {"key":"opening_inventory","label":"Opening inventory","type":"amount"},
 {"key":"opening_fixed_assets","label":"Opening fixed assets","type":"amount"},
 {"key":"opening_payables","label":"Opening payables","type":"amount"},
 {"key":"opening_debt","label":"Opening debt","type":"amount"},
 {"key":"annual_debt_repayment","label":"Annual debt repayment","type":"amount","optional":true},
 {"key":"shares_outstanding","label":"Shares outstanding, for earnings per share","type":"number","optional":true},
 {"key":"revenue_mix","label":"Revenue mix in the final year","type":"rows","optional":true,"columns":[{"key":"name","label":"Revenue stream"},{"key":"share","label":"Share %"}]},
 {"key":"scenarios","label":"Other scenarios","type":"rows","optional":true,"columns":[{"key":"name","label":"Scenario"},{"key":"revenue_growth","label":"Revenue growth %"},{"key":"operating_cost_rate","label":"Operating costs % (blank keeps base)"}]}
]' WHERE code = 'projection';
