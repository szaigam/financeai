# FinAI Suite: calculation test report

Tests of the deterministic calculation engine and the formula registry (Prompt 2), as run on 2026-11-17.

## 1. Results

| Suite | Result |
|---|---|
| Engine, all tests (`services/calc`, pytest) | 362 passed, 0 failed |
| Engine, calculation standard (`tests/test_calculation_engine.py`, the real registry exported from the database) | 13 passed |
| Engine, corporate finance models (`tests/test_corporate.py`) | 46 passed |
| API, formula registry, workbook parity and financial analysis (`formula-registry`, `workbook-parity`, `financial-analysis`) | 16 passed |
| API, complete suite in one pass on the Prompt 2 build | 621 passed, 0 failed |

## 2. What the calculation tests cover

| Area (brief section 20) | Test |
|---|---|
| Formula unit tests | Each new formula on the baseline: effective tax rate, net debt, capital employed, operating working capital, liabilities to equity, EPS |
| Regression | FY2014 and FY2015 baseline figures (FINAI_FINANCIAL_VALIDATION_REPORT.md), and the reference workbook through upload, mapping, posting and the registry (`formula-registry.test.ts`: Piotroski F 7, ROE 40.8091%, DSCR, materiality and others) |
| Dependencies | Opening figures from the same formulas on the comparative period (average-equity ROE, purchases, payables turnover); a missing input BLOCKS the formulas that depend on it; impact analysis recalculates downstream formulas only (`formula-registry.test.ts`) |
| Zero values | A zero denominator is NOT_APPLICABLE, never a number; no formula and no API request can choose otherwise |
| Negative values and sign changes | A loss gives no effective tax rate; negative equity gives no ratio to equity; growth from a zero base gives no percentage (`treasury.test.ts`, "no prior revenue"). The rule also refuses a negative base, but no test exercises that case yet |
| Negative equity | Total equity negative, the ratio withheld, the unbalanced balance sheet shown rather than forced to balance |
| Missing periods and opening balances | Average-basis ratios are MISSING_INPUT without a comparative period; closing-balance proxies are ESTIMATED with the assumption stated |
| Missing inputs | Named, with where they come from, what they hold up and what to do; UNMAPPED while uploaded lines wait for an account |
| Unverified data | Posted debits and credits that do not agree make ledger results UNVERIFIED |
| Different currencies | Registry inputs are in the functional currency only; the INR company in `formula-registry.test.ts` runs without conversion |
| Duplicate inputs | Duplicate journals detected (`data-foundation.test.ts`); the same figures uploaded twice post nothing (`trial-balance.test.ts`) |
| Conflicting sources | The reference workbook's alternative worksheets recorded in `financial_formula_conflicts`; the primary sheets used |
| Formula version changes | Version 2 of EBIT, profit before tax, total liabilities, total equity and materiality, with version 1 kept; custom formula versioning and rollback (`formula-registry.test.ts`) |
| Balance sheet and trial balance reconciliation | Balance sheet check formula (zero on the baseline); trial balance checks (`test_trial_balance_checks.py`) |
| Corporate finance | NPV, IRR, MIRR, payback, discounted payback, profitability index, WACC, DCF (WACC must exceed growth), comparables, LBO (MOIC, IRR, sensitivity), merger (accretion and dilution, synergies, integration costs), purchase price allocation (`test_corporate.py`, `test_calculation_engine.py`) |

## 3. Not covered

Diluted EPS (no weighted diluted share count exists as an input), the direct cash flow method (not built), and
consolidation-level ratios beyond those in `test_consolidation.py`.
