# FinAI Suite: frontend component library

One implementation per job. The brief's component names, and the component that is that job in
`apps/web/src/components`. Where a name had two implementations, one was removed (noted).

| Brief name | Component | Notes |
|---|---|---|
| FinancialKPICard | `financial-ui/financial-kpi-card.tsx` (`FinancialKpiCard`), fed by `metrics/metric-cards.tsx` (`MetricCards`) | Value, unit, status, formula, previous period, change and trend. The change comes from the engine (`/v1/analysis/compare`: no percentage from a zero base or across a change of sign); the card no longer subtracts. The trend draws only periods that have a value, under their own labels. The two KPI grids that worked out changes in the browser (`ratio-kpi-grid`, `working-capital-kpi-grid`) were removed |
| (KPI cards per page) | `MetricCards` with `module` | Each menu page's cards come from `module_metrics`, rendered under the page header by the shell; a page needs no code to gain or change cards |
| CalculationStatus | `metrics/metric-cards.tsx` (`CalculationStatus`, `CALCULATION_STATUS`) | The calculation status standard in words and tones |
| FormulaDetailDrawer | `metrics/metric-cards.tsx` (`FormulaDetailDrawer`) | Formula, version, status, inputs, source accounts (each linking to its ledger), run, period, history |
| SourceTraceabilityDrawer | `FormulaDetailDrawer` (source accounts), `financial-ui/financial-source-lineage.tsx`, `financial-ui/financial-drilldown-panel.tsx` | |
| EmptyState and missing-data guidance | `ui.tsx` (`EmptyState`), `metrics/metric-cards.tsx` (`MissingGuide`) | `MissingGuide` names the missing inputs, where they come from, what they hold up, and links to upload, connect, account mapping or company settings |
| FinancialTrendChart | `financial-ui/financial-trend-chart.tsx` | |
| FinancialBarChart, line, area, stacked | `chart.tsx` (`Chart`) | ECharts; series colours from `lib/chart-theme.ts` |
| FinancialWaterfallChart | `charts/waterfall-chart.tsx`, `financial-ui/profit-loss-waterfall.tsx`, `financial-ui/cash-flow-waterfall.tsx` | |
| FinancialDonutChart | `donut.tsx` (`Donut`) | |
| FinancialHeatmap | `charts/heatmap-chart.tsx`, `financial-ui/financial-risk-heatmap.tsx` | |
| Treemap, sunburst, gauge, radar, scatter and bubble, tornado (sensitivity), fan chart, sankey, histogram | `charts/*.tsx` | |
| FinancialRatioCard | `financial-ui/financial-ratio-card.tsx` | |
| FinancialStatementTable | `financial-ui/financial-statement-grid.tsx` | |
| FinancialDataTable | `charts/ag-grid-financial.tsx`; `.fin-table` styles (sticky header, sticky first column, numeric alignment, subtotal and grand total rows) | |
| FinancialVarianceTable | `financial-ui/budget-variance-chart.tsx` with the planning variance tables | |
| FinancialFilterBar | `dashboard-filters.tsx` (`DashboardFilters`), `ui.tsx` (`ToolbarSelect`) | |
| CompanySelector, ReportingPeriodSelector, CurrencySelector | The shell's top bar | Company, period (with posted state) and presentation currency, held in the workspace context so every page follows them |
| DataSourceStatus | Import History, Connections & Sync, `source-conflicts.tsx` (`SourceConflicts`) | |
| ReconciliationPanel | `data-quality-results.tsx` (`QualityResults`), `financial-ui/reconciliation-dashboard.tsx` | |
| ValidationErrorPanel | `data-quality-results.tsx` (`QualityResults`) | Expected, actual, difference, status, source, explanation, action |
| ImportPreviewTable, AccountMappingTable | The upload page's mapping table; `app/(app)/accounts/account-mapping/page.tsx` | |
| ExportMenu | CSV export on tables (`lib/csv.ts`), the overview export modal | |
| Page header | `ui.tsx` (`PageHeader`) | Title, description and icon from the menu; renders the page's KPI cards |
