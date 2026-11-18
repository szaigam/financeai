# FinAI Suite: financial calculation dictionary

Generated from the formula registry (`financial_formula_definitions`, versions and dependencies) by `scripts/calculation-docs.mjs`; regenerate after any formula change rather than editing it. 97 active formulas.

## How every formula behaves

- **Arithmetic**: Python `Decimal`, never binary floating point. Each formula states its precision and rounding (half-up unless stated).
- **Missing inputs** are never zero: the result is MISSING_INPUT (or UNMAPPED when uploaded lines still lack an account), with the input, where it comes from, what it holds up and what to do. A formula whose own input formula failed is BLOCKED.
- **Zero denominators** give NOT_APPLICABLE, never a number. Formulas with an applicability condition (for example an effective tax rate needs profit before tax above zero) are NOT_APPLICABLE outside it, and the number is withheld.
- **Proxies** (a closing balance for an average, revenue for credit sales) make the result ESTIMATED, with the assumption stated.
- **Unverified data** (posted debits and credits that do not agree) makes ledger results UNVERIFIED until resolved.
- **Currency and period**: inputs are in the company's functional currency for one period; opening figures come from the same formulas run on the comparative period. Currencies are never mixed.
- **Versions**: a change to a formula is a new version; earlier versions stay in `financial_formula_versions`, and every stored result records the version it used.

## Inputs (raw measures)

Raw inputs are built by the engine (`/v1/formulas/inputs`) from posted journals, by account subtype and tag:

| Input | Source |
|---|---|
| `cash` | Cash and equivalents accounts |
| `short_term_investments` | Short-term investment accounts (zero if none) |
| `receivables` | Receivable accounts |
| `inventory` | Inventory accounts |
| `other_current_assets` | Other current asset accounts (zero if none) |
| `non_current_assets` | Non-current asset accounts |
| `land` | Non-current assets tagged Land (zero if none) |
| `payables` | Payable accounts |
| `short_term_debt` | Short-term debt, and other current liabilities marked as debt |
| `other_current_liabilities` | Other current liabilities not marked as debt |
| `long_term_debt` | Long-term debt, and other non-current liabilities marked as debt |
| `other_non_current_liabilities` | Other non-current liabilities not marked as debt |
| `equity_total` | Every equity account plus profit not yet closed |
| `retained_earnings` | The retained earnings control account plus profit not yet closed (missing if the company has none) |
| `share_capital` | Equity accounts tagged Share capital (missing if none is tagged) |
| `other_equity` | Equity accounts with neither tag |
| `revenue` | Revenue accounts, the period |
| `other_income` | Other income accounts (zero if none) |
| `cogs` | Cost of sales accounts |
| `opex` | Operating expense accounts |
| `rd` | Operating expenses tagged Research & development |
| `sga` | Other operating expenses |
| `depreciation` | Depreciation and amortisation accounts |
| `finance_cost` | Finance cost accounts |
| `tax` | Income tax accounts |
| `principal_reduction_actual` | Fall in total debt over the period (zero if debt rose) |
| `<input>_open` | The same input for the comparative period |
| `<metric>_open` | The same formula run on the comparative period |

Company assumptions (`entity_financial_assumptions`, Company settings): share price, shares outstanding, risk-free rate, equity beta, equity risk premium, terminal growth, materiality percentage and others; a formula needing one that is not set is MISSING_INPUT.


## ANOMALIES

### ANO-R09-MOV: YoY Statement Anomaly Screen

| | |
|---|---|
| Metric | `statement_movement_flags` |
| Description | Flags lines where \|YoY %\| > 25% AND \|YoY $\| > Performance Materiality (75% of Overall Materiality) |
| Expression | `plugin:anomalies.statement_movements` |
| Required inputs | `AUD-R07-MAT`, `revenue`, `cogs`, `INP-012`, `INP-003` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 0 places, HALF_UP |
| Source reference | R09!C19:H40 |
| Version | 1 |

## ASSURANCE

### AUD-R07-MAT: ISA 320 Audit Materiality

| | |
|---|---|
| Metric | `overall_materiality` |
| Description | Profit Before Tax * Audit Materiality % |
| Expression | `INP-011 * audit_materiality_pct` |
| Required inputs | `INP-011`, `audit_materiality_pct` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | R07!C8 |
| Version | 2 (history: v1: Initial authoritative workbook v1 specification; v2 active: Version 1 assumed 5% when the company set no materiality percentage; it is now a missing input.) |

## CORPORATE

### CORP-C02-CAPSTR: Hamada Unlevered Beta & Optimal Debt Curve

| | |
|---|---|
| Metric | `capital_structure` |
| Description | βU = βL/(1 + (1-t)*D/E); minimizes WACC across 0–80% debt ratios |
| Expression | `plugin:corporate.capital_structure` |
| Required inputs | `INP-DEBT`, `RAT-VAL-06`, `INP-006`, `risk_free_rate`, `equity_beta`, `equity_risk_premium`, `CORP-C03-WACC` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | C02!C14:H28 |
| Version | 1 |

### CORP-C03-WACC: Weighted Average Cost of Capital (WACC %)

| | |
|---|---|
| Metric | `wacc` |
| Description | (E/(D+E))*(Rf + β*ERP) + (D/(D+E))*Kd*(1 - TaxRate) |
| Expression | `plugin:corporate.wacc` |
| Required inputs | `RAT-VAL-06`, `INP-DEBT`, `risk_free_rate`, `equity_beta`, `equity_risk_premium`, `finance_cost`, `INP-011`, `tax` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | C03!C18 |
| Version | 1 |

### CORP-C06-EVA: Economic Value Added (EVA)

| | |
|---|---|
| Metric | `eva` |
| Description | NOPAT - (WACC * Invested Capital) |
| Expression | `plugin:corporate.eva` |
| Required inputs | `INP-010`, `tax`, `INP-011`, `INP-DEBT`, `INP-006`, `INP-LIQ`, `CORP-C03-WACC`, `RAT-VAL-06` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | C06!C13 |
| Version | 1 |

### CORP-C06-MVA: Market Value Added (MVA)

| | |
|---|---|
| Metric | `mva` |
| Description | Market Capitalisation - Book Equity |
| Expression | `RAT-VAL-06 - INP-006` |
| Required inputs | `RAT-VAL-06`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | C06!C19 |
| Version | 1 |

## FPA

### FPA-F03-BRIDGE: Flexed Budget & EBITDA Variance Bridge

| | |
|---|---|
| Metric | `ebitda_bridge` |
| Description | Budget EBITDA + Volume Variance + COGS Efficiency Variance + Opex Variance = Actual EBITDA |
| Expression | `plugin:planning.flexed_bridge` |
| Required inputs | `revenue`, `cogs`, `INP-008`, `revenue_growth_y1` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F03!C11:H22 |
| Version | 1 |

### FPA-F10-AFN: Additional Funds Needed (AFN)

| | |
|---|---|
| Metric | `afn` |
| Description | (A*/S0)*ΔS - (L*/S0)*ΔS - NetMargin*S1*b |
| Expression | `plugin:planning.afn_growth:afn` |
| Required inputs | `INP-003`, `short_term_investments`, `payables`, `revenue`, `INP-012`, `dividend_payout_ratio`, `revenue_growth_y1` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F10!C18 |
| Version | 1 |

### FPA-F10-IGR: Internal Growth Rate (IGR %)

| | |
|---|---|
| Metric | `igr_pct` |
| Description | (ROA * Retention Ratio) / (1 - ROA * Retention Ratio) * 100 |
| Expression | `plugin:planning.afn_growth:igr` |
| Required inputs | `RAT-PRF-06`, `dividend_payout_ratio`, `revenue_growth_y1` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F10!C10 |
| Version | 1 |

### FPA-F10-SGR: Sustainable Growth Rate (SGR %)

| | |
|---|---|
| Metric | `sgr_pct` |
| Description | (ROE * Retention Ratio) / (1 - ROE * Retention Ratio) * 100 |
| Expression | `plugin:planning.afn_growth:sgr` |
| Required inputs | `RAT-PRF-07`, `dividend_payout_ratio`, `revenue_growth_y1` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F10!C9 |
| Version | 1 |

### FPA-F05-FORECAST: 5-Year 3-Statement Driver Forecast & Sensitivity

| | |
|---|---|
| Metric | `five_year_forecast` |
| Description | 5Y fade revenue model + DSO/DIO/DPO WC + opening-debt interest + Tornado & 2D grid |
| Expression | `plugin:planning.scenario_suite` |
| Required inputs | `revenue`, `STM-002`, `land`, `INP-DEBT`, `INP-LIQ`, `receivables`, `inventory`, `payables`, `retained_earnings`, `share_capital`, `terminal_growth_rate`, `forecast_da_rate`, `dividend_payout_ratio`, `scheduled_ltd_repayment` |
| Result when complete | FORECAST |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F05 / F11 |
| Version | 1 |

## INPUTS

### INP-AP: Trade Payables

| | |
|---|---|
| Metric | `payables_balance` |
| Description | Payable accounts at the period end |
| Expression | `payables` |
| Required inputs | `payables` |
| Result when complete | ACTUAL |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### INP-AR: Trade Receivables

| | |
|---|---|
| Metric | `receivables_balance` |
| Description | Receivable accounts at the period end |
| Expression | `receivables` |
| Required inputs | `receivables` |
| Result when complete | ACTUAL |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### INP-CASH: Cash and Cash Equivalents

| | |
|---|---|
| Metric | `cash_balance` |
| Description | Cash and equivalents accounts at the period end |
| Expression | `cash` |
| Required inputs | `cash` |
| Result when complete | ACTUAL |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### INP-REV: Revenue

| | |
|---|---|
| Metric | `revenue_total` |
| Description | Revenue accounts for the period |
| Expression | `revenue` |
| Required inputs | `revenue` |
| Result when complete | ACTUAL |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### INP-001: Total Current Assets

| | |
|---|---|
| Metric | `current_assets` |
| Description | Cash + STI + Accounts Receivable + Inventory + Other Current Assets |
| Expression | `cash + short_term_investments + receivables + inventory + other_current_assets` |
| Required inputs | `cash`, `short_term_investments`, `receivables`, `inventory` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C12:D12 |
| Version | 1 |

### INP-002: Total Long-Term Assets

| | |
|---|---|
| Metric | `non_current_assets` |
| Description | Sum of Building (net), Land, Machinery and other non-current assets |
| Expression | `non_current_assets` |
| Required inputs | `non_current_assets` |
| Result when complete | ACTUAL |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C17:D17 |
| Version | 1 |

### INP-003: Total Assets

| | |
|---|---|
| Metric | `total_assets` |
| Description | Total Current Assets + Total Long-Term Assets |
| Expression | `INP-001 + INP-002` |
| Required inputs | `INP-001`, `INP-002` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C18:D18 |
| Version | 1 |

### INP-004: Total Current Liabilities

| | |
|---|---|
| Metric | `current_liabilities` |
| Description | Accounts Payable + Short-Term Debt + Other Current Liabilities |
| Expression | `payables + short_term_debt + other_current_liabilities` |
| Required inputs | `payables`, `short_term_debt` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C22:D22 |
| Version | 1 |

### INP-005: Total Liabilities

| | |
|---|---|
| Metric | `total_liabilities` |
| Description | Current Liabilities + Long-Term Debt + Other Non-Current Liabilities |
| Expression | `INP-004 + long_term_debt + other_non_current_liabilities` |
| Required inputs | `INP-004`, `long_term_debt`, `other_non_current_liabilities` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C24:D24 |
| Version | 2 (history: v1: Initial authoritative workbook v1 specification; v2 active: Expression and dependencies now state the other non-current liabilities the calculation already adds.) |

### INP-006: Total Equity

| | |
|---|---|
| Metric | `total_equity` |
| Description | Every equity account plus profit not yet closed |
| Expression | `equity_total` |
| Required inputs | `equity_total` |
| Result when complete | ACTUAL |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C28:D28 |
| Version | 2 (history: v1: Initial authoritative workbook v1 specification; v2 active: Total equity is every equity account plus profit not yet closed, read from the ledger; version 1 needed share capital and retained earnings identified first, so a company whose accounts were not tagged had no total equity.) |

### INP-007: Gross Profit

| | |
|---|---|
| Metric | `gross_profit` |
| Description | Revenue - Cost of Goods Sold |
| Expression | `revenue - cogs` |
| Required inputs | `revenue`, `cogs` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C37:D37 |
| Version | 1 |

### INP-008: Total Operating Expenses

| | |
|---|---|
| Metric | `opex` |
| Description | Sales & Marketing + R&D + G&A |
| Expression | `opex` |
| Required inputs | `opex` |
| Result when complete | ACTUAL |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C41:D41 |
| Version | 1 |

### INP-009: Operating Profit (EBITDA)

| | |
|---|---|
| Metric | `ebitda` |
| Description | Gross Profit - Total Operating Expenses |
| Expression | `INP-007 - INP-008` |
| Required inputs | `INP-007`, `INP-008` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C42:D42 |
| Version | 1 |

### INP-010: Operating Profit (EBIT)

| | |
|---|---|
| Metric | `ebit` |
| Description | EBITDA - Depreciation & Amortisation + Other Income |
| Expression | `INP-009 - depreciation` |
| Required inputs | `INP-009`, `depreciation` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C47:D47 |
| Version | 2 (history: v1: Initial authoritative workbook v1 specification; v2 active: Version 1 added other income although its expression did not show it; other income now enters profit before tax, below EBIT.) |

### INP-011: Profit Before Tax (PBT)

| | |
|---|---|
| Metric | `profit_before_tax` |
| Description | EBIT + Other Income - Finance Costs |
| Expression | `INP-010 + other_income - finance_cost` |
| Required inputs | `INP-010`, `other_income`, `finance_cost` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C48:D48 |
| Version | 2 (history: v1: Initial authoritative workbook v1 specification; v2 active: Other income now enters here, below EBIT, as the statements show it (EBIT version 2 no longer carries it); profit before tax itself is unchanged.) |

### INP-012: Net Income

| | |
|---|---|
| Metric | `net_income` |
| Description | Profit Before Tax - Income Tax |
| Expression | `INP-011 - tax` |
| Required inputs | `INP-011`, `tax` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C51:D51 |
| Version | 1 |

### INP-DEBT: Total Interest-Bearing Debt

| | |
|---|---|
| Metric | `total_debt` |
| Description | Short-Term Debt + Long-Term Debt |
| Expression | `short_term_debt + long_term_debt` |
| Required inputs | `short_term_debt`, `long_term_debt` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C21+C23 |
| Version | 1 |

### INP-LIQ: Liquid Assets (Cash + STI)

| | |
|---|---|
| Metric | `liquid_assets` |
| Description | Cash & Equivalents + Short-Term Investments |
| Expression | `cash + short_term_investments` |
| Required inputs | `cash`, `short_term_investments` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!C8+C9 |
| Version | 1 |

### INP-013: Basic Earnings Per Share (EPS)

| | |
|---|---|
| Metric | `eps` |
| Description | Net Income / Shares Outstanding |
| Expression | `INP-012 / shares_outstanding` |
| Required inputs | `INP-012`, `shares_outstanding` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | Inputs!C53:D53 |
| Version | 1 |

### INP-014: Implied Dividends

| | |
|---|---|
| Metric | `implied_dividends` |
| Description | Opening Retained Earnings + Net Income - Closing Retained Earnings |
| Expression | `retained_earnings_open + INP-012 - retained_earnings` |
| Required inputs | `retained_earnings_open`, `INP-012`, `retained_earnings` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | Inputs!D54 |
| Version | 1 |

### INP-NETDEBT: Net Debt

| | |
|---|---|
| Metric | `net_debt` |
| Description | Interest-bearing Debt - Cash and Short-term Investments |
| Expression | `INP-DEBT - INP-LIQ` |
| Required inputs | `INP-DEBT`, `INP-LIQ` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

## RATIOS

### RAT-EFF-01: Asset Turnover (x)

| | |
|---|---|
| Metric | `asset_turnover` |
| Description | Revenue / Closing Total Assets |
| Expression | `revenue / INP-003` |
| Required inputs | `revenue`, `INP-003` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing total assets stand in for the average. |
| Source reference | F09!C39:D39 |
| Version | 1 |

### RAT-EFF-02: Fixed Asset Turnover (x)

| | |
|---|---|
| Metric | `fixed_asset_turnover` |
| Description | Revenue / Closing Non-Current Assets |
| Expression | `revenue / INP-002` |
| Required inputs | `revenue`, `INP-002` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C40:D40 |
| Version | 1 |

### RAT-EFF-03: Receivables Turnover (Closing)

| | |
|---|---|
| Metric | `receivables_turnover` |
| Description | Revenue / Closing Accounts Receivable |
| Expression | `revenue / receivables` |
| Required inputs | `revenue`, `receivables` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | Revenue stands in for credit sales, and the closing receivables balance for the average. |
| Source reference | F09!C41:D41 |
| Version | 1 |
| Source conflict | F09 uses Closing AR; R08/Average uses Avg AR |

### RAT-EFF-04: Inventory Turnover (Closing)

| | |
|---|---|
| Metric | `inventory_turnover` |
| Description | COGS / Closing Inventory |
| Expression | `cogs / inventory` |
| Required inputs | `cogs`, `inventory` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing inventory balance stands in for the average. |
| Source reference | F09!C42:D42 |
| Version | 1 |
| Source conflict | F09 uses Closing Inventory; R08/Average uses Avg Inventory |

### RAT-EFF-05: Payables Turnover (F09 COGS / Closing AP)

| | |
|---|---|
| Metric | `payables_turnover` |
| Description | COGS / Closing Accounts Payable |
| Expression | `cogs / payables` |
| Required inputs | `cogs`, `payables` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | Cost of sales stands in for credit purchases, and the closing payables balance for the average. |
| Source reference | F09!C43:D43 |
| Version | 1 |
| Source conflict | F09 uses COGS/Closing AP = 20.00; R08 Purchases/Avg AP is RAT-EFF-05R = 22.31 |

### RAT-EFF-05R: Payables Turnover (R08 Purchases / Avg AP)

| | |
|---|---|
| Metric | `payables_turnover_purchases_avg` |
| Description | Derived Purchases / Average Accounts Payable |
| Expression | `STM-001 / ((payables_open + payables) / 2)` |
| Required inputs | `STM-001`, `payables_open`, `payables` |
| Result when complete | CALCULATED |
| Basis | AVERAGE |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R08!D13 |
| Version | 1 |
| Source conflict | R08 Schedule III uses derived purchases |

### RAT-EFF-06: Net Capital Turnover (x)

| | |
|---|---|
| Metric | `net_capital_turnover` |
| Description | Revenue / Net Working Capital |
| Expression | `revenue / RAT-LIQ-04` |
| Required inputs | `revenue`, `RAT-LIQ-04` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R08!D14 |
| Version | 1 |

### RAT-LIQ-01: Current Ratio

| | |
|---|---|
| Metric | `current_ratio` |
| Description | Total Current Assets / Total Current Liabilities |
| Expression | `INP-001 / INP-004` |
| Required inputs | `INP-001`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C7:D7 |
| Version | 1 |

### RAT-LIQ-02: Quick Ratio

| | |
|---|---|
| Metric | `quick_ratio` |
| Description | (Total Current Assets - Inventory) / Total Current Liabilities |
| Expression | `(INP-001 - inventory) / INP-004` |
| Required inputs | `INP-001`, `inventory`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C8:D8 |
| Version | 1 |

### RAT-LIQ-03: Liquid (Cash + STI) Ratio

| | |
|---|---|
| Metric | `liquid_ratio` |
| Description | (Cash + Short-Term Investments) / Current Liabilities |
| Expression | `INP-LIQ / INP-004` |
| Required inputs | `INP-LIQ`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C9:D9 |
| Version | 1 |
| Source conflict | F09 Cash ratio includes STI; strict Cash / CL is RAT-LIQ-03A |

### RAT-LIQ-03A: Strict Cash Ratio

| | |
|---|---|
| Metric | `cash_ratio` |
| Description | Cash / Current Liabilities |
| Expression | `cash / INP-004` |
| Required inputs | `cash`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | FinAI Standard |
| Version | 1 |
| Source conflict | Separated from RAT-LIQ-03 to avoid overwriting |

### RAT-LIQ-04: Net Working Capital

| | |
|---|---|
| Metric | `working_capital` |
| Description | Total Current Assets - Total Current Liabilities |
| Expression | `INP-001 - INP-004` |
| Required inputs | `INP-001`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F09!C10:D10 |
| Version | 1 |

### RAT-LIQ-05: Defensive Interval (Days)

| | |
|---|---|
| Metric | `defensive_interval` |
| Description | (Cash + STI + AR) / ((COGS + Opex) / DaysInYear) |
| Expression | `(INP-LIQ + receivables) / ((cogs + INP-008) / days_in_year)` |
| Required inputs | `INP-LIQ`, `receivables`, `cogs`, `INP-008`, `days_in_year` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | DAYS |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C11:D11 |
| Version | 1 |

### RAT-LIQ-07: Capital Employed

| | |
|---|---|
| Metric | `capital_employed` |
| Description | Total Assets - Current Liabilities |
| Expression | `INP-003 - INP-004` |
| Required inputs | `INP-003`, `INP-004` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### RAT-PRF-01: Gross Margin %

| | |
|---|---|
| Metric | `gross_margin` |
| Description | Gross Profit / Revenue * 100 |
| Expression | `INP-007 / revenue * 100` |
| Required inputs | `INP-007`, `revenue` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C27:D27 |
| Version | 1 |

### RAT-PRF-02: EBITDA Margin %

| | |
|---|---|
| Metric | `ebitda_margin` |
| Description | EBITDA / Revenue * 100 |
| Expression | `INP-009 / revenue * 100` |
| Required inputs | `INP-009`, `revenue` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C28:D28 |
| Version | 1 |

### RAT-PRF-03: EBIT Margin %

| | |
|---|---|
| Metric | `ebit_margin` |
| Description | EBIT / Revenue * 100 |
| Expression | `INP-010 / revenue * 100` |
| Required inputs | `INP-010`, `revenue` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C29:D29 |
| Version | 1 |

### RAT-PRF-04: Pre-Tax Margin %

| | |
|---|---|
| Metric | `pretax_margin` |
| Description | PBT / Revenue * 100 |
| Expression | `INP-011 / revenue * 100` |
| Required inputs | `INP-011`, `revenue` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C30:D30 |
| Version | 1 |

### RAT-PRF-05: Net Profit Margin %

| | |
|---|---|
| Metric | `net_margin` |
| Description | Net Income / Revenue * 100 |
| Expression | `INP-012 / revenue * 100` |
| Required inputs | `INP-012`, `revenue` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C31:D31 |
| Version | 1 |

### RAT-PRF-06: Return on Assets (ROA %)

| | |
|---|---|
| Metric | `roa` |
| Description | Net Income / Closing Total Assets * 100 |
| Expression | `INP-012 / INP-003 * 100` |
| Required inputs | `INP-012`, `INP-003` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing total assets stand in for the average. |
| Source reference | F09!C32:D32 |
| Version | 1 |

### RAT-PRF-07: Return on Equity (ROE Closing %)

| | |
|---|---|
| Metric | `roe` |
| Description | Net Income / Closing Total Equity * 100 |
| Expression | `INP-012 / INP-006 * 100` |
| Required inputs | `INP-012`, `INP-006` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing equity stands in for the average. |
| Source reference | F09!C33:D33 |
| Version | 1 |
| Source conflict | F09 uses Closing Equity; R08 Average Equity is RAT-PRF-07R |

### RAT-PRF-07R: Return on Equity (R08 Average %)

| | |
|---|---|
| Metric | `roe_average` |
| Description | Net Income / Average Total Equity * 100 |
| Expression | `INP-012 / ((total_equity_open + INP-006) / 2) * 100` |
| Required inputs | `INP-012`, `total_equity_open`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | AVERAGE |
| Currency | PERCENT |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R08!D10 |
| Version | 1 |
| Source conflict | R08 Schedule III average equity variant |

### RAT-PRF-08: Return on Capital Employed (ROCE %)

| | |
|---|---|
| Metric | `roce` |
| Description | EBIT / (Total Assets - Current Liabilities) * 100 |
| Expression | `INP-010 / (INP-003 - INP-004) * 100` |
| Required inputs | `INP-010`, `INP-003`, `INP-004` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing capital employed stands in for the average. |
| Source reference | F09!C34:D34 |
| Version | 1 |

### RAT-PRF-09: Return on Invested Capital (ROIC %)

| | |
|---|---|
| Metric | `roic` |
| Description | EBIT * (1 - Tax / PBT) / (Total Debt + Equity - Cash - STI) * 100 |
| Expression | `plugin:ratios.roic` |
| Required inputs | `INP-010`, `tax`, `INP-011`, `INP-DEBT`, `INP-006`, `INP-LIQ` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C35:D35 |
| Version | 1 |

### RAT-PRF-10: Effective Tax Rate %

| | |
|---|---|
| Metric | `effective_tax_rate` |
| Description | Income Tax Expense / Profit Before Tax * 100 |
| Expression | `tax / INP-011 * 100` |
| Required inputs | `tax`, `INP-011` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Applies when | `INP-011` > 0 (otherwise NOT_APPLICABLE: There is no profit before tax, so a tax rate on it has no meaning.) |
| Version | 1 |

### RAT-SOL-01: Debt-to-Equity

| | |
|---|---|
| Metric | `debt_to_equity` |
| Description | Total Debt / Total Equity |
| Expression | `INP-DEBT / INP-006` |
| Required inputs | `INP-DEBT`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C15:D15 |
| Version | 1 |

### RAT-SOL-02: Debt Ratio (Total Liabilities / Assets)

| | |
|---|---|
| Metric | `liabilities_to_assets` |
| Description | Total Liabilities / Total Assets |
| Expression | `INP-005 / INP-003` |
| Required inputs | `INP-005`, `INP-003` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C16:D16 |
| Version | 1 |
| Source conflict | F09 Debt ratio = Total Liabilities / TA; strict Debt / TA is RAT-SOL-02A |

### RAT-SOL-02A: Debt-to-Assets (Interest-Bearing)

| | |
|---|---|
| Metric | `debt_to_assets` |
| Description | Total Interest-Bearing Debt / Total Assets |
| Expression | `INP-DEBT / INP-003` |
| Required inputs | `INP-DEBT`, `INP-003` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | FinAI Standard |
| Version | 1 |
| Source conflict | Separated from RAT-SOL-02 |

### RAT-SOL-03: Equity Ratio

| | |
|---|---|
| Metric | `equity_ratio` |
| Description | Total Equity / Total Assets |
| Expression | `INP-006 / INP-003` |
| Required inputs | `INP-006`, `INP-003` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C17:D17 |
| Version | 1 |

### RAT-SOL-04: Equity Multiplier

| | |
|---|---|
| Metric | `equity_multiplier` |
| Description | Total Assets / Total Equity |
| Expression | `INP-003 / INP-006` |
| Required inputs | `INP-003`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C18:D18 |
| Version | 1 |

### RAT-SOL-05: Debt / EBITDA

| | |
|---|---|
| Metric | `debt_to_ebitda` |
| Description | Total Debt / EBITDA |
| Expression | `INP-DEBT / INP-009` |
| Required inputs | `INP-DEBT`, `INP-009` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C19:D19 |
| Version | 1 |

### RAT-SOL-06: Net Debt / EBITDA

| | |
|---|---|
| Metric | `net_debt_to_ebitda` |
| Description | (Total Debt - Cash - STI) / EBITDA |
| Expression | `(INP-DEBT - INP-LIQ) / INP-009` |
| Required inputs | `INP-DEBT`, `INP-LIQ`, `INP-009` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C20:D20 |
| Version | 1 |

### RAT-SOL-07: Interest Coverage (EBIT)

| | |
|---|---|
| Metric | `interest_cover` |
| Description | EBIT / Interest Expense |
| Expression | `INP-010 / finance_cost` |
| Required inputs | `INP-010`, `finance_cost` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C21:D21 |
| Version | 1 |

### RAT-SOL-08: EBITDA Interest Coverage

| | |
|---|---|
| Metric | `ebitda_cover` |
| Description | EBITDA / Interest Expense |
| Expression | `INP-009 / finance_cost` |
| Required inputs | `INP-009`, `finance_cost` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C22:D22 |
| Version | 1 |

### RAT-SOL-09: DSCR (F09 Scheduled Policy)

| | |
|---|---|
| Metric | `debt_service_cover` |
| Description | EBITDA / (Interest Expense + Scheduled Principal Repayment) |
| Expression | `INP-009 / (finance_cost + scheduled_ltd_repayment)` |
| Required inputs | `INP-009`, `finance_cost`, `scheduled_ltd_repayment` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C23:D23 |
| Version | 1 |
| Source conflict | F09 uses scheduled repayment; C05 actual reduction is RAT-SOL-09C; R08 cash earnings is RAT-SOL-09R |

### RAT-SOL-09C: DSCR (C05 Actual Debt Reduction)

| | |
|---|---|
| Metric | `dscr_actual_debt_reduction` |
| Description | EBITDA / (Interest Expense + Actual Net Debt Principal Reduction) |
| Expression | `INP-009 / (finance_cost + principal_reduction_actual)` |
| Required inputs | `INP-009`, `finance_cost`, `principal_reduction_actual` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | C05!C13 |
| Version | 1 |
| Source conflict | C05 Cash Flow debt reduction variant |

### RAT-SOL-09R: DSCR (R08 Schedule III Regulatory)

| | |
|---|---|
| Metric | `dscr_schedule_iii` |
| Description | (Net Income + D&A + Interest) / (Interest + Principal Repayment) |
| Expression | `(INP-012 + depreciation + finance_cost) / (finance_cost + principal_reduction_actual)` |
| Required inputs | `INP-012`, `depreciation`, `finance_cost`, `scheduled_ltd_repayment` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R08!D9 |
| Version | 1 |
| Source conflict | Schedule III statutory earnings available for debt service |

### RAT-SOL-10: Liabilities to Equity

| | |
|---|---|
| Metric | `liabilities_to_equity` |
| Description | Total Liabilities / Total Equity |
| Expression | `INP-005 / INP-006` |
| Required inputs | `INP-005`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Applies when | `INP-006` > 0 (otherwise NOT_APPLICABLE: Equity is not above zero, so a ratio to it is not meaningful.) |
| Version | 1 |

### RAT-VAL-02: Book Value Per Share (BVPS)

| | |
|---|---|
| Metric | `book_value_per_share` |
| Description | Total Equity / Shares Outstanding |
| Expression | `INP-006 / shares_outstanding` |
| Required inputs | `INP-006`, `shares_outstanding` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C52:D52 |
| Version | 1 |

### RAT-VAL-03: Price / Earnings (P/E x)

| | |
|---|---|
| Metric | `pe_ratio` |
| Description | Share Price / EPS |
| Expression | `share_price / INP-013` |
| Required inputs | `share_price`, `INP-013` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C53:D53 |
| Version | 1 |

### RAT-VAL-04: Price / Book (P/B x)

| | |
|---|---|
| Metric | `pb_ratio` |
| Description | Share Price / BVPS |
| Expression | `share_price / RAT-VAL-02` |
| Required inputs | `share_price`, `RAT-VAL-02` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C54:D54 |
| Version | 1 |

### RAT-VAL-05: Earnings Yield

| | |
|---|---|
| Metric | `earnings_yield` |
| Description | EPS / Share Price * 100 |
| Expression | `INP-013 / share_price * 100` |
| Required inputs | `INP-013`, `share_price` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | PERCENT |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C55:D55 |
| Version | 1 |

### RAT-VAL-06: Market Capitalisation

| | |
|---|---|
| Metric | `market_cap` |
| Description | Share Price * Shares Outstanding |
| Expression | `share_price * shares_outstanding` |
| Required inputs | `share_price`, `shares_outstanding` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F09!C56:D56 |
| Version | 1 |

### RAT-VAL-07: Enterprise Value (EV)

| | |
|---|---|
| Metric | `enterprise_value` |
| Description | Market Cap + Total Debt - Cash - STI |
| Expression | `RAT-VAL-06 + INP-DEBT - INP-LIQ` |
| Required inputs | `RAT-VAL-06`, `INP-DEBT`, `INP-LIQ` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F09!C57:D57 |
| Version | 1 |

### RAT-VAL-08: EV / EBITDA (x)

| | |
|---|---|
| Metric | `ev_to_ebitda` |
| Description | Enterprise Value / EBITDA |
| Expression | `RAT-VAL-07 / INP-009` |
| Required inputs | `RAT-VAL-07`, `INP-009` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C58:D58 |
| Version | 1 |

### RAT-VAL-09: EV / Revenue (x)

| | |
|---|---|
| Metric | `ev_to_revenue` |
| Description | Enterprise Value / Revenue |
| Expression | `RAT-VAL-07 / revenue` |
| Required inputs | `RAT-VAL-07`, `revenue` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C59:D59 |
| Version | 1 |

## REGULATORY

### REG-R08-SCH3: Schedule III 11 Statutory Ratios (>25% Flags)

| | |
|---|---|
| Metric | `schedule_iii_explain_count` |
| Description | Evaluates Schedule III (a)–(k) using average denominators & purchases and counts \|YoY%\| > 25% |
| Expression | `plugin:assurance.schedule_iii` |
| Required inputs | `RAT-LIQ-01`, `RAT-SOL-01`, `RAT-SOL-09R`, `RAT-PRF-07R`, `RAT-EFF-05R`, `RAT-EFF-06`, `RAT-PRF-05`, `RAT-PRF-08` |
| Result when complete | CALCULATED |
| Basis | AVERAGE |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 0 places, HALF_UP |
| Source reference | R08!F18 |
| Version | 1 |

## SCORES

### SCR-ALT-Z: Altman Z-Score (Public / Market Equity)

| | |
|---|---|
| Metric | `altman_z` |
| Description | 1.2*WC/TA + 1.4*RE/TA + 3.3*EBIT/TA + 0.6*(Mcap/TL) + 1.0*Rev/TA |
| Expression | `plugin:scores.altman_z` |
| Required inputs | `RAT-LIQ-04`, `INP-003`, `retained_earnings`, `INP-010`, `RAT-VAL-06`, `INP-005`, `revenue` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R01!B16:D22 |
| Version | 1 |
| Source conflict | Public Z uses Market Cap; Book Equity Z-double-prime is SCR-ALT-ZPP |

### SCR-ALT-ZPP: Altman Z'-double-prime (Private/Service)

| | |
|---|---|
| Metric | `altman_z_double_prime` |
| Description | 6.56*WC/TA + 3.26*RE/TA + 6.72*EBIT/TA + 1.05*BookEquity/TL |
| Expression | `plugin:scores.altman_zpp` |
| Required inputs | `RAT-LIQ-04`, `INP-003`, `retained_earnings`, `INP-010`, `INP-006`, `INP-005` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R01!B7:D12 |
| Version | 1 |

### SCR-BEN-M: Beneish M-Score (8-Variable Manipulation)

| | |
|---|---|
| Metric | `beneish_m` |
| Description | -4.84 + 0.92*DSRI + 0.528*GMI + 0.404*AQI + 0.892*SGI + 0.115*DEPI - 0.172*SGAI + 4.679*TATA - 0.327*LVGI |
| Expression | `plugin:scores.beneish_m` |
| Required inputs | `receivables`, `revenue`, `INP-007`, `INP-001`, `STM-002`, `INP-003`, `depreciation`, `opex`, `INP-012`, `STM-003`, `INP-005` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | R09!B7:C16 |
| Version | 1 |

### SCR-PIO-F: Piotroski F-Score (0–9)

| | |
|---|---|
| Metric | `piotroski_f` |
| Description | Sum of 9 binary Profitability, Leverage/Liquidity, and Operating Efficiency signals |
| Expression | `plugin:scores.piotroski_f` |
| Required inputs | `INP-012`, `INP-003`, `STM-003`, `long_term_debt`, `RAT-LIQ-01`, `share_capital`, `RAT-PRF-01`, `RAT-EFF-01` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | RATIO |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 0 places, HALF_UP |
| Source reference | R01!B26:D36 |
| Version | 1 |

## STATEMENTS

### STM-001: Derived Purchases

| | |
|---|---|
| Metric | `purchases` |
| Description | COGS + Closing Inventory - Opening Inventory |
| Expression | `cogs + inventory - inventory_open` |
| Required inputs | `cogs`, `inventory`, `inventory_open` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | A06 AP!C8 |
| Version | 1 |
| Source conflict | Used for R08 Schedule III Payables Turnover |

### STM-002: Depreciable PP&E (excl. Land)

| | |
|---|---|
| Metric | `depreciable_ppe` |
| Description | Total Long-Term Assets - Land |
| Expression | `INP-002 - land` |
| Required inputs | `INP-002`, `land` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | A11 FA |
| Version | 1 |

### STM-003: Cash Flow from Operations (CFO)

| | |
|---|---|
| Metric | `operating_cash_flow` |
| Description | Net Income + D&A - ΔAR - ΔInventory + ΔAP + Other WC |
| Expression | `plugin:statements.cfo` |
| Required inputs | `INP-012`, `depreciation`, `receivables`, `receivables_open`, `inventory`, `inventory_open`, `payables`, `payables_open` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | A23 CF!C54 |
| Version | 1 |

### STM-004: Cash Flow from Investing (CFI)

| | |
|---|---|
| Metric | `investing_cash_flow` |
| Description | -(ΔPP&E_net + D&A + ΔSTI) |
| Expression | `plugin:statements.cfi` |
| Required inputs | `INP-002`, `non_current_assets_open`, `depreciation`, `short_term_investments`, `short_term_investments_open` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | A23 CF!C58 |
| Version | 1 |

### STM-005: Cash Flow from Financing (CFF)

| | |
|---|---|
| Metric | `financing_cash_flow` |
| Description | ΔSTD + ΔLTD + ΔShare Capital - Dividends |
| Expression | `plugin:statements.cff` |
| Required inputs | `short_term_debt`, `short_term_debt_open`, `long_term_debt`, `long_term_debt_open`, `share_capital`, `share_capital_open`, `INP-014` |
| Result when complete | CALCULATED |
| Basis | FLOW |
| Currency | FUNCTIONAL |
| Periods | COMPARATIVE_REQUIRED |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | A23 CF!C64 |
| Version | 1 |

### STM-BSCHK: Balance Sheet Check

| | |
|---|---|
| Metric | `balance_sheet_difference` |
| Description | Total Assets - Total Liabilities - Total Equity (zero when the balance sheet balances) |
| Expression | `INP-003 - INP-005 - INP-006` |
| Required inputs | `INP-003`, `INP-005`, `INP-006` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

## TREASURY

### TRS-F08-MINCASH: Minimum Operating Cash Buffer

| | |
|---|---|
| Metric | `minimum_operating_cash` |
| Description | (COGS + Opex + Interest + Tax) / DaysInYear * MinCashDays |
| Expression | `(cogs + INP-008 + finance_cost + tax) / days_in_year * min_operating_cash_days` |
| Required inputs | `cogs`, `INP-008`, `finance_cost`, `tax`, `days_in_year`, `min_operating_cash_days` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F08!C9 |
| Version | 1 |

### TRS-F08-PREPAY: Treasury Debt Prepayment vs STI Deployment

| | |
|---|---|
| Metric | `surplus_debt_analysis` |
| Description | Compares after-tax debt prepay saving vs after-tax STI return on deployable surplus |
| Expression | `plugin:treasury.surplus_analysis` |
| Required inputs | `TRS-F08-SURPLUS`, `INP-DEBT`, `finance_cost`, `INP-011`, `tax`, `sti_market_yield` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F08!C13:C18 |
| Version | 1 |

### TRS-F08-SURPLUS: Surplus Cash & Marketable Liquidity

| | |
|---|---|
| Metric | `surplus_liquidity` |
| Description | (Cash + STI) - Minimum Operating Cash |
| Expression | `INP-LIQ - TRS-F08-MINCASH` |
| Required inputs | `INP-LIQ`, `TRS-F08-MINCASH` |
| Result when complete | CALCULATED |
| Basis | DYNAMIC |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Source reference | F08!C11 |
| Version | 1 |

## WORKING_CAPITAL

### RAT-WC-05: Operating Net Working Capital

| | |
|---|---|
| Metric | `operating_working_capital` |
| Description | Trade Receivables + Inventory - Trade Payables |
| Expression | `receivables + inventory - payables` |
| Required inputs | `receivables`, `inventory`, `payables` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | FUNCTIONAL |
| Periods | ALL |
| Precision and rounding | 2 places, HALF_UP |
| Version | 1 |

### RAT-WC-01: Days Sales Outstanding (DSO Closing)

| | |
|---|---|
| Metric | `dso` |
| Description | (Closing AR / Revenue) * DaysInYear |
| Expression | `receivables / revenue * days_in_year` |
| Required inputs | `receivables`, `revenue`, `days_in_year` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | DAYS |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | Revenue stands in for credit sales, and the closing receivables balance for the average. |
| Source reference | F09!C44:D44 |
| Version | 1 |

### RAT-WC-02: Days Inventory Outstanding (DIO Closing)

| | |
|---|---|
| Metric | `dio` |
| Description | (Closing Inventory / COGS) * DaysInYear |
| Expression | `inventory / cogs * days_in_year` |
| Required inputs | `inventory`, `cogs`, `days_in_year` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | DAYS |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | The closing inventory balance stands in for the average. |
| Source reference | F09!C45:D45 |
| Version | 1 |

### RAT-WC-03: Days Payable Outstanding (DPO Closing)

| | |
|---|---|
| Metric | `dpo` |
| Description | (Closing AP / COGS) * DaysInYear |
| Expression | `payables / cogs * days_in_year` |
| Required inputs | `payables`, `cogs`, `days_in_year` |
| Result when complete | ESTIMATED |
| Basis | CLOSING |
| Currency | DAYS |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Proxy (ESTIMATED) | Cost of sales stands in for credit purchases, and the closing payables balance for the average. |
| Source reference | F09!C46:D46 |
| Version | 1 |

### RAT-WC-04: Cash Conversion Cycle (Days)

| | |
|---|---|
| Metric | `cash_conversion_cycle` |
| Description | DSO + DIO - DPO |
| Expression | `RAT-WC-01 + RAT-WC-02 - RAT-WC-03` |
| Required inputs | `RAT-WC-01`, `RAT-WC-02`, `RAT-WC-03` |
| Result when complete | CALCULATED |
| Basis | CLOSING |
| Currency | DAYS |
| Periods | ALL |
| Precision and rounding | 4 places, HALF_UP |
| Source reference | F09!C47:D47 |
| Version | 1 |

## Source conflicts in the reference workbook

| Formula | Worksheet | Cell | Resolution | Status |
|---|---|---|---|---|
| RAT-EFF-05 | F09 Financial Ratios | D43 | F09 D43 & D46 (DPO=18.25d) explicitly use COGS; R08 D13 (22.3077x) uses Derived Purchases ($725k) | RESOLVED |
| RAT-LIQ-03 | F09 Financial Ratios | D9 | Prevents F09 (Cash+STI)/CL from overwriting strict Cash/CL definition | RESOLVED |
| RAT-PRF-07 | F09 Financial Ratios vs R08 | F09!D33 vs R08!D10 | F09 evaluates year-end return on closing equity; R08 statutory Schedule III uses average equity | RESOLVED |
| RAT-SOL-02 | F09 Financial Ratios | D16 | Distinct metric keys prevent silent overwrite | RESOLVED |
| RAT-SOL-09 | F09 Financial Ratios | C23:D23 | F09 models policy debt service coverage; separated from C05 (RAT-SOL-09C = 3.4665) and R08 (RAT-SOL-09R = 2.6849) | RESOLVED |
| RAT-SOL-09C | C05 Debt & Financing | C13 | Preserves C05 actual cash debt reduction without overwriting F09 | RESOLVED |
| RAT-SOL-09R | R08 Regulatory Reporting | D9 | Registered under R08 statutory compliance schedule | RESOLVED |
| SCR-ALT-Z | R01 Financial Risk | D21 vs D11 | R01 D21 uses market equity (5.9791 at coeff 1.0; DB coeff 0.999 gives 5.9783); D11 uses book equity | RESOLVED |

## Additions of 2026-11-18

| Output | Definition | Status rule |
|---|---|---|
| Expense share (`composition_share_pct`, `share_pct`) | Part ÷ total expenses × 100, one decimal | Not given when total expenses are not above zero |
| Ratio review limits (`review_below`, `review_above`) | As held in `ratio_definitions` | The `review` flag is set when the value lies outside them |
| Model result status | FORECAST (projected cash flows, earnings or dividends), ESTIMATED (market or peer assumptions), CALCULATED (exact from the inputs) | Per model kind (`model_kinds.result_status`); scenario rows SCENARIO |
| Diluted EPS (INP-013D) | Net income ÷ weighted average diluted shares (company assumption) | MISSING_INPUT without the diluted share count; profit adjustments for dilutive instruments are not modelled |
| Direct-method cash flow | For each posted journal moving a cash account: each non-cash line's cash effect = −(debit − credit); activity from the account's cash-flow tag, line from its subtype (`direct_cash_flow_map`) | `agrees` is false if the lines differ from the cash accounts' movement; derived (with a notice) where the range holds uploaded statements |
