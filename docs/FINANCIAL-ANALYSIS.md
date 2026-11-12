# Financial analysis from uploaded statements

How FinAI turns an uploaded balance sheet and income statement into ratios, growth, common-size statements and findings, and how that compares with the reference workbook `Financial_Analysis_Suite_FY2014_FY2015.xlsx`, which was used as the benchmark with the company Avantal.

Nothing here is specific to Avantal. The same path runs for any company. Definitions, thresholds and labels are rows in the database, not code.

## 1. The path a figure takes

| Step | Where | What happens |
|---|---|---|
| Upload | Integrations › Statements (`/accounts/upload`) | CSV or Excel per statement. Columns are periods; rows are lines. |
| Read and map | `statements/automap.ts`, tables `statement_line_rules`, `statement_line_meanings`, `statement_line_maps` | Each line is matched to an account kind by phrase rules, by priority. Totals, ratios, per-share figures and share counts on the income statement are recognised and not posted. A decision a person saved for a company is kept and reused. |
| Check | `statements.ts` preview, checks V1–V18 | Balance sheet balances (V2), totals agree with their lines, the posted balance sheet agrees with the stated total (V18), and the statements end with the company's financial year. A failed check blocks submission and says why. |
| Post | Maker submits, checker approves | One journal per period, posting only the change from the period before. |
| Calculate | Engine `services/calc/app/plugins/treasury.py` (`/v1/analysis/ratios`, `/v1/analysis/statements`) | Measures are worked out from ledger balances. Ratios come from `ratio_definitions`. Growth covers every measure, and common-size statements are produced alongside. |
| Show | Finance › Ratios (`/analysis/ratios`), Finance › Analysis (`/analysis/statements`), overview, exports | Every ratio shows its formula, numerator, denominator, whether it is averaged, and why it is missing when it is. |

Recalculation is automatic. Figures are read from posted journals on each request, so a corrected upload, a reversal or a changed financial year shows at once. Nothing is cached between postings.

## 2. Measures and ratios (configuration)

- **`analysis_measures`**: every measure the engine produces, with its label, its order, whether it appears in the growth table (`in_growth`), its notable growth (`notable_growth_pct`) and whether a rise is unfavourable (`rise_is_bad`).
- **`ratio_definitions`**: one row per ratio:
  - numerator and denominator (measure keys) and multiplier;
  - whether it is multiplied by days in the range, uses averages of opening and closing balances, or requires a positive denominator;
  - unit, and whether lower is better;
  - review limits (`review_below`, `review_above`) and the change worth reporting (`notable_change_pct`).
- **`ratio_compositions`**: ratios built from others. The cash conversion cycle is DSO + DIO − DPO, summed from unrounded values and rounded once.

When a ratio's inputs are not recorded, it is reported as `NOT_AVAILABLE` with a reason. It is never shown as zero. Current cases:

- **Debt service cover**: principal repayments are not recorded (they come from Treasury › debt records).
- **NOPAT and ROIC**: profit before tax is not positive, so there is no effective tax rate.
- **Operating cash flow and the ratios built on it**: the range holds the first uploaded balance sheet with nothing recorded before it, so its figures are balances, not movements.
- Any ratio whose denominator is zero, or negative where that has no meaning.

## 3. Findings (deterministic insights)

The ratio report carries `insights`, worked out by the engine and kept apart from the AI analyst. Each finding gives the figure, the comparative figure, both periods, the formula, the threshold and the source.

| Kind | Raised when |
|---|---|
| `REVIEW` | A ratio is outside its review limit in `ratio_definitions`. |
| `RATIO_CHANGE` | A ratio moved by at least `notable_change_pct` of its earlier value. Described as an improvement or a deterioration according to `lower_is_better`. |
| `GROWTH` | A growth-table measure changed by at least `notable_growth_pct`. Favourable or not according to `rise_is_bad`. |
| `NOT_AVAILABLE` | Ratios could not be calculated, grouped by reason, so a gap is never silent. |

Defaults (migration 077):
- 10% for notable changes and growth;
- current and quick ratio reviewed below 1.0;
- interest and EBITDA cover below 1.5;
- debt service cover below 1.25;
- debt to EBITDA and net debt to EBITDA above 3.0.

Change them in the tables. No release is needed.

## 4. Reference workbook mapping

Results checked against sheets F02 and F09 for FY2014 and FY2015 (test `apps/api/test/modules/financial-analysis.test.ts`, and the live company Avantal).

### Matches the reference exactly (both years)

- **Liquidity:** current, quick, cash, cash and short-term investments, defensive interval.
- **Solvency:**
  - debt to equity, liabilities to assets, equity ratio, equity multiplier, liabilities to equity;
  - debt to EBITDA, net debt to EBITDA (net of cash and short-term investments);
  - interest cover, EBITDA cover.
- **Profitability:** gross, EBITDA, EBIT, pre-tax and net margins; ROA, ROE, ROCE, ROIC (NOPAT at the company's own effective tax rate).
- **Efficiency:** asset and fixed-asset turnover; DSO, DIO, DPO and the cash conversion cycle.
- **Growth:** revenue, gross profit, EBITDA, EBIT, profit before tax, net income, expenses, assets, liabilities, equity, debt and working capital.
- **Cash flow:** FY2015 cash from operations (310,750) and the operating cash flow ratio.

### Differs from the reference, on purpose

| Item | Reference | FinAI | Why |
|---|---|---|---|
| Receivables, inventory and payables turnover | Closing balances | Average of opening and closing where an opening exists (FY2015 receivables turnover 7.42 against 6.61) | Standard practice. The `use_average` column switches it per ratio. |
| Debt service cover | Uses an assumed repayment of 100,000 a year | Not available until repayments are recorded | The repayment is an assumption in the reference's Inputs sheet, not a figure in the statements. |
| FY2014 cash flow | Not calculated | Not available | No balance sheet before FY2014 was supplied. |
| Review limits | The reference's own targets (sheet F09, column F) | `review_below` / `review_above` per ratio | Targets are a policy choice. Each organisation can set its own. |

### Not produced from statements alone

The reference marks these as assumptions on its Inputs sheet (section 3). FinAI does not invent them. The modules listed take them as recorded data.

| Reference sheets | Needs | In FinAI |
|---|---|---|
| F09 market ratios (P/E, EV/EBITDA, market cap), C03 WACC, I04–I08 valuation, DCF, LBO | Share price, beta, risk-free rate, equity risk premium, terminal growth | Corporate Finance and Investment Banking models, from the inputs entered there |
| EPS | Shares outstanding | The share count on the income statement is recognised as a memo line and not posted. EPS needs a share register. |
| F04–F06, F10–F11 budgets, forecasts and scenarios | Forecast drivers | Finance › Budgets, Forecasts, Scenarios |
| C05 debt schedule, F08 treasury | Repayment schedule and rates | Treasury › Facilities, debt records |
| A15–A17 intercompany, revaluation, consolidation | FX rates, group structure | Accounts › Intercompany, Currency revaluation, Consolidated statements |
| A01–A22 accounting registers (AP, AR, inventory, payroll and so on) | Transactions | The Accounts modules. An uploaded statement gives balances, not the transactions behind them. |
| R01–R09 risk sheets | Policies, exposures, audit evidence | Risk & Compliance modules |

## 5. Acceptance tests

`apps/api/test/modules/financial-analysis.test.ts` uploads the reference's two statements, with the wording of the files uploaded for Avantal, to a company whose financial year starts in April.

| Test | Covers |
|---|---|
| FIN-001..003 | Share capital mapped as equity; short-term investments get their own kind; share count on the income statement ignored. |
| FIN-004 | Statements ending in December refused for an April year, with the reason; accepted once the year is changed; V2 and V18 pass; maker submits and checker approves. |
| FIN-005..009, FIN-015 | Every ratio above for both years; formulas and inputs present; averaged turnover; debt service cover not available with its reason; FY2015 cash from operations; growth. |
| FIN-010, FIN-011 | Common-size and year-on-year statements; share capital shown on its own line. |
| FIN-012, FIN-013 | Findings cite figures, periods and formula, and are classed as favourable or not from the table settings. |
| FIN-016 | No cash flow is derived for the first uploaded year, and no finding is raised against it. |

Run it with `npm test` in `apps/api`. For the engine alone, run `pytest` in `services/calc`.
