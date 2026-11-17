-- 089_model_field_sources.sql
-- Each model form field that the company's own figures can answer names its source, so "Fill from the ledger" is data:
--   measure:<key>     a ledger measure from the engine (revenue, ebitda, net_income, total_debt, net_debt, ...)
--   assumption:<col>  a column of entity_financial_assumptions (fractions shown as percentages on % fields)
--   derived:<name>    a rate the engine works out from those (effective_tax_rate, cost_of_debt, market_capitalisation)
-- Fields about another company (a target's figures, an offer) have no source and stay the user's to enter.
-- Forward-only and repeatable: a kind that already names sources is left alone.

UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"acquirer_net_income",', '{"key":"acquirer_net_income","source":"measure:net_income",'), '{"key":"acquirer_shares",', '{"key":"acquirer_shares","source":"assumption:shares_outstanding",'), '{"key":"acquirer_share_price",', '{"key":"acquirer_share_price","source":"assumption:share_price",'), '{"key":"cost_of_debt",', '{"key":"cost_of_debt","source":"derived:cost_of_debt",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",')
WHERE code = 'merger' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"risk_free_rate",', '{"key":"risk_free_rate","source":"assumption:risk_free_rate",'), '{"key":"beta",', '{"key":"beta","source":"assumption:equity_beta",'), '{"key":"equity_risk_premium",', '{"key":"equity_risk_premium","source":"assumption:equity_risk_premium",'), '{"key":"pre_tax_cost_of_debt",', '{"key":"pre_tax_cost_of_debt","source":"derived:cost_of_debt",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",'), '{"key":"equity_value",', '{"key":"equity_value","source":"derived:market_capitalisation",'), '{"key":"debt_value",', '{"key":"debt_value","source":"measure:total_debt",')
WHERE code = 'wacc' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"risk_free_rate",', '{"key":"risk_free_rate","source":"assumption:risk_free_rate",'), '{"key":"equity_beta",', '{"key":"equity_beta","source":"assumption:equity_beta",'), '{"key":"equity_risk_premium",', '{"key":"equity_risk_premium","source":"assumption:equity_risk_premium",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",'), '{"key":"equity_value",', '{"key":"equity_value","source":"derived:market_capitalisation",'), '{"key":"debt_value",', '{"key":"debt_value","source":"measure:total_debt",')
WHERE code = 'capital-structure' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(fields_json, '{"key":"terminal_growth",', '{"key":"terminal_growth","source":"assumption:terminal_growth_rate",'), '{"key":"net_debt",', '{"key":"net_debt","source":"measure:net_debt",'), '{"key":"shares_outstanding",', '{"key":"shares_outstanding","source":"assumption:shares_outstanding",')
WHERE code = 'dcf' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"target_revenue",', '{"key":"target_revenue","source":"measure:revenue",'), '{"key":"target_ebitda",', '{"key":"target_ebitda","source":"measure:ebitda",'), '{"key":"target_ebit",', '{"key":"target_ebit","source":"measure:ebit",'), '{"key":"target_net_income",', '{"key":"target_net_income","source":"measure:net_income",'), '{"key":"net_debt",', '{"key":"net_debt","source":"measure:net_debt",'), '{"key":"shares_outstanding",', '{"key":"shares_outstanding","source":"assumption:shares_outstanding",')
WHERE code = 'comps' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"target_revenue",', '{"key":"target_revenue","source":"measure:revenue",'), '{"key":"target_ebitda",', '{"key":"target_ebitda","source":"measure:ebitda",'), '{"key":"target_ebit",', '{"key":"target_ebit","source":"measure:ebit",'), '{"key":"target_net_income",', '{"key":"target_net_income","source":"measure:net_income",'), '{"key":"net_debt",', '{"key":"net_debt","source":"measure:net_debt",'), '{"key":"shares_outstanding",', '{"key":"shares_outstanding","source":"assumption:shares_outstanding",')
WHERE code = 'precedents' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(fields_json, '{"key":"entry_ebitda",', '{"key":"entry_ebitda","source":"measure:ebitda",'), '{"key":"entry_revenue",', '{"key":"entry_revenue","source":"measure:revenue",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",')
WHERE code = 'lbo' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(fields_json, '{"key":"net_debt",', '{"key":"net_debt","source":"measure:net_debt",'), '{"key":"shares_outstanding",', '{"key":"shares_outstanding","source":"assumption:shares_outstanding",')
WHERE code = 'sotp' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"ebitda",', '{"key":"ebitda","source":"measure:ebitda",'), '{"key":"total_debt",', '{"key":"total_debt","source":"measure:total_debt",'), '{"key":"existing_interest",', '{"key":"existing_interest","source":"measure:finance_cost",'), '{"key":"existing_shares",', '{"key":"existing_shares","source":"assumption:shares_outstanding",'), '{"key":"expected_ebit",', '{"key":"expected_ebit","source":"measure:ebit",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",')
WHERE code = 'debt-financing' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"nopat",', '{"key":"nopat","source":"measure:nopat",'), '{"key":"invested_capital",', '{"key":"invested_capital","source":"measure:invested_capital",'), '{"key":"market_cap",', '{"key":"market_cap","source":"derived:market_capitalisation",'), '{"key":"book_equity",', '{"key":"book_equity","source":"measure:total_equity",')
WHERE code = 'eva' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(fields_json, '{"key":"nopat",', '{"key":"nopat","source":"measure:nopat",'), '{"key":"invested_capital",', '{"key":"invested_capital","source":"measure:invested_capital",')
WHERE code = 'capital-budget' AND fields_json NOT LIKE '%"source":%';
-- @@
UPDATE model_kinds SET fields_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(fields_json, '{"key":"base_revenue",', '{"key":"base_revenue","source":"measure:revenue",'), '{"key":"opening_cash",', '{"key":"opening_cash","source":"measure:cash",'), '{"key":"opening_receivables",', '{"key":"opening_receivables","source":"measure:receivables",'), '{"key":"opening_inventory",', '{"key":"opening_inventory","source":"measure:inventory",'), '{"key":"opening_payables",', '{"key":"opening_payables","source":"measure:payables",'), '{"key":"opening_debt",', '{"key":"opening_debt","source":"measure:total_debt",'), '{"key":"shares_outstanding",', '{"key":"shares_outstanding","source":"assumption:shares_outstanding",'), '{"key":"tax_rate",', '{"key":"tax_rate","source":"derived:effective_tax_rate",'), '{"key":"dividend_payout",', '{"key":"dividend_payout","source":"assumption:dividend_payout_ratio",')
WHERE code = 'projection' AND fields_json NOT LIKE '%"source":%';
