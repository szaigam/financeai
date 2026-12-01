# FinAI Suite — Formula Completion Report

Date: 2026-12-01. Registry: `financial_formula_definitions` (98 active formulas, versioned in
`financial_formula_versions`).

## Original condition

For the company "syed" (March 2026), 72 of 98 formulas produced a value (55 calculated, 10 estimated, 7 actual). The
other 26 returned MISSING_INPUT or BLOCKED. It was not known whether those 26 were implemented and correct, or only
unreachable.

## Method

The current registry was exported unchanged from the database to
`services/calc/tests/fixtures/formula_registry_current.json` and run through the engine
(`services/calc/tests/test_formula_completion.py`) against one hand-built company whose figures make every result
checkable by hand: revenue 12m, cost of sales 6m, operating costs 2.4m, depreciation 0.6m, finance cost 0.2m, tax 0.7m;
share price 50, 300,000 shares, beta 1.2, risk-free 7%, equity premium 6%, and so on.

## Results

With every market and policy input supplied, **97 of 98 formulas calculate**. Hand-checked values:

| Formula | Hand calculation | Engine |
|---|---|---|
| Market capitalisation | 50 × 300,000 | 15,000,000.00 |
| Enterprise value | 15m + debt 2m − liquid assets 2m | 15,000,000.00 |
| EV / EBITDA | 15m ÷ 3.6m | 4.1667 |
| EV / revenue | 15m ÷ 12m | 1.2500 |
| EPS / diluted EPS | 2.1m ÷ 300,000 / ÷ 310,000 | 7.0000 / 6.7742 |
| P/E | 50 ÷ 7 | 7.1429 |
| Earnings yield | 7 ÷ 50 | 14.0000% |
| Book value per share / P/B | 7.3m ÷ 300,000; 50 ÷ 24.33 | 24.3333 / 2.0548 |
| Market value added | 15m − 7.3m | 7,700,000.00 |
| WACC | 15/17 × (7% + 1.2 × 6%) + 2/17 × 10% × (1 − 25%) | 13.41% |
| Sustainable growth | ROE 28.77% × 70% retained = 20.14%; ÷ (1 − 20.14%) | 25.21% |
| Internal growth | ROA 19.09% × 70% = 13.36%; ÷ (1 − 13.36%) | 15.42% |
| Audit materiality | 5% × profit before tax 2.8m | 140,000.00 |
| Minimum operating cash | (6m + 2.4m + 0.2m + 0.7m) ÷ 365 × 30 days | 764,383.56 |
| Surplus liquidity | liquid assets 2m − minimum cash | 1,235,616.44 |
| Debt service cover | EBITDA 3.6m ÷ (0.2m + 0.4m) | 6.0000 |

Capital structure, EVA, Altman Z, AFN, the five-year forecast, the flexed EBITDA bridge, surplus-debt analysis and the
statement-movement flags also complete (their detail is covered by their own engine tests).

The remaining formula, **DSCR on actual debt reduction**, needs principal actually repaid, which only loan
transactions in the ledger can supply. It reports exactly that.

With no market inputs, every dependent formula returns no value, status INCOMPLETE and the list of missing inputs —
never a number.

A month annualised gives the year's ratios exactly (EV/EBITDA, materiality, minimum cash, asset turnover, ROE, ROCE,
DSO, DPO, debt/EBITDA); P/E differs only in the fourth decimal because EPS is rounded to four places.

## Defects found and fixed

1. **Sustainable and internal growth returned the AFN amount** (−530,400) instead of a rate: the registry names
   `sgr_pct`/`igr_pct`, the engine knew only `sgr`/`igr` and fell back to AFN. Fixed in
   `services/calc/app/plugins/formula_registry.py`; an unknown name is now an error, never AFN.
2. **The five-year forecast could run before profit before tax existed** and report "effective tax rate missing" for a
   profitable company: it read eight values it did not declare. Migration `115_forecast_formula_dependencies.sql`
   declares them (new formula version). A test now runs the whole registry twice, the second time with every result
   already known, and fails if any result changes — the check that found this.
3. Carried from the earlier phase: 23 formulas annualised by `12 / period_months` (migrations 108–110).

## Why 26 formulas still show no value for "syed"

They are implemented and tested. They wait on inputs only the company can give, entered under Administration →
Entity Management → Assumptions:

| Input | Formulas it unlocks |
|---|---|
| Share price, shares outstanding | Market cap, EV, EV/EBITDA, EV/revenue, P/E, P/B, earnings yield, EPS, book value per share, MVA, Altman Z |
| Diluted shares | Diluted EPS |
| Risk-free rate, beta, equity risk premium | WACC, capital structure, EVA |
| Audit materiality % | Overall materiality, statement-movement flags |
| Minimum operating cash days, market yield on short-term investments | Minimum operating cash, surplus liquidity, surplus-debt analysis |
| Revenue growth, fade, capex %, payout, terminal growth, depreciation rate, scheduled repayment | AFN, SGR, IGR, flexed EBITDA bridge, five-year forecast, debt service cover |

The assumptions screen suggests the last row from the ledger (growth 14.71%, fade 0, capex 0.8%, depreciation 0.63%,
repayment 0, payout 0%) and shows, under each field, the formulas it feeds. Market data is never suggested.

## Tests

`npm run test:calc`: 379 passed: the 369 restored tests, 7 new formula-completion tests, 2 new cash-flow tests and 1 new observation test.
