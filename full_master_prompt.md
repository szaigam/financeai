<USER_REQUEST>
# MASTER PROMPT: FINAI SUITE – FINANCE OVERVIEW ENTERPRISE REDESIGN

## PROJECT

Upgrade the existing FinAI Suite Finance Overview page:

`/finance/overview`

Transform it into a premium, enterprise-grade Financial Analytics and Intelligence Dashboard.

The goal is to create a highly attractive, information-rich, interactive, fully responsive and completely dynamic financial dashboard.

This dashboard must be suitable for:

- Chief Financial Officers.
- Chartered Accountants.
- Finance Directors.
- Financial Controllers.
- FP&A Managers.
- Financial Analysts.
- Business Owners.
- Corporate Finance Teams.

The final result must combine professional accounting, financial reporting, management reporting, financial analytics and financial intelligence.

IMPORTANT: This is an upgrade of an existing application. Inspect the existing implementation before changing anything. Preserve all working functionality, existing financial calculations, APIs, authentication, permissions and navigation unless a genuine defect requires correction.

---

## PHASE 1: AUDIT THE EXISTING FINANCE OVERVIEW

Inspect:

1. Existing `/finance/overview` page.
2. Current KPI cards.
3. Monthly Trend chart.
4. Key Financial Ratios.
5. Working Capital component.
6. Financial Statement Summary.
7. Cash Flow component.
8. Quick Actions.
9. Existing finance APIs.
10. Financial calculation services.
11. Database models.
12. Company and reporting-period filters.
13. Existing chart libraries.
14. Existing export functionality.

Identify:

- Components that work correctly.
- Components with incorrect calculations.
- Missing visualisations.
- Incorrect historical comparisons.
- Unnecessary blank spaces.
- Hardcoded datasets.
- Incomplete API integrations.
- Incorrect financial formulas.
- Duplicate calculations.
- Non-functional interactions.
- Responsive design issues.

Prepare a defect register before implementation.

Do not recreate functionality that already works correctly.

## PHASE 2: REDESIGN THE ENTIRE USER INTERFACE

Create a modern premium financial dashboard.

### Design requirements

Use:

- Light theme by default.
- White cards.
- Light grey background.
- Navy and blue primary colours.
- Professional financial typography.
- Subtle borders and shadows.
- Consistent iconography.
- Clean data labels.
- Balanced information density.
- Attractive charts.
- Professional spacing.

Design tokens:

Primary navy: #163A5F  
Primary blue: #2563EB  
Background: #F7F9FC  
Card: #FFFFFF  
Text: #172B4D  
Secondary text: #64748B  
Border: #E2E8F0  
Success: #15803D  
Warning: #B45309  
Danger: #B91C1C

Use Inter or the existing application font.

Avoid excessive gradients, unnecessary decorative illustrations, oversized empty cards and too many colours.

### Layout

Create the following page hierarchy:

1. Finance Overview header.
2. Global filter toolbar.
3. Executive financial KPI cards.
4. Financial performance analytics.
5. Revenue and profitability analysis.
6. Expense analytics.
7. Balance sheet analytics.
8. Cash flow analytics.
9. Working capital and liquidity.
10. Financial ratios.
11. Receivables and payables.
12. Budget vs actual and forecast.
13. Financial movement and variance.
14. Financial risks and compliance.
15. AI financial insights.
16. Financial statement summary.
17. Data quality and reconciliation.
18. Quick actions.

Use a responsive grid system with different card sizes based on analytical importance.

Do not force every chart into an equal-sized card.

Use full-width visualisations when they need more space.

## PHASE 3: GLOBAL FINANCIAL FILTER SYSTEM

Implement a consistent filter toolbar.

Filters:

- Company.
- Entity.
- Financial year.
- Financial month.
- Quarter.
- Custom date range.
- Currency.
- Accounting framework.
- Actual.
- Budget.
- Forecast.
- Comparison period.
- Department.
- Cost centre.
- Branch.
- Business unit.

Actions:

- Refresh.
- Export.
- Print.
- Customise.
- Save dashboard layout.

All relevant dashboard components must update when filters change.

The company selector must always enforce the selected company's access permissions.

Preserve original currency values. Never convert currencies automatically.

Currency conversion must happen only after explicit user selection.

## PHASE 4: EXECUTIVE FINANCIAL KPI CARDS

Implement a modern responsive KPI card system.

Primary KPIs:

1. Revenue.
2. Gross Profit.
3. Gross Profit Margin.
4. Operating Expenses.
5. EBITDA.
6. EBITDA Margin.
7. EBIT.
8. Net Income.
9. Net Profit Margin.
10. Total Assets.
11. Total Liabilities.
12. Total Equity.
13. Cash Balance.
14. Operating Cash Flow.
15. Working Capital.
16. Net Debt.

Each card must show:

- Current period value.
- Previous period value.
- Absolute variance.
- Percentage variance.
- Historical trend sparkline.
- Budget comparison, if available.
- Status indicator.
- Calculation tooltip.
- Last updated timestamp.
- Clickable drill-down.

Add a KPI customisation option.

Allow users to choose their preferred primary metrics.

Use conditional performance indicators based on financial meaning.

For example, increasing revenue is normally positive, whereas increasing expenses may be negative.

Do not use a single generic green upward arrow for every increasing metric.

## PHASE 5: ADVANCED REVENUE ANALYTICS

Implement:

1. Revenue monthly trend.
2. Quarterly revenue.
3. Annual revenue.
4. Revenue growth.
5. Revenue vs previous year.
6. Revenue vs budget.
7. Revenue by customer.
8. Revenue by product.
9. Revenue by region.
10. Revenue by business unit.
11. Revenue concentration.
12. Sales returns.
13. Discounts.
14. Revenue contribution.

Recommended charts:

- Multi-series line chart.
- Grouped bar chart.
- Stacked bar chart.
- Donut chart.
- Horizontal ranking chart.
- Pareto chart.
- Geographic visualisation where location data exists.

Provide drill-down into the underlying revenue accounts and transactions.

## PHASE 6: PROFITABILITY ANALYTICS

Implement:

- Gross profit.
- Gross profit margin.
- Contribution margin.
- EBITDA.
- EBITDA margin.
- EBIT.
- EBIT margin.
- Profit before tax.
- Income tax.
- Net income.
- Net profit margin.
- ROA.
- ROE.
- ROIC.

Visualisations:

1. Profitability waterfall.
2. Gross profit trend.
3. EBITDA trend.
4. Net income trend.
5. Margin comparison chart.
6. Profit by department.
7. Profit by product.
8. Profitability heatmap.

Include a financial bridge:

Revenue → Sales returns and discounts → Net Revenue → COGS → Gross Profit → Operating Expenses → EBITDA → Depreciation and Amortisation → EBIT → Finance Costs and Other Items → Profit Before Tax → Tax → Net Income.

Respect the configured accounting policies and statement presentation.

## PHASE 7: EXPENSE ANALYTICS

Implement expense analysis using actual mapped expense accounts.

Categories:

- Cost of goods sold.
- Employee expenses.
- Administrative expenses.
- Rent.
- Marketing.
- Technology.
- Professional fees.
- Finance costs.
- Depreciation.
- Amortisation.
- Tax.
- Other expenses.

Visualisations:

- Expense composition donut.
- Expense trend.
- Expense category stacked bars.
- Department expense comparison.
- Expense treemap.
- Expense waterfall.
- Budget vs actual expenses.
- Expense variance heatmap.
- Top 10 expense accounts.

Show the largest expense categories, fastest-growing expenses and unusual movements.

Do not classify expenses using account-name guesses alone when authoritative account mappings exist.

## PHASE 8: BALANCE SHEET ANALYTICS

Display complete financial position:

Assets:
- Current assets.
- Non-current assets.
- Cash.
- Bank.
- Receivables.
- Inventory.
- Fixed assets.
- Intangible assets.
- Investments.
- Other assets.

Liabilities:
- Current liabilities.
- Non-current liabilities.
- Trade payables.
- Borrowings.
- Tax liabilities.
- Accrued expenses.
- Lease liabilities.

Equity:
- Share capital.
- Reserves.
- Retained earnings.
- Current-year profit.
- Other equity.

Visualisations:

- Assets vs liabilities vs equity.
- Current vs non-current assets.
- Liability composition.
- Asset composition.
- Equity trend.
- Balance sheet movement waterfall.
- Working capital composition.

Validate:

Assets = Liabilities + Equity.

Show any reconciliation difference clearly.

## PHASE 9: CASH FLOW ANALYTICS

Implement operating, investing and financing cash flows.

Visualisations:

1. Cash flow waterfall.
2. Monthly cash flow line chart.
3. Cash inflow vs outflow.
4. Operating vs investing vs financing.
5. Free cash flow trend.
6. Cash balance trend.
7. Cash flow vs net income.
8. Cash flow forecast.

Include:

- Opening cash.
- Closing cash.
- Net cash movement.
- Operating cash flow.
- Investing cash flow.
- Financing cash flow.
- Free cash flow.
- Cash conversion ratio.
- Cash coverage.

Validate cash flow against actual opening and closing cash balances.

## PHASE 10: LIQUIDITY AND WORKING CAPITAL

Implement:

- Working capital.
- Current ratio.
- Quick ratio.
- Cash ratio.
- Net debt.
- DSO.
- DPO.
- DIO.
- Cash conversion cycle.
- Cash runway.
- Average monthly burn rate.

Charts:

- Working capital trend.
- Current assets vs current liabilities.
- Liquidity gauge.
- DSO, DPO and DIO trend.
- Cash conversion cycle.
- Cash runway forecast.

Runway must use a documented burn-rate methodology and sufficient historical data.

## PHASE 11: FINANCIAL RATIOS AND HEALTH

Create a professional ratio analysis section.

Liquidity:
- Current ratio.
- Quick ratio.
- Cash ratio.

Profitability:
- Gross margin.
- EBITDA margin.
- EBIT margin.
- Net margin.
- ROA.
- ROE.
- ROIC.

Solvency:
- Debt-to-equity.
- Debt-to-assets.
- Interest coverage.
- Debt service coverage.

Efficiency:
- Asset turnover.
- Inventory turnover.
- Receivables turnover.
- Payables turnover.
- DSO.
- DPO.
- DIO.

Advanced:
- Altman Z-Score.
- Beneish M-Score.
- Piotroski F-Score.

Visualisations:

- Ratio scorecards.
- Historical ratio trends.
- Radar chart.
- Liquidity gauges.
- Profitability comparison.
- Solvency indicators.

Explain each ratio, formula, source accounts and calculation period.

Do not produce misleading scores when required data is unavailable.

## PHASE 12: RECEIVABLES AND PAYABLES

Create visual aging analysis.

Receivables:
- Current.
- 0–30 days.
- 31–60 days.
- 61–90 days.
- Above 90 days.

Payables:
- Current.
- Upcoming.
- Overdue.
- Aging categories.

Charts:

- Receivables aging stacked bar.
- Payables aging stacked bar.
- Top debtors.
- Top creditors.
- Collection trend.
- Payment schedule.

Provide transaction-level drill-down.

## PHASE 13: BUDGET VS ACTUAL VS FORECAST

Create an FP&A analytics section.

Include:

- Revenue budget variance.
- Expense budget variance.
- Gross profit variance.
- EBITDA variance.
- Net profit variance.
- Department variance.
- Cost-centre variance.
- Monthly forecast.
- Quarterly forecast.
- Annual forecast.

Visualisations:

- Actual vs budget grouped bars.
- Forecast vs actual line chart.
- Variance waterfall.
- Department heatmap.
- Forecast confidence bands, where statistical assumptions are available.

## PHASE 14: FINANCIAL MOVEMENT AND VARIANCE

Implement:

- Month-over-month.
- Quarter-over-quarter.
- Year-over-year.
- Budget variance.
- Forecast variance.
- Account-level movement.
- Materiality-based alerts.

Show:

- Previous value.
- Current value.
- Absolute variance.
- Percentage variance.
- Source accounts.
- Source transactions.
- Explanation.
- Review status.

Allow users to drill down from variance into the General Ledger.

## PHASE 15: FINANCIAL INTELLIGENCE

Connect the existing AI Financial Copilot.

Create an attractive AI Insights panel.

Show evidence-based insights such as:

- Revenue movement.
- Expense increases.
- Profitability changes.
- Liquidity concerns.
- Working capital deterioration.
- Customer concentration.
- Overdue receivables.
- Budget overruns.
- Unusual journal entries.

Each insight must contain:

- Financial metric.
- Actual value.
- Comparison value.
- Financial impact.
- Supporting source.
- Risk classification.
- Recommended management action.

AI must never invent financial results.

All financial numbers must come from the deterministic calculation engine.

## PHASE 16: FINANCIAL DATA QUALITY

Create a dedicated section for:

- Trial balance status.
- Debit-credit balance.
- Bank reconciliation.
- Journal entry validation.
- Balance sheet reconciliation.
- Cash flow reconciliation.
- Missing account mappings.
- Unmapped transactions.
- Duplicate records.
- Missing opening balances.
- Statement completeness.
- Dataset version.
- Last import date.

Allow users to navigate directly to the related correction page.

## PHASE 17: MODERN CHART LIBRARY AND INTERACTIONS

Use the chart library already present in the repository where practical.

Support:

- Line charts.
- Area charts.
- Stacked area charts.
- Grouped bars.
- Stacked bars.
- Horizontal bars.
- Donut charts.
- Pie charts.
- Waterfall charts.
- Treemaps.
- Heatmaps.
- Gauges.
- Radar charts.
- Scatter plots.
- Bubble charts.
- Pareto charts.
- Sankey diagrams.

Every chart must support relevant features:

- Responsive sizing.
- Dynamic tooltips.
- Legends.
- Data labels.
- Date selection.
- Series visibility toggles.
- Period comparison.
- Chart-specific filters.
- Drill-down.
- Export.
- Loading states.
- Empty states.

Avoid decorative chart types that do not communicate meaningful financial information.

### CRITICAL: PREVENT EMPTY CHARTS

Do not leave large blank chart areas.

If historical data is available, display it.

If only one financial period exists, show a meaningful period snapshot or category breakdown rather than a misleading trend.

If no historical data exists, show a professional empty-state explanation with the missing data requirements.

Never fabricate historical months, interpolate actual figures or substitute zero values for missing financial records.

Automatically adjust chart types to the available data.

## PHASE 18: RESPONSIVE DESIGN

The dashboard must be fully responsive.

Desktop 1440px+:
- Full analytical grid.
- Multiple columns.
- Expanded charts.

Laptop 1024–1439px:
- Adaptive 2–3-column grid.

Tablet 768–1023px:
- Two-column layout.
- Compact navigation.

Mobile 480–767px:
- Single-column dashboard.
- Collapsible sections.
- Responsive KPI cards.

Small mobile below 480px:
- Compact KPI cards.
- Horizontal KPI carousel.
- Mobile filter drawer.
- Simplified charts.
- Touch-friendly actions.

Ensure:
- No horizontal overflow.
- No clipped text.
- No overlapping elements.
- No unreadable chart legends.
- No broken tables.
- No fixed desktop-width containers.
- Proper portrait and landscape support.

## PHASE 19: FUNCTIONALITY AND EXPORT

All controls must work.

Implement:

- Company switching.
- Period switching.
- Comparison switching.
- Currency selection.
- Actual/budget/forecast switching.
- Chart filtering.
- KPI customisation.
- Dashboard layout persistence.
- Drill-down.
- Refresh.
- Export to PDF.
- Export to Excel.
- Print.

All exports must contain actual backend financial data, not screenshot-only or static chart information.

## PHASE 20: FINANCIAL CALCULATION INTEGRITY

This is mandatory.

Use the existing central financial calculation engine.

Do not build a separate calculation engine for the Finance Overview.

All financial values must be calculated from validated, authorised financial records.

Maintain:

- Calculation version.
- Source account mapping.
- Source transaction references.
- Reporting period.
- Accounting framework.
- Currency.
- Consolidation rules.
- Calculation timestamp.
- Audit trail.

Correct any formula defects discovered during implementation.

Missing inputs must remain explicitly unavailable, not silently converted to zero.

All financial comparisons must use compatible periods and accounting scopes.

## PHASE 21: TESTING AND FINAL VERIFICATION

Test the complete dashboard.

Financial tests:
- Revenue calculation.
- Gross profit.
- EBITDA.
- EBIT.
- Net income.
- Balance sheet.
- Cash flow.
- Working capital.
- Ratios.
- Currency conversion.
- Consolidation.

Functional tests:
- Company switching.
- Period switching.
- Chart updates.
- KPI drill-down.
- Export.
- Dashboard customisation.

Responsive tests:
- Desktop.
- Laptop.
- Tablet.
- Mobile.
- Small mobile.

Security tests:
- Tenant isolation.
- Company-level permissions.
- Role-based access.

## FINAL ACCEPTANCE CRITERIA

The Finance Overview is complete only when:

1. All KPI cards show validated dynamic values.
2. All charts use actual financial data.
3. No unnecessary blank chart spaces remain.
4. Revenue and profitability calculations reconcile.
5. Financial ratios use valid inputs.
6. Balance sheet and cash flow reconcile.
7. Previous-period comparisons are mathematically correct.
8. Missing historical data is explained.
9. Drill-down works.
10. Company and period filters update all relevant components.
11. All interactive controls work.
12. AI insights are evidence-based.
13. PDF and Excel exports contain actual data.
14. All responsive breakpoints are verified.
15. Existing functionality remains intact.
16. All automated tests pass.

### FINAL DELIVERY EXPECTATION

Do not deliver only a UI redesign.

Deliver a complete, production-ready Finance Overview with modern visualisation, deterministic financial calculations, dynamic backend integration, responsive design, proper data validation and working interactions.

The final dashboard should feel like an enterprise CFO command centre combining advanced financial analytics, accounting intelligence and FP&A capabilities.

Work in phases, verify each phase and provide a completion report with modified files, implemented functionality, test results and outstanding defects.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-11-06T14:36:44+05:30.
</ADDITIONAL_METADATA>