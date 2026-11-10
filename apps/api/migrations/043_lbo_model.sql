-- A model can belong to a deal, so a deal's valuation, LBO, peers and precedents are read together.
ALTER TABLE finance_models ADD COLUMN deal_id CHAR(36) NULL AFTER entity_id,
  ADD CONSTRAINT fk_model_deal FOREIGN KEY (deal_id) REFERENCES deals(id), ADD INDEX ix_model_deal (deal_id, kind_code);
-- @@
-- The buyout model now takes debt by tranche, tax with losses carried forward, reinvestment, a cash sweep, scenarios and a
-- sensitivity grid, replacing the single-tranche cash-conversion version. No LBO model had been saved, so none needs converting.
UPDATE model_kinds SET fields_json = '[
 {"key":"entry_ebitda","label":"Entry (LTM) EBITDA","type":"amount"},
 {"key":"entry_multiple","label":"Entry EV / EBITDA","type":"number"},
 {"key":"fees_rate","label":"Transaction fees % of price","type":"percent","optional":true},
 {"key":"tranches","label":"Debt tranches, most senior first","type":"rows","columns":[{"key":"name","label":"Tranche"},{"key":"multiple","label":"x EBITDA"},{"key":"rate","label":"Interest %"},{"key":"amortisation","label":"Scheduled repayment % a year"}]},
 {"key":"holding_years","label":"Holding period, years","type":"number"},
 {"key":"ebitda_growth","label":"EBITDA growth %","type":"series","hint":"One rate for every year, or one per year held, such as 12, 12, 11, 10, 10"},
 {"key":"da_rate","label":"Depreciation and amortisation % of EBITDA","type":"percent","optional":true},
 {"key":"capex_rate","label":"Capital spending % of EBITDA","type":"percent","optional":true},
 {"key":"nwc_rate","label":"Working capital investment % of EBITDA growth","type":"percent","optional":true},
 {"key":"tax_rate","label":"Tax rate %","type":"percent","optional":true},
 {"key":"cash_sweep","label":"Cash sweep % of free cash after scheduled repayments","type":"percent","optional":true,"hint":"Leave blank to sweep all of it"},
 {"key":"exit_multiple","label":"Exit EV / EBITDA","type":"number"},
 {"key":"scenarios","label":"Other scenarios","type":"rows","optional":true,"columns":[{"key":"name","label":"Scenario"},{"key":"ebitda_growth","label":"EBITDA growth %"},{"key":"exit_multiple","label":"Exit multiple"}]},
 {"key":"sensitivity_multiple_step","label":"Sensitivity step for exit multiple","type":"number","optional":true,"hint":"Defaults to 1.0x"},
 {"key":"sensitivity_growth_step","label":"Sensitivity step for EBITDA growth %","type":"percent","optional":true,"hint":"Defaults to 2 points"}
]' WHERE code = 'lbo';
