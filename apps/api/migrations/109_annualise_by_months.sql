-- 109_annualise_by_months.sql
-- Migration 108 annualised a period's flows by days_in_year / period_days. For books kept by month that makes February
-- (28 days) read about 10% higher than March (31 days) for the same trading, so every turnover and return card showed a
-- false month-on-month swing. Flows are now annualised by the months the period covers (12 / period_months: twelve for a
-- month, four for a quarter, one for a year), and the days ratios read the annualised flow against days_in_year, the
-- same basis as the year-to-date figures. Each change is a new formula version.

UPDATE financial_formula_definitions SET formula_expression = 'revenue * (12 / period_months) / INP-003', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"INP-003"}]}',
  dependencies_json = '["revenue","INP-003","period_months"]', active_version = active_version + 1 WHERE metric_key = 'asset_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'asset_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'asset_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue * (12 / period_months) / INP-002', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"INP-002"}]}',
  dependencies_json = '["revenue","INP-002","period_months"]', active_version = active_version + 1 WHERE metric_key = 'fixed_asset_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'fixed_asset_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'fixed_asset_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue * (12 / period_months) / receivables', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"receivables"}]}',
  dependencies_json = '["revenue","receivables","period_months"]', active_version = active_version + 1 WHERE metric_key = 'receivables_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'receivables_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'receivables_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'cogs * (12 / period_months) / inventory', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"cogs"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"inventory"}]}',
  dependencies_json = '["cogs","inventory","period_months"]', active_version = active_version + 1 WHERE metric_key = 'inventory_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'inventory_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'inventory_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'cogs * (12 / period_months) / payables', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"cogs"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"payables"}]}',
  dependencies_json = '["cogs","payables","period_months"]', active_version = active_version + 1 WHERE metric_key = 'payables_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'payables_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'payables_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'STM-001 * (12 / period_months) / ((payables_open + payables) / 2)', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"STM-001"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"op":"div","args":[{"op":"add","args":[{"var":"payables_open"},{"var":"payables"}]},2]}]}',
  dependencies_json = '["STM-001","payables_open","payables","period_months"]', active_version = active_version + 1 WHERE metric_key = 'payables_turnover_purchases_avg';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'payables_turnover_purchases_avg';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'payables_turnover_purchases_avg';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'revenue * (12 / period_months) / RAT-LIQ-04', expression_spec_json = '{"op":"div","args":[{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"RAT-LIQ-04"}]}',
  dependencies_json = '["revenue","RAT-LIQ-04","period_months"]', active_version = active_version + 1 WHERE metric_key = 'net_capital_turnover';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'net_capital_turnover';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'net_capital_turnover';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (12 / period_months) / INP-003 * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"INP-003"}]},100]}',
  dependencies_json = '["INP-012","INP-003","period_months"]', active_version = active_version + 1 WHERE metric_key = 'roa';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roa';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roa';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (12 / period_months) / INP-006 * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"INP-006"}]},100]}',
  dependencies_json = '["INP-012","INP-006","period_months"]', active_version = active_version + 1 WHERE metric_key = 'roe';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roe';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roe';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-012 * (12 / period_months) / ((total_equity_open + INP-006) / 2) * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-012"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"op":"div","args":[{"op":"add","args":[{"var":"total_equity_open"},{"var":"INP-006"}]},2]}]},100]}',
  dependencies_json = '["INP-012","total_equity_open","INP-006","period_months"]', active_version = active_version + 1 WHERE metric_key = 'roe_average';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roe_average';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roe_average';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-010 * (12 / period_months) / (INP-003 - INP-004) * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-010"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"op":"sub","args":[{"var":"INP-003"},{"var":"INP-004"}]}]},100]}',
  dependencies_json = '["INP-010","INP-003","INP-004","period_months"]', active_version = active_version + 1 WHERE metric_key = 'roce';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'roce';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'roce';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-DEBT / (INP-009 * (12 / period_months))', expression_spec_json = '{"op":"div","args":[{"var":"INP-DEBT"},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[12,{"var":"period_months"}]}]}]}',
  dependencies_json = '["INP-DEBT","INP-009","period_months"]', active_version = active_version + 1 WHERE metric_key = 'debt_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'debt_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'debt_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(INP-DEBT - INP-LIQ) / (INP-009 * (12 / period_months))', expression_spec_json = '{"op":"div","args":[{"op":"sub","args":[{"var":"INP-DEBT"},{"var":"INP-LIQ"}]},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[12,{"var":"period_months"}]}]}]}',
  dependencies_json = '["INP-DEBT","INP-LIQ","INP-009","period_months"]', active_version = active_version + 1 WHERE metric_key = 'net_debt_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'net_debt_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'net_debt_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'RAT-VAL-07 / (INP-009 * (12 / period_months))', expression_spec_json = '{"op":"div","args":[{"var":"RAT-VAL-07"},{"op":"mul","args":[{"var":"INP-009"},{"op":"div","args":[12,{"var":"period_months"}]}]}]}',
  dependencies_json = '["RAT-VAL-07","INP-009","period_months"]', active_version = active_version + 1 WHERE metric_key = 'ev_to_ebitda';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'ev_to_ebitda';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'ev_to_ebitda';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'RAT-VAL-07 / (revenue * (12 / period_months))', expression_spec_json = '{"op":"div","args":[{"var":"RAT-VAL-07"},{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]}]}',
  dependencies_json = '["RAT-VAL-07","revenue","period_months"]', active_version = active_version + 1 WHERE metric_key = 'ev_to_revenue';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'ev_to_revenue';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'ev_to_revenue';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'share_price / (INP-013 * (12 / period_months))', expression_spec_json = '{"op":"div","args":[{"var":"share_price"},{"op":"mul","args":[{"var":"INP-013"},{"op":"div","args":[12,{"var":"period_months"}]}]}]}',
  dependencies_json = '["share_price","INP-013","period_months"]', active_version = active_version + 1 WHERE metric_key = 'pe_ratio';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'pe_ratio';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'pe_ratio';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-013 * (12 / period_months) / share_price * 100', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"var":"INP-013"},{"op":"div","args":[12,{"var":"period_months"}]}]},{"var":"share_price"}]},100]}',
  dependencies_json = '["INP-013","share_price","period_months"]', active_version = active_version + 1 WHERE metric_key = 'earnings_yield';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'earnings_yield';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'earnings_yield';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'INP-011 * (12 / period_months) * audit_materiality_pct', expression_spec_json = '{"op":"mul","args":[{"var":"INP-011"},{"op":"div","args":[12,{"var":"period_months"}]},{"var":"audit_materiality_pct"}]}',
  dependencies_json = '["INP-011","audit_materiality_pct","period_months"]', active_version = active_version + 1 WHERE metric_key = 'overall_materiality';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'overall_materiality';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'overall_materiality';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'receivables / (revenue * (12 / period_months)) * days_in_year', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"receivables"},{"op":"mul","args":[{"var":"revenue"},{"op":"div","args":[12,{"var":"period_months"}]}]}]},{"coalesce":[{"var":"days_in_year"},365]}]}',
  dependencies_json = '["receivables","revenue","period_months","days_in_year"]', active_version = active_version + 1 WHERE metric_key = 'dso';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dso';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dso';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'inventory / (cogs * (12 / period_months)) * days_in_year', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"inventory"},{"op":"mul","args":[{"var":"cogs"},{"op":"div","args":[12,{"var":"period_months"}]}]}]},{"coalesce":[{"var":"days_in_year"},365]}]}',
  dependencies_json = '["inventory","cogs","period_months","days_in_year"]', active_version = active_version + 1 WHERE metric_key = 'dio';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dio';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dio';
-- @@
UPDATE financial_formula_definitions SET formula_expression = 'payables / (cogs * (12 / period_months)) * days_in_year', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"var":"payables"},{"op":"mul","args":[{"var":"cogs"},{"op":"div","args":[12,{"var":"period_months"}]}]}]},{"coalesce":[{"var":"days_in_year"},365]}]}',
  dependencies_json = '["payables","cogs","period_months","days_in_year"]', active_version = active_version + 1 WHERE metric_key = 'dpo';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'dpo';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'dpo';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(INP-LIQ + receivables) / ((cogs + INP-008) * (12 / period_months) / days_in_year)', expression_spec_json = '{"op":"div","args":[{"op":"add","args":[{"var":"INP-LIQ"},{"var":"receivables"}]},{"op":"div","args":[{"op":"mul","args":[{"op":"add","args":[{"var":"cogs"},{"var":"INP-008"}]},{"op":"div","args":[12,{"var":"period_months"}]}]},{"coalesce":[{"var":"days_in_year"},365]}]}]}',
  dependencies_json = '["INP-LIQ","receivables","cogs","INP-008","period_months","days_in_year"]', active_version = active_version + 1 WHERE metric_key = 'defensive_interval';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'defensive_interval';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'defensive_interval';
-- @@
UPDATE financial_formula_definitions SET formula_expression = '(cogs + INP-008 + finance_cost + tax) * (12 / period_months) / days_in_year * min_operating_cash_days', expression_spec_json = '{"op":"mul","args":[{"op":"div","args":[{"op":"mul","args":[{"op":"add","args":[{"var":"cogs"},{"var":"INP-008"},{"var":"finance_cost"},{"var":"tax"}]},{"op":"div","args":[12,{"var":"period_months"}]}]},{"coalesce":[{"var":"days_in_year"},365]}]},{"var":"min_operating_cash_days"}]}',
  dependencies_json = '["cogs","INP-008","finance_cost","tax","period_months","days_in_year","min_operating_cash_days"]', active_version = active_version + 1 WHERE metric_key = 'minimum_operating_cash';
-- @@
UPDATE financial_formula_versions v JOIN financial_formula_definitions d ON d.formula_id = v.formula_id SET v.is_active = 0 WHERE d.metric_key = 'minimum_operating_cash';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Annualised by months (12 / period_months), so the length of a month does not move the ratio', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE metric_key = 'minimum_operating_cash';
