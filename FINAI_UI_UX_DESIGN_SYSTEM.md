# FinAI Suite: UI/UX design system

## 1. Tokens

One token set, defined once in `apps/web/src/app/globals.css` (`@theme`) and used as Tailwind classes (`bg-canvas`,
`text-ink-2`, `border-line`). No page uses a raw hex class: the last 344 were replaced with tokens. Charts cannot use
classes, so `lib/chart-theme.ts` mirrors the same values for ECharts; change a colour in both.

| Token | Value | Use |
|---|---|---|
| `navy` / `navy-dark` | #163A5F / #0F2744 | Sidebar, primary chrome |
| `accent` / `accent-hover` / `accent-soft` | #2563EB / #1D4ED8 / #EFF6FF | Primary actions, links, selection |
| `canvas` | #F7F9FC | Page background |
| `surface` | #FFFFFF | Cards |
| `subtle` | #EDF2F7 | Quiet fills, disabled |
| `ink` / `ink-2` / `ink-3` | #172B4D / #64748B / #94A3B8 | Text: primary, secondary, faint |
| `line` | #E2E8F0 | Borders |
| `positive`, `warning`, `negative` (+ `-soft`) | #15803D, #B45309, #B91C1C | Status. The brief suggests #16A34A, #D97706 and #DC2626; the darker shades of the same hues are kept because they meet WCAG AA contrast (4.5:1) as text on white, where the brief's do not |
| `info`, `violet` (+ `-soft`) | #0284C7, #6D28D9 | Forecast and estimate tags |
| `radius-card` / `radius-control` | 16px / 10px | Cards / inputs and buttons |

Light mode is the default and only mode; there was no dark mode to preserve.

## 2. Type and numbers

Inter (variable) at 14px base, 1.45 line height; tabular figures for every amount (`.tabular`, `.fin-table .num`).
Page titles 24px bold, card titles 15px semibold, labels 11–12px uppercase where they head a group.

Amounts are formatted by the person's locale and the company's minor units and reporting scale
(`lib/financial-format.ts`); currency symbols come from the browser's own currency data, never a lookup table; a missing
figure shows as "Not available" or "—", never 0.00; negatives in brackets on statements.

## 3. Charts

`lib/chart-theme.ts`: `CHART_TOKENS` (ink, grid, axis, surface, status colours), `SERIES_PALETTE` (eight categorical
colours; the first five checked against the chart surface for distinguishability), `SEQUENTIAL_BLUE` (one hue, light to
dark, for heatmaps and steps of one measure). Both chart wrappers (`components/chart.tsx`, `components/charts/echart-base.tsx`)
read it, so a series keeps its colour on every page. Actuals, budgets, forecasts and scenarios keep their own colours
across FP&A pages.

## 4. Page anatomy

Every menu page has, in order, from shared components:

1. Breadcrumb (the shell, from the menu tree).
2. Title, description and icon (`PageHeader`, from the menu entry in the `modules` table, so they match the sidebar).
3. Primary actions on the right of the header; pickers in one style (`ToolbarSelect`).
4. KPI cards under the header where the page has metrics configured (`module_metrics`): value, unit, status, formula,
   previous period, change from the engine, trend; a card opens the formula detail.
5. Context line (`FinancialContext`): company, period, currency, standard, and a prompt to move to the latest period
   with figures when the chosen one has none.
6. Charts and tables of the page.
7. Empty states that say what is missing and how to provide it; skeleton loaders while loading; error states with retry.

## 5. Status language

One vocabulary for figures (`CALCULATION_STATUS` in `components/metrics/metric-cards.tsx`): Actual, Calculated,
Estimated, Forecast, Scenario, Partial, Missing input, Unmapped, Unverified, Not applicable, Blocked, Not calculated.
One for checks (`components/data-quality-results.tsx`): Fails, Review, Not set up, No data, Passes.

## 6. Accessibility

Focus rings on every control (`:focus-visible`), labelled pickers and inputs, `aria-current` on the active menu item,
`role="status"` on messages that appear after an action, reduced motion respected for loaders, tables with headers and
captions where they summarise.

## Navigation tokens (2026-11-18)

| Token | Value | Use |
|---|---|---|
| `--color-nav` | #0f2744 | Sidebar surface |
| `--color-nav-raised` | #163a5f | Search field, assistant card |
| `--color-nav-ink` | #f1f5f9 | Group labels (contrast above 12:1 on the surface) |
| `--color-nav-muted` | #9fb3c8 | Page labels, icons (above 4.5:1) |
| `--color-nav-section` | #7d93ab | Section headings, uppercase 10.5px |
| `--color-nav-line` | white at 8% | Rails and borders |
| `--color-nav-hover` | white at 7% | Hover |

The active page uses `--color-accent` with white text. Collapsed rail icons show a tooltip with the group name.
The sidebar is 17rem wide, 4rem collapsed, and a drawer below the `lg` breakpoint. See FINAI_SIDEBAR_NAVIGATION_ARCHITECTURE.md.

Page anatomy now in force on every menu page: breadcrumb (from the menu tree) → title and description (the menu entry's, or
the view's) → primary actions → engine KPI cards for that entry (`module_metrics`) with status, comparison, trend and formula
drawer → filters → charts and tables → export.
