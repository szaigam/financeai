# FinAI Suite: financial validation report

What the calculation engine was checked against, what was found, and what is still open. Figures below are the engine's own
output on the Prompt 2 regression baseline (`services/calc/tests/test_calculation_engine.py`, which runs the real formula
registry exported from the database).

## 1. Regression baseline (Balance Sheet and Income Statement primary worksheets, USD)

| Measure | FY2014 expected | FY2014 engine | FY2015 expected | FY2015 engine | Status |
|---|---|---|---|---|---|
| Revenue | 1,100,000 | 1,100,000 | 1,520,500 | 1,520,500 | Actual (ledger input) |
| Gross profit | 500,000 | 500,000.00 | 820,500 | 820,500.00 | Calculated |
| EBITDA | 275,000 | 275,000.00 | 555,500 | 555,500.00 | Calculated |
| EBIT | 270,000 | 270,000.00 | 550,500 | 550,500.00 | Calculated |
| Profit before tax | 215,000 | 215,000.00 | 501,000 | 501,000.00 | Calculated |
| Profit after tax | 161,250 | 161,250.00 | 375,750 | 375,750.00 | Calculated |
| Total assets | 1,615,000 | 1,615,000.00 | 1,945,000 | 1,945,000.00 | Calculated |
| Total liabilities | 1,130,000 | 1,130,000.00 | 1,024,250 | 1,024,250.00 | Calculated |
| Total equity | 485,000 | 485,000.00 | 920,750 | 920,750.00 | Actual (ledger) |
| Current ratio | ≈ 11.54x | 11.5385 | ≈ 14.29x | 14.2857 | Calculated |
| Gross margin | ≈ 45.45% | 45.4545 | ≈ 53.96% | 53.9625 | Calculated |
| EBITDA margin | 25.00% | 25.0000 | ≈ 36.53% | 36.5340 | Calculated |
| Balance sheet check (assets − liabilities − equity) | 0 | 0.00 | 0 | 0.00 | Calculated |

Further checks on the same data: effective tax rate 25% both years; net debt −200,000 (FY2014) and −510,750 (FY2015);
average-equity ROE 53.4590% in FY2015 from opening equity 485,000 worked out by the same formula on FY2014, and
MISSING_INPUT in FY2014, which has no earlier year. The API's workbook-parity suite (`formula-registry.test.ts`,
`workbook-parity.test.ts`) reproduces the reference workbook's own results through upload, mapping, posting and the
registry, including Piotroski F = 7 and ROE 40.8091%.

The reference workbook contains conflicting alternative worksheets. The primary Balance Sheet and Income Statement are used
throughout; the conflicts are recorded in `financial_formula_conflicts` with the resolution chosen (see the calculation
dictionary), and figures from different worksheets are never merged.

## 2. Defects found and corrected

| Finding | Effect | Correction | Evidence |
|---|---|---|---|
| Three implementations of the same figures: engine statements, registry formulas, and a TypeScript copy that built registry inputs (and the comparative period's derived figures) in the API | Definitions could drift; the TypeScript copy added other income into EBITDA, and guessed land, share capital and R&D from account names | Registry inputs are built by the engine (`/v1/formulas/inputs`) by subtype and tag; opening figures run the registry's own formulas on the comparative period. The TypeScript arithmetic is removed | `test_calculation_engine.py`; `formula-registry.test.ts` unchanged values |
| EBIT (INP-010) added other income in its executable spec while its expression showed none | EBIT overstated where other income exists; the dictionary misdescribed it | EBIT v2 = EBITDA − depreciation; PBT v2 = EBIT + other income − finance costs (PBT unchanged) | `test_profit_before_tax_includes_other_income` |
| Audit materiality (AUD-R07-MAT) assumed 5% when the company set no percentage | An invented assumption | v2 needs the company's percentage; otherwise MISSING_INPUT | Registry v2 |
| 29 formulas allowed a zero denominator to become 0, and custom formulas could choose it | A possible silent zero | Every formula is NOT_AVAILABLE on a zero denominator; the engine has no other branch; the API accepts no other policy | `test_no_formula_puts_a_number_in_place_of_a_zero_denominator` |
| Total equity needed share capital and retained earnings identified first | A company whose equity accounts were not tagged had no total equity, ROE or leverage | Total equity (INP-006 v2) is every equity account plus unclosed profit; share capital and retained earnings are missing (never zero) where untagged | `test_negative_equity_and_sign_changes`; registry tests |
| Results were COMPLETE or INCOMPLETE only | An unavailable figure did not say why or what to do | The status standard (section 3) with an explanation on every unavailable result | `test_unavailable_results_are_explained`, `test_every_formula_states_a_status_from_the_standard` |
| An effective tax rate on a loss, or a ratio to negative equity, produced a number | Misleading figures | Applicability conditions; the result is NOT_APPLICABLE and the number withheld | `test_a_loss_has_no_effective_tax_rate_and_a_zero_denominator_no_ratio` |
| The merger model had no integration costs | Accretion overstated for deals with integration spending | Optional first-year integration costs, after tax | `test_merger_integration_costs_reduce_first_year_earnings` |

## 3. Calculation status standard

| Status | Meaning in this engine |
|---|---|
| ACTUAL | A source value read as it stands (total equity, operating expenses, non-current assets) |
| CALCULATED | Worked out from validated inputs |
| ESTIMATED | Rests on a stated proxy: a closing balance for an average, revenue for credit sales, cost of sales for purchases |
| FORECAST, SCENARIO | From forecast or scenario assumptions |
| PARTIAL | A plugin model could work out some of its parts |
| MISSING_INPUT | A ledger figure or company assumption is absent; names it and where it comes from |
| UNMAPPED | A ledger figure is absent while uploaded lines still wait for an account |
| UNVERIFIED | The company's posted debits and credits do not agree |
| NOT_APPLICABLE | The formula does not apply (zero denominator, loss for a tax rate, negative equity for a ratio to equity) |
| BLOCKED | A formula it depends on could not be worked out |

On the FY2015 baseline: 57 calculated, 10 estimated, 3 actual, 16 missing input (market and company assumptions not given
in the sample, such as share price), 7 blocked by them.

## 4. Brief coverage

| Brief section | Where | Status |
|---|---|---|
| 3 Central architecture (registry, versions, dependencies, validation, execution, precision, persistence, dependency recalculation, audit, errors) | `financial_formula_*`, `financial_calculation_*`, `/v1/formulas/*` | Implemented and tested |
| 5 Income statement (gross profit to EPS, effective tax rate) | Registry INP and RAT-PRF formulas | Implemented; diluted EPS needs a weighted diluted share count, which no input carries (MISSING_INPUT by design) |
| 6 Balance sheet and check | INP-001 to INP-006, STM-BSCHK | Implemented |
| 7 Growth and common size | Engine statement analysis (`/analysis/statements`): no percentage from a zero or negative base | Implemented (earlier increment) |
| 8 to 13 Liquidity, leverage, profitability, coverage, working capital, efficiency | Registry RAT formulas, averages where opening figures exist, proxies marked ESTIMATED | Implemented |
| 14 Cash flow | Indirect method from balance and profit movements (engine `cash_flow`); direct method not built | Indirect: implemented. Direct: NOT_STARTED |
| 16 Dependency graph | FINAI_FORMULA_DEPENDENCY_GRAPH.md; `/v1/formulas/impact` | Implemented |
| 17 Three-statement model | Engine `projection`; shows an unbalanced projection instead of forcing a plug | Implemented |
| 18 WACC, capital budgeting (NPV, IRR, MIRR, payback, discounted payback, PI), DCF (WACC > g enforced), comparables, LBO (MOIC, IRR, sensitivity), merger (accretion and dilution, synergies, integration costs), purchase price allocation (goodwill) | Engine `corporate` plugin | Implemented and tested |
| 19 Calculation API consumed by the web | `/formulas/*`, `/analysis/*`, `/corporate/*`; the web formats only | Implemented |
