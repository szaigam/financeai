# FinAI Suite: formula dependency graph

Generated from `financial_formula_dependencies` by `scripts/calculation-docs.mjs`. The engine orders formulas topologically (`/v1/formulas/validate-dag` refuses a cycle), and when an input or assumption changes, `/v1/formulas/impact` finds every formula downstream; only those are recalculated, with prior results kept (each run and result is stored, never overwritten).

## Core chains

```mermaid
flowchart LR
  cogs([cogs]) --> INP-007["INP-007<br/>gross_profit"]
  revenue([revenue]) --> INP-007["INP-007<br/>gross_profit"]
  INP-007["INP-007<br/>gross_profit"] --> INP-009["INP-009<br/>ebitda"]
  INP-008["INP-008<br/>opex"] --> INP-009["INP-009<br/>ebitda"]
  depreciation([depreciation]) --> INP-010["INP-010<br/>ebit"]
  INP-009["INP-009<br/>ebitda"] --> INP-010["INP-010<br/>ebit"]
  finance_cost([finance_cost]) --> INP-011["INP-011<br/>profit_before_tax"]
  INP-010["INP-010<br/>ebit"] --> INP-011["INP-011<br/>profit_before_tax"]
  other_income([other_income]) --> INP-011["INP-011<br/>profit_before_tax"]
  INP-011["INP-011<br/>profit_before_tax"] --> INP-012["INP-012<br/>net_income"]
  tax([tax]) --> INP-012["INP-012<br/>net_income"]
  INP-012["INP-012<br/>net_income"] --> INP-013["INP-013<br/>eps"]
  shares_outstanding([shares_outstanding]) --> INP-013["INP-013<br/>eps"]
  INP-007["INP-007<br/>gross_profit"] --> RAT-PRF-01["RAT-PRF-01<br/>gross_margin"]
  revenue([revenue]) --> RAT-PRF-01["RAT-PRF-01<br/>gross_margin"]
  INP-009["INP-009<br/>ebitda"] --> RAT-PRF-02["RAT-PRF-02<br/>ebitda_margin"]
  revenue([revenue]) --> RAT-PRF-02["RAT-PRF-02<br/>ebitda_margin"]
  INP-010["INP-010<br/>ebit"] --> RAT-PRF-03["RAT-PRF-03<br/>ebit_margin"]
  revenue([revenue]) --> RAT-PRF-03["RAT-PRF-03<br/>ebit_margin"]
  INP-012["INP-012<br/>net_income"] --> RAT-PRF-05["RAT-PRF-05<br/>net_margin"]
  revenue([revenue]) --> RAT-PRF-05["RAT-PRF-05<br/>net_margin"]
  INP-011["INP-011<br/>profit_before_tax"] --> RAT-PRF-10["RAT-PRF-10<br/>effective_tax_rate"]
  tax([tax]) --> RAT-PRF-10["RAT-PRF-10<br/>effective_tax_rate"]
  cash([cash]) --> INP-001["INP-001<br/>current_assets"]
  inventory([inventory]) --> INP-001["INP-001<br/>current_assets"]
  receivables([receivables]) --> INP-001["INP-001<br/>current_assets"]
  short_term_investments([short_term_investments]) --> INP-001["INP-001<br/>current_assets"]
  payables([payables]) --> INP-004["INP-004<br/>current_liabilities"]
  short_term_debt([short_term_debt]) --> INP-004["INP-004<br/>current_liabilities"]
  INP-001["INP-001<br/>current_assets"] --> RAT-LIQ-01["RAT-LIQ-01<br/>current_ratio"]
  INP-004["INP-004<br/>current_liabilities"] --> RAT-LIQ-01["RAT-LIQ-01<br/>current_ratio"]
  INP-001["INP-001<br/>current_assets"] --> RAT-LIQ-04["RAT-LIQ-04<br/>working_capital"]
  INP-004["INP-004<br/>current_liabilities"] --> RAT-LIQ-04["RAT-LIQ-04<br/>working_capital"]
  INP-001["INP-001<br/>current_assets"] --> INP-003["INP-003<br/>total_assets"]
  INP-002["INP-002<br/>non_current_assets"] --> INP-003["INP-003<br/>total_assets"]
  INP-004["INP-004<br/>current_liabilities"] --> INP-005["INP-005<br/>total_liabilities"]
  long_term_debt([long_term_debt]) --> INP-005["INP-005<br/>total_liabilities"]
  other_non_current_liabilities([other_non_current_liabilities]) --> INP-005["INP-005<br/>total_liabilities"]
  equity_total([equity_total]) --> INP-006["INP-006<br/>total_equity"]
  INP-003["INP-003<br/>total_assets"] --> STM-BSCHK["STM-BSCHK<br/>balance_sheet_difference"]
  INP-005["INP-005<br/>total_liabilities"] --> STM-BSCHK["STM-BSCHK<br/>balance_sheet_difference"]
  INP-006["INP-006<br/>total_equity"] --> STM-BSCHK["STM-BSCHK<br/>balance_sheet_difference"]
  long_term_debt([long_term_debt]) --> INP-DEBT["INP-DEBT<br/>total_debt"]
  short_term_debt([short_term_debt]) --> INP-DEBT["INP-DEBT<br/>total_debt"]
  cash([cash]) --> INP-LIQ["INP-LIQ<br/>liquid_assets"]
  short_term_investments([short_term_investments]) --> INP-LIQ["INP-LIQ<br/>liquid_assets"]
  INP-DEBT["INP-DEBT<br/>total_debt"] --> INP-NETDEBT["INP-NETDEBT<br/>net_debt"]
  INP-LIQ["INP-LIQ<br/>liquid_assets"] --> INP-NETDEBT["INP-NETDEBT<br/>net_debt"]
  INP-006["INP-006<br/>total_equity"] --> RAT-SOL-01["RAT-SOL-01<br/>debt_to_equity"]
  INP-DEBT["INP-DEBT<br/>total_debt"] --> RAT-SOL-01["RAT-SOL-01<br/>debt_to_equity"]
  INP-009["INP-009<br/>ebitda"] --> RAT-SOL-06["RAT-SOL-06<br/>net_debt_to_ebitda"]
  INP-DEBT["INP-DEBT<br/>total_debt"] --> RAT-SOL-06["RAT-SOL-06<br/>net_debt_to_ebitda"]
  INP-LIQ["INP-LIQ<br/>liquid_assets"] --> RAT-SOL-06["RAT-SOL-06<br/>net_debt_to_ebitda"]
  finance_cost([finance_cost]) --> RAT-SOL-07["RAT-SOL-07<br/>interest_cover"]
  INP-010["INP-010<br/>ebit"] --> RAT-SOL-07["RAT-SOL-07<br/>interest_cover"]
```

## Every formula and what it depends on

| Level | Formula | Metric | Depends on |
|---|---|---|---|
| 1 | INP-AP | `payables_balance` | `payables` (measure) |
| 1 | INP-AR | `receivables_balance` | `receivables` (measure) |
| 1 | INP-CASH | `cash_balance` | `cash` (measure) |
| 1 | INP-REV | `revenue_total` | `revenue` (measure) |
| 2 | INP-001 | `current_assets` | `cash` (measure), `inventory` (measure), `receivables` (measure), `short_term_investments` (measure) |
| 2 | INP-002 | `non_current_assets` | `non_current_assets` (measure) |
| 2 | INP-003 | `total_assets` | `INP-001`, `INP-002` |
| 2 | INP-004 | `current_liabilities` | `payables` (measure), `short_term_debt` (measure) |
| 2 | INP-005 | `total_liabilities` | `INP-004`, `long_term_debt` (measure), `other_non_current_liabilities` (measure) |
| 2 | INP-006 | `total_equity` | `equity_total` (measure) |
| 2 | INP-007 | `gross_profit` | `cogs` (measure), `revenue` (measure) |
| 2 | INP-008 | `opex` | `opex` (measure) |
| 2 | INP-009 | `ebitda` | `INP-007`, `INP-008` |
| 2 | INP-010 | `ebit` | `depreciation` (measure), `INP-009` |
| 2 | INP-011 | `profit_before_tax` | `finance_cost` (measure), `INP-010`, `other_income` (measure) |
| 2 | INP-012 | `net_income` | `INP-011`, `tax` (measure) |
| 2 | INP-DEBT | `total_debt` | `long_term_debt` (measure), `short_term_debt` (measure) |
| 2 | INP-LIQ | `liquid_assets` | `cash` (measure), `short_term_investments` (measure) |
| 3 | INP-013 | `eps` | `INP-012`, `shares_outstanding` (assumption) |
| 3 | INP-014 | `implied_dividends` | `INP-012`, `retained_earnings` (measure), `retained_earnings_open` (measure) |
| 3 | INP-NETDEBT | `net_debt` | `INP-DEBT`, `INP-LIQ` |
| 3 | RAT-WC-05 | `operating_working_capital` | `inventory` (measure), `payables` (measure), `receivables` (measure) |
| 3 | STM-001 | `purchases` | `cogs` (measure), `inventory` (measure), `inventory_open` (measure) |
| 3 | STM-002 | `depreciable_ppe` | `INP-002`, `land` (measure) |
| 3 | STM-003 | `operating_cash_flow` | `depreciation` (measure), `INP-012`, `inventory` (measure), `inventory_open` (measure), `payables` (measure), `payables_open` (measure), `receivables` (measure), `receivables_open` (measure) |
| 3 | STM-004 | `investing_cash_flow` | `depreciation` (measure), `INP-002`, `non_current_assets_open` (measure), `short_term_investments` (measure), `short_term_investments_open` (measure) |
| 3 | STM-005 | `financing_cash_flow` | `INP-014`, `long_term_debt` (measure), `long_term_debt_open` (measure), `share_capital` (measure), `share_capital_open` (measure), `short_term_debt` (measure), `short_term_debt_open` (measure) |
| 3 | STM-BSCHK | `balance_sheet_difference` | `INP-003`, `INP-005`, `INP-006` |
| 4 | RAT-EFF-01 | `asset_turnover` | `INP-003`, `revenue` (measure) |
| 4 | RAT-EFF-02 | `fixed_asset_turnover` | `INP-002`, `revenue` (measure) |
| 4 | RAT-EFF-03 | `receivables_turnover` | `receivables` (measure), `revenue` (measure) |
| 4 | RAT-EFF-04 | `inventory_turnover` | `cogs` (measure), `inventory` (measure) |
| 4 | RAT-EFF-05 | `payables_turnover` | `cogs` (measure), `payables` (measure) |
| 4 | RAT-EFF-05R | `payables_turnover_purchases_avg` | `payables` (measure), `payables_open` (measure), `STM-001` |
| 4 | RAT-EFF-06 | `net_capital_turnover` | `RAT-LIQ-04`, `revenue` (measure) |
| 4 | RAT-LIQ-01 | `current_ratio` | `INP-001`, `INP-004` |
| 4 | RAT-LIQ-02 | `quick_ratio` | `INP-001`, `INP-004`, `inventory` (measure) |
| 4 | RAT-LIQ-03 | `liquid_ratio` | `INP-004`, `INP-LIQ` |
| 4 | RAT-LIQ-03A | `cash_ratio` | `cash` (measure), `INP-004` |
| 4 | RAT-LIQ-04 | `working_capital` | `INP-001`, `INP-004` |
| 4 | RAT-LIQ-05 | `defensive_interval` | `cogs` (measure), `days_in_year` (assumption), `INP-008`, `INP-LIQ`, `receivables` (measure) |
| 4 | RAT-LIQ-07 | `capital_employed` | `INP-003`, `INP-004` |
| 4 | RAT-PRF-01 | `gross_margin` | `INP-007`, `revenue` (measure) |
| 4 | RAT-PRF-02 | `ebitda_margin` | `INP-009`, `revenue` (measure) |
| 4 | RAT-PRF-03 | `ebit_margin` | `INP-010`, `revenue` (measure) |
| 4 | RAT-PRF-04 | `pretax_margin` | `INP-011`, `revenue` (measure) |
| 4 | RAT-PRF-05 | `net_margin` | `INP-012`, `revenue` (measure) |
| 4 | RAT-PRF-06 | `roa` | `INP-003`, `INP-012` |
| 4 | RAT-PRF-07 | `roe` | `INP-006`, `INP-012` |
| 4 | RAT-PRF-07R | `roe_average` | `INP-006`, `INP-012`, `total_equity_open` (measure) |
| 4 | RAT-PRF-08 | `roce` | `INP-003`, `INP-004`, `INP-010` |
| 4 | RAT-PRF-09 | `roic` | `INP-006`, `INP-010`, `INP-011`, `INP-DEBT`, `INP-LIQ`, `tax` (measure) |
| 4 | RAT-PRF-10 | `effective_tax_rate` | `INP-011`, `tax` (measure) |
| 4 | RAT-SOL-01 | `debt_to_equity` | `INP-006`, `INP-DEBT` |
| 4 | RAT-SOL-02 | `liabilities_to_assets` | `INP-003`, `INP-005` |
| 4 | RAT-SOL-02A | `debt_to_assets` | `INP-003`, `INP-DEBT` |
| 4 | RAT-SOL-03 | `equity_ratio` | `INP-003`, `INP-006` |
| 4 | RAT-SOL-04 | `equity_multiplier` | `INP-003`, `INP-006` |
| 4 | RAT-SOL-05 | `debt_to_ebitda` | `INP-009`, `INP-DEBT` |
| 4 | RAT-SOL-06 | `net_debt_to_ebitda` | `INP-009`, `INP-DEBT`, `INP-LIQ` |
| 4 | RAT-SOL-07 | `interest_cover` | `finance_cost` (measure), `INP-010` |
| 4 | RAT-SOL-08 | `ebitda_cover` | `finance_cost` (measure), `INP-009` |
| 4 | RAT-SOL-09 | `debt_service_cover` | `finance_cost` (measure), `INP-009`, `scheduled_ltd_repayment` (assumption) |
| 4 | RAT-SOL-09C | `dscr_actual_debt_reduction` | `finance_cost` (measure), `INP-009`, `principal_reduction_actual` (measure) |
| 4 | RAT-SOL-09R | `dscr_schedule_iii` | `depreciation` (measure), `finance_cost` (measure), `INP-012`, `scheduled_ltd_repayment` (assumption) |
| 4 | RAT-SOL-10 | `liabilities_to_equity` | `INP-005`, `INP-006` |
| 4 | RAT-VAL-02 | `book_value_per_share` | `INP-006`, `shares_outstanding` (assumption) |
| 4 | RAT-VAL-03 | `pe_ratio` | `INP-013`, `share_price` (assumption) |
| 4 | RAT-VAL-04 | `pb_ratio` | `RAT-VAL-02`, `share_price` (assumption) |
| 4 | RAT-VAL-05 | `earnings_yield` | `INP-013`, `share_price` (assumption) |
| 4 | RAT-VAL-06 | `market_cap` | `shares_outstanding` (assumption), `share_price` (assumption) |
| 4 | RAT-VAL-07 | `enterprise_value` | `INP-DEBT`, `INP-LIQ`, `RAT-VAL-06` |
| 4 | RAT-VAL-08 | `ev_to_ebitda` | `INP-009`, `RAT-VAL-07` |
| 4 | RAT-VAL-09 | `ev_to_revenue` | `RAT-VAL-07`, `revenue` (measure) |
| 4 | RAT-WC-01 | `dso` | `days_in_year` (assumption), `receivables` (measure), `revenue` (measure) |
| 4 | RAT-WC-02 | `dio` | `cogs` (measure), `days_in_year` (assumption), `inventory` (measure) |
| 4 | RAT-WC-03 | `dpo` | `cogs` (measure), `days_in_year` (assumption), `payables` (measure) |
| 4 | RAT-WC-04 | `cash_conversion_cycle` | `RAT-WC-01`, `RAT-WC-02`, `RAT-WC-03` |
| 5 | SCR-ALT-Z | `altman_z` | `INP-003`, `INP-005`, `INP-010`, `RAT-LIQ-04`, `RAT-VAL-06`, `retained_earnings` (measure), `revenue` (measure) |
| 5 | SCR-ALT-ZPP | `altman_z_double_prime` | `INP-003`, `INP-005`, `INP-006`, `INP-010`, `RAT-LIQ-04`, `retained_earnings` (measure) |
| 5 | SCR-BEN-M | `beneish_m` | `depreciation` (measure), `INP-001`, `INP-003`, `INP-005`, `INP-007`, `INP-012`, `opex` (measure), `receivables` (measure), `revenue` (measure), `STM-002`, `STM-003` |
| 5 | SCR-PIO-F | `piotroski_f` | `INP-003`, `INP-012`, `long_term_debt` (measure), `RAT-EFF-01`, `RAT-LIQ-01`, `RAT-PRF-01`, `share_capital` (measure), `STM-003` |
| 6 | FPA-F03-BRIDGE | `ebitda_bridge` | `cogs` (measure), `INP-008`, `revenue` (measure), `revenue_growth_y1` (assumption) |
| 6 | FPA-F10-AFN | `afn` | `dividend_payout_ratio` (assumption), `INP-003`, `INP-012`, `payables` (measure), `revenue` (measure), `revenue_growth_y1` (assumption), `short_term_investments` (measure) |
| 6 | FPA-F10-IGR | `igr_pct` | `dividend_payout_ratio` (assumption), `RAT-PRF-06`, `revenue_growth_y1` (assumption) |
| 6 | FPA-F10-SGR | `sgr_pct` | `dividend_payout_ratio` (assumption), `RAT-PRF-07`, `revenue_growth_y1` (assumption) |
| 6 | TRS-F08-MINCASH | `minimum_operating_cash` | `cogs` (measure), `days_in_year` (assumption), `finance_cost` (measure), `INP-008`, `min_operating_cash_days` (assumption), `tax` (measure) |
| 6 | TRS-F08-PREPAY | `surplus_debt_analysis` | `finance_cost` (measure), `INP-011`, `INP-DEBT`, `sti_market_yield` (assumption), `tax` (measure), `TRS-F08-SURPLUS` |
| 6 | TRS-F08-SURPLUS | `surplus_liquidity` | `INP-LIQ`, `TRS-F08-MINCASH` |
| 7 | CORP-C02-CAPSTR | `capital_structure` | `CORP-C03-WACC`, `equity_beta` (assumption), `equity_risk_premium` (assumption), `INP-006`, `INP-DEBT`, `RAT-VAL-06`, `risk_free_rate` (assumption) |
| 7 | CORP-C03-WACC | `wacc` | `equity_beta` (assumption), `equity_risk_premium` (assumption), `finance_cost` (measure), `INP-011`, `INP-DEBT`, `RAT-VAL-06`, `risk_free_rate` (assumption), `tax` (measure) |
| 7 | CORP-C06-EVA | `eva` | `CORP-C03-WACC`, `INP-006`, `INP-010`, `INP-011`, `INP-DEBT`, `INP-LIQ`, `RAT-VAL-06`, `tax` (measure) |
| 7 | CORP-C06-MVA | `mva` | `INP-006`, `RAT-VAL-06` |
| 7 | FPA-F05-FORECAST | `five_year_forecast` | `dividend_payout_ratio` (assumption), `forecast_da_rate` (assumption), `INP-DEBT`, `INP-LIQ`, `inventory` (measure), `land` (measure), `payables` (measure), `receivables` (measure), `retained_earnings` (measure), `revenue` (measure), `scheduled_ltd_repayment` (assumption), `share_capital` (measure), `STM-002`, `terminal_growth_rate` (assumption) |
| 8 | ANO-R09-MOV | `statement_movement_flags` | `AUD-R07-MAT`, `cogs` (measure), `INP-003`, `INP-012`, `revenue` (measure) |
| 8 | AUD-R07-MAT | `overall_materiality` | `audit_materiality_pct` (assumption), `INP-011` |
| 8 | REG-R08-SCH3 | `schedule_iii_explain_count` | `RAT-EFF-05R`, `RAT-EFF-06`, `RAT-LIQ-01`, `RAT-PRF-05`, `RAT-PRF-07R`, `RAT-PRF-08`, `RAT-SOL-01`, `RAT-SOL-09R` |

## What depends on each formula

| Formula | Used by |
|---|---|
| AUD-R07-MAT | ANO-R09-MOV |
| CORP-C03-WACC | CORP-C02-CAPSTR, CORP-C06-EVA |
| INP-001 | INP-003, RAT-LIQ-01, RAT-LIQ-02, RAT-LIQ-04, SCR-BEN-M |
| INP-002 | INP-002, INP-003, RAT-EFF-02, STM-002, STM-004 |
| INP-003 | ANO-R09-MOV, FPA-F10-AFN, RAT-EFF-01, RAT-LIQ-07, RAT-PRF-06, RAT-PRF-08, RAT-SOL-02, RAT-SOL-02A, RAT-SOL-03, RAT-SOL-04, SCR-ALT-Z, SCR-ALT-ZPP, SCR-BEN-M, SCR-PIO-F, STM-BSCHK |
| INP-004 | INP-005, RAT-LIQ-01, RAT-LIQ-02, RAT-LIQ-03, RAT-LIQ-03A, RAT-LIQ-04, RAT-LIQ-07, RAT-PRF-08 |
| INP-005 | RAT-SOL-02, RAT-SOL-10, SCR-ALT-Z, SCR-ALT-ZPP, SCR-BEN-M, STM-BSCHK |
| INP-006 | CORP-C02-CAPSTR, CORP-C06-EVA, CORP-C06-MVA, RAT-PRF-07, RAT-PRF-07R, RAT-PRF-09, RAT-SOL-01, RAT-SOL-03, RAT-SOL-04, RAT-SOL-10, RAT-VAL-02, SCR-ALT-ZPP, STM-BSCHK |
| INP-007 | INP-009, RAT-PRF-01, SCR-BEN-M |
| INP-008 | FPA-F03-BRIDGE, INP-008, INP-009, RAT-LIQ-05, SCR-BEN-M, TRS-F08-MINCASH |
| INP-009 | INP-010, RAT-PRF-02, RAT-SOL-05, RAT-SOL-06, RAT-SOL-08, RAT-SOL-09, RAT-SOL-09C, RAT-VAL-08 |
| INP-010 | CORP-C06-EVA, INP-011, RAT-PRF-03, RAT-PRF-08, RAT-PRF-09, RAT-SOL-07, SCR-ALT-Z, SCR-ALT-ZPP |
| INP-011 | AUD-R07-MAT, CORP-C03-WACC, CORP-C06-EVA, INP-012, RAT-PRF-04, RAT-PRF-09, RAT-PRF-10, TRS-F08-PREPAY |
| INP-012 | ANO-R09-MOV, FPA-F10-AFN, INP-013, INP-014, RAT-PRF-05, RAT-PRF-06, RAT-PRF-07, RAT-PRF-07R, RAT-SOL-09R, SCR-BEN-M, SCR-PIO-F, STM-003 |
| INP-013 | RAT-VAL-03, RAT-VAL-05 |
| INP-014 | STM-005 |
| INP-DEBT | CORP-C02-CAPSTR, CORP-C03-WACC, CORP-C06-EVA, FPA-F05-FORECAST, INP-NETDEBT, RAT-PRF-09, RAT-SOL-01, RAT-SOL-02A, RAT-SOL-05, RAT-SOL-06, RAT-VAL-07, TRS-F08-PREPAY |
| INP-LIQ | CORP-C06-EVA, FPA-F05-FORECAST, INP-NETDEBT, RAT-LIQ-03, RAT-LIQ-05, RAT-PRF-09, RAT-SOL-06, RAT-VAL-07, TRS-F08-SURPLUS |
| RAT-EFF-01 | SCR-PIO-F |
| RAT-EFF-05R | REG-R08-SCH3 |
| RAT-EFF-06 | REG-R08-SCH3 |
| RAT-LIQ-01 | REG-R08-SCH3, SCR-PIO-F |
| RAT-LIQ-04 | RAT-EFF-06, SCR-ALT-Z, SCR-ALT-ZPP |
| RAT-PRF-01 | SCR-PIO-F |
| RAT-PRF-05 | REG-R08-SCH3 |
| RAT-PRF-06 | FPA-F10-IGR |
| RAT-PRF-07 | FPA-F10-SGR |
| RAT-PRF-07R | REG-R08-SCH3 |
| RAT-PRF-08 | REG-R08-SCH3 |
| RAT-SOL-01 | REG-R08-SCH3 |
| RAT-SOL-09R | REG-R08-SCH3 |
| RAT-VAL-02 | RAT-VAL-04 |
| RAT-VAL-06 | CORP-C02-CAPSTR, CORP-C03-WACC, CORP-C06-EVA, CORP-C06-MVA, RAT-VAL-07, SCR-ALT-Z |
| RAT-VAL-07 | RAT-VAL-08, RAT-VAL-09 |
| RAT-WC-01 | RAT-WC-04 |
| RAT-WC-02 | RAT-WC-04 |
| RAT-WC-03 | RAT-WC-04 |
| STM-001 | RAT-EFF-05R |
| STM-002 | FPA-F05-FORECAST, SCR-BEN-M |
| STM-003 | SCR-BEN-M, SCR-PIO-F |
| TRS-F08-MINCASH | TRS-F08-SURPLUS |
| TRS-F08-SURPLUS | TRS-F08-PREPAY |
