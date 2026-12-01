-- 108_period_aware_formulas.sql
-- The formula registry evaluates a period's movements (one month) against balances at its end. Ratios that set a flow
-- against a balance read that month as if it were a year: asset turnover 0.05x instead of 0.57x, ROCE 2.5% instead of
-- ~30%, debt/EBITDA twelve times too high; and the working-capital days multiplied a month's ratio by 365 (DSO 2,877
-- days against 255). Each such formula now annualises the flow by days_in_year / period_days (period_days is the number
-- of days the period's movements cover, supplied with the inputs), and the days ratios count the period's own days.
-- Ratios of flow to flow (margins, cover) and balance to balance (current ratio, gearing) are unaffected. Each change is
-- a new formula version, so the history shows what changed and why.

UPDATE financial_formula_definitions SET formula_expression = 'revenue / INP-003 * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"revenue"},{"var":"INP-003"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["revenue","INP-003","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'asset_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'asset_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'asset_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue / INP-002 * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"revenue"},{"var":"INP-002"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["revenue","INP-002","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'fixed_asset_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'fixed_asset_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'fixed_asset_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue / receivables * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"revenue"},{"var":"receivables"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["revenue","receivables","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'receivables_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'receivables_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'receivables_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'cogs / inventory * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"cogs"},{"var":"inventory"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["cogs","inventory","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'inventory_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'inventory_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'inventory_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'cogs / payables * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"cogs"},{"var":"payables"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["cogs","payables","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'payables_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'payables_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'payables_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'STM-001 / ((payables_open + payables) / 2) * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"STM-001"},{"op":"div","args":[{"op":"add","args":[{"var":"payables_open"},{"var":"payables"}]},2]}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["STM-001","payables_open","payables","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'payables_turnover_purchases_avg';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'payables_turnover_purchases_avg';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'payables_turnover_purchases_avg';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue / RAT-LIQ-04 * (days_in_year / period_days)', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"revenue"},{"var":"RAT-LIQ-04"}]},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}',
  dependencies_json = '["revenue","RAT-LIQ-04","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'net_capital_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'net_capital_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'net_capital_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (days_in_year / period_days) / INP-003 * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]},{"var":"INP-003"}]},100]}',
  dependencies_json = '["INP-012","INP-003","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'roa';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roa';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roa';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (days_in_year / period_days) / INP-006 * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]},{"var":"INP-006"}]},100]}',
  dependencies_json = '["INP-012","INP-006","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'roe';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roe';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roe';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (days_in_year / period_days) / ((total_equity_open + INP-006) / 2) * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]},{"op":"div","args":[{"op":"add","args":[{"var":"total_equity_open"},{"var":"INP-006"}]},2]}]},100]}',
  dependencies_json = '["INP-012","total_equity_open","INP-006","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'roe_average';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roe_average';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roe_average';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-010 * (days_in_year / period_days) / (INP-003 - INP-004) * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-010"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]},{"op":"sub","args":[{"var":"INP-003"},{"var":"INP-004"}]}]},100]}',
  dependencies_json = '["INP-010","INP-003","INP-004","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'roce';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roce';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roce';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-DEBT / (INP-009 * (days_in_year / period_days))', expression_spec_json = '{"op":"div","args":[{"var":"INP-DEBT"},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}]}',
  dependencies_json = '["INP-DEBT","INP-009","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'debt_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'debt_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'debt_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(INP-DEBT - INP-LIQ) / (INP-009 * (days_in_year / period_days))', expression_spec_json = '{"op":"div","args":[{"op":"sub","args":[{"var":"INP-DEBT"},{"var":"INP-LIQ"}]},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}]}',
  dependencies_json = '["INP-DEBT","INP-LIQ","INP-009","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'net_debt_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'net_debt_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'net_debt_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'RAT-VAL-07 / (INP-009 * (days_in_year / period_days))', expression_spec_json = '{"op":"div","args":[{"var":"RAT-VAL-07"},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}]}',
  dependencies_json = '["RAT-VAL-07","INP-009","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'ev_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'ev_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'ev_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'RAT-VAL-07 / (revenue * (days_in_year / period_days))', expression_spec_json = '{"op":"div","args":[{"var":"RAT-VAL-07"},{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}]}',
  dependencies_json = '["RAT-VAL-07","revenue","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'ev_to_revenue';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'ev_to_revenue';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'ev_to_revenue';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'share_price / (INP-013 * (days_in_year / period_days))', expression_spec_json = '{"op":"div","args":[{"var":"share_price"},{"op":"mul","args":[{"var":"INP-013"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]}]}',
  dependencies_json = '["share_price","INP-013","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'pe_ratio';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'pe_ratio';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'pe_ratio';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-013 * (days_in_year / period_days) / share_price * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-013"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]}]},{"var":"share_price"}]},100]}',
  dependencies_json = '["INP-013","share_price","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'earnings_yield';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'earnings_yield';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'earnings_yield';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-011 * (days_in_year / period_days) * audit_materiality_pct', expression_spec_json = '{"op":"mul","args":[{"var":"INP-011"},{"op":"div","args":[{"coalesce":[{"var":"days_in_year"},365]},{"var":"period_days"}]},{"var":"audit_materiality_pct"}]}',
  dependencies_json = '["INP-011","audit_materiality_pct","days_in_year","period_days"]', active_version = active_version + 1 WHERE metric_key = 'overall_materiality';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'overall_materiality';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'overall_materiality';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'receivables / revenue * period_days', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"receivables"},{"var":"revenue"}]},{"var":"period_days"}]}',
  dependencies_json = '["receivables","revenue","period_days"]', active_version = active_version + 1 WHERE metric_key = 'dso';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dso';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dso';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'inventory / cogs * period_days', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"inventory"},{"var":"cogs"}]},{"var":"period_days"}]}',
  dependencies_json = '["inventory","cogs","period_days"]', active_version = active_version + 1 WHERE metric_key = 'dio';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dio';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dio';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'payables / cogs * period_days', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"payables"},{"var":"cogs"}]},{"var":"period_days"}]}',
  dependencies_json = '["payables","cogs","period_days"]', active_version = active_version + 1 WHERE metric_key = 'dpo';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dpo';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dpo';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(INP-LIQ + receivables) / ((cogs + INP-008) / period_days)', expression_spec_json = '{"op":"div","args":[{"op":"add","args":[{"var":"INP-LIQ"},{"var":"receivables"}]},{"op":"div","args":[{"op":"add","args":[{"var":"cogs"},{"var":"INP-008"}]},{"var":"period_days"}]}]}',
  dependencies_json = '["INP-LIQ","receivables","cogs","INP-008","period_days"]', active_version = active_version + 1 WHERE metric_key = 'defensive_interval';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'defensive_interval';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'defensive_interval';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(cogs + INP-008 + finance_cost + tax) / period_days * min_operating_cash_days', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"add","args":[{"var":"cogs"},{"var":"INP-008"},{"var":"finance_cost"},{"var":"tax"}]},{"var":"period_days"}]},{"var":"min_operating_cash_days"}]}',
  dependencies_json = '["cogs","INP-008","finance_cost","tax","period_days","min_operating_cash_days"]', active_version = active_version + 1 WHERE metric_key = 'minimum_operating_cash';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'minimum_operating_cash';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Period-aware: flows annualised by days_in_year / period_days, days ratios on the period''s own days', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'minimum_operating_cash';
