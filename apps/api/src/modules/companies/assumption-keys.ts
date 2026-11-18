/**
 * The company assumptions a formula can use, in one list (entity_financial_assumptions columns). Formula inputs, the
 * classification of a formula's dependencies and the change history all read it, so adding an assumption is one edit here
 * plus its column, its validation and the form field.
 */
export const FORMULA_ASSUMPTION_KEYS = [
  'share_price', 'shares_outstanding', 'diluted_shares_outstanding', 'risk_free_rate', 'equity_beta', 'equity_risk_premium',
  'terminal_growth_rate', 'forecast_da_rate', 'scheduled_ltd_repayment', 'dividend_payout_ratio',
  'revenue_growth_y1', 'growth_fade_pp', 'capex_pct_revenue', 'sti_market_yield', 'min_operating_cash_days', 'audit_materiality_pct',
] as const;

/** Settings of the assumptions record that are not figures but change how figures are worked out or shown. */
export const ASSUMPTION_SETTING_KEYS = ['days_in_year', 'ratio_basis', 'score_convention', 'reporting_currency', 'reporting_scale', 'effective_period_id'] as const;
