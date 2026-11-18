# FinAI Suite: frontend redesign report

Date: 2026-11-18. What changed in the web app in the transformation pass, why, and how it was checked. The design system is in
FINAI_UI_UX_DESIGN_SYSTEM.md and the menu in FINAI_SIDEBAR_NAVIGATION_ARCHITECTURE.md.

## 1. Principles applied to every change

1. **The engine is the only source of figures.** The browser formats and arranges; it does not add, divide, score or judge.
2. **Missing is missing.** A figure the engine could not produce is shown as not available with its reason, never as zero.
3. **One page per purpose, one menu.** No page is duplicated under another name; no page carries its own copy of the menu.
4. **Every entry is a real view.** A new menu entry points at a view the page already implements, selected by the address.

## 2. Navigation and shell

| Change | Detail |
|---|---|
| 13 domains in workflow order | Executive Dashboard → Accounting & General Ledger → Financial Statements → Financial Analysis & Performance → FP&A → Treasury → Corporate Finance → Investment Banking & Valuation → Risk & Compliance → Data & Integrations → Reports & Analytics → AI Financial Intelligence → Administration & Settings |
| Section headings | 88 of 130 entries sit under a heading inside their group (`modules.nav_section`) |
| 30 new entries | Views of existing pages: five dashboard focuses, four statement tabs, three analysis modes, four ratio categories, FP&A overview, rolling forecast, budget vs actual, five treasury views, trial balance and general ledger imports, management and scheduled reports, financial health |
| Removed | 12 AI persona entries (one AI Finance Assistant with a persona choice), the Automation group (its pages under Administration) |
| Sidebar | Navy surface on tokens, section headings, remembered open groups, collapsed rail with tooltips, page search, favourites and recent pages, mobile drawer, locked entries lead to billing |
| Top bar | Organisation, company, **financial year** (new), period, currency labelled as functional and never converted silently, **data status** (new: posted data or none, linking to Data Validation), search, plan, notifications, settings, help, profile |
| Breadcrumbs and titles | Read from the menu tree; focused views carry their own title and description |

## 3. Pages and components rebuilt or removed

| Area | Before | After |
|---|---|---|
| Executive Overview | 24 KPI cards computed by the overview endpoint and a module tab strip repeating the menu | 15 engine KPI cards with status, comparison, trend and formula drawer; five focused dashboards share the same sections |
| Working capital and ratios section | Hand-written ratio register with its own formulas and "benchmarks"; 13 statuses judged against fixed numbers; radar with arbitrary axis maximums; ageing defaulted to `'0'` | Engine ratio report (formulas, values, review flags, reasons); engine ageing; engine scores with their zones |
| Balance sheet and cash section | Treemap labelled with 0 when a total was missing; invented chart date; runway "simulation" divided in the browser | Null-aware treemap that lists what it cannot draw; engine runway only |
| Performance section | Heatmap cells of 0 for missing months; expense shares and operating leverage worked out in the browser | Missing months have no cell; shares from the engine; operating leverage removed |
| "AI Financial Copilot" panel | Commentary written from templates and thresholds; balance check reported as passed when it had not run | Business Insights: observation-rule findings with figures, counted actions, questions for the AI Finance Assistant |
| Ratios dashboard | Risk scores and thresholds invented in the browser; radar with arbitrary maximums | Ratios outside their review limits, with the engine's limits; category from the address |
| Financial statements | P&L waterfall and balance-sheet composition built by matching row labels to words | Removed; the cash-flow bridge stays, drawn from the engine's section totals only when all exist; tab from the address |
| Finance Overview | 1,016-line copy of the executive dashboard's panels and grid | Analysis landing: performance, statement summary with movements, KPI targets (337 lines) |
| Statement analysis | One table with every column; page tab bar repeating the menu | Horizontal, vertical and common-size, movement (ranked by the engine's change, compared as decimal text), and the full table |
| Model results | No status | FORECAST, ESTIMATED or CALCULATED badge with the reason |
| Reports | Excel and CSV | Excel, CSV, PDF and PowerPoint, each with "About this report" |
| Imports | One upload page | Data Import Centre and Trial Balance Import (preselected type); General Ledger Import shows the journals dataset |
| Removed files | — | 16 wrapper pages under `/accounts/*`, the hard-coded tab menu component, 7 unused `financial-ui` components, 3 unused chart components, the risk heatmap that needed invented scores |

## 4. Scanner results

| Defect class | Before (237 files) | After (209 files) |
|---|---|---|
| A figure judged against a fixed number | ~40 real cases among 148 candidates | 0 financial (the remaining 22 candidates are layout logic, plus deal win-probability colours) |
| A missing value turned into zero | 68 | 9, all counts or chart scaling |
| Raw colours outside the tokens | 2,458 | 2,268 (follow-up) |
| `toFixed` outside the locale formatter | 129 | 101 (follow-up) |

## 5. Browser verification

@@SWEEP@@

Responsive: phone (390px) and tablet (820px) on the Executive Overview, Balance Sheet and Liquidity Analysis show no
horizontal overflow; on a phone the top-bar controls wrap onto three rows (a compact top bar is a follow-up).

## 6. Charts in use

Bar, line, area, pie and donut, waterfall (6 places), treemap (2), heatmap, Sankey, sunburst, gauge, tornado, and the
AG Grid financial table. Scatter and bubble, and the fan chart, exist as components and are not yet wired to data: the peer
multiples (scatter) and the forecast intervals (fan chart, which needs an endpoint returning the engine's intervals) are the
follow-ups. Charts draw only figures the engine returned; none is fed placeholder data.

## 7. Follow-ups

Raw colours to tokens; number formatting through the locale formatter; compact top bar on phones; scatter and fan charts on
real data; the `lightweight-charts` dependency is no longer used and can be removed from `apps/web/package.json`.
