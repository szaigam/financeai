# FinAI Suite — Remaining Dependencies

Date: 2026-12-01. Each item names exactly what is missing and who can supply it. None of these is solved by more code.

## Owner decisions and inputs

| # | Dependency | Unblocks | How |
|---|---|---|---|
| 1 | Finance roles on the owner's account | Creating journals, budgets, forecasts, scenarios, risks, financial models; "Build from actuals" | Administration → User Management → Edit `syed@gmail.com` → add Financial Controller and/or CFO. Not done automatically: granting elevated permissions is the owner's call |
| 2 | Market inputs: share price, shares outstanding, diluted shares | 11 valuation formulas (market cap, EV, EV/EBITDA, P/E, P/B, EPS, MVA, Altman Z, …) | Entity Management → Assumptions. Must come from a real market price or share register; never estimated |
| 3 | Cost of capital: risk-free rate, beta, equity risk premium | WACC, capital structure, EVA | Same screen; from a licensed source or the company's own policy |
| 4 | Policies: audit materiality %, minimum operating cash days, short-term investment yield | Materiality, movement flags, minimum cash, surplus liquidity, surplus-debt analysis | Same screen |
| 5 | Planning assumptions: growth, fade, capex %, payout, terminal growth, depreciation rate, repayment | AFN, SGR, IGR, EBITDA bridge, five-year forecast, debt service cover | Same screen; "Fill these fields" suggests the ledger-derived ones for review |
| 6 | Transactions (invoices, bills, bank accounts and statements, fixed asset register, stock) | Customer/supplier ageing, collections, bank reconciliation, asset depreciation runs, item-level forecasting | Enter or import them. The company's books today come from uploaded statements only, and no sub-ledger record is manufactured from them |

## Third-party credentials and contracts

| # | Dependency | Unblocks | How |
|---|---|---|---|
| 7 | AI provider key (`ANTHROPIC_API_KEY`) | The AI assistant | Add to `.env`, or store in Super Admin → AI → Providers; then "Test" |
| 8 | Email provider (SendGrid or Resend API key) | Scheduled reports, invitations, notifications | Super Admin → Email |
| 9 | Zoho Books: `ZOHO_CLIENT_ID` / `ZOHO_CLIENT_SECRET` | Zoho sync | Zoho API console app |
| 10 | QuickBooks, Xero developer apps | Their sync | Developer accounts; client id/secret entered on the connection |
| 11 | Google OAuth client: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Sheets | Google Cloud console |
| 12 | SAP OData service and technical user; Tally XML server reachable | SAP, Tally | The customer's IT |
| 13 | Licensed market-data provider and key | FX, rates, equity prices | Commercial licence |
| 14 | Bank / Account Aggregator provider | Bank feeds | Choose a licensed provider; adapter not built until chosen |
| 15 | GST Suvidha Provider contract | GST filing | Choose a GSP; adapter not built until chosen |
| 16 | Identity provider registration | SSO | Organisation settings → SSO |

## Engineering work not done (updated 2026-12-02)

| # | Item | Notes |
|---|---|---|
| 17 | Parallel approval steps, approval expiry, department policies; routing bills, payments, credit notes, expenses and risks through the workflow engine | Role steps by amount, delegation, escalation, withdrawal and maker-checker exist for journals (and forecasts) |
| 18 | Browser click-through workflow tests | API suite and page checks only |
| 19 | Pre-aggregated period balances | Reports take 27–70 s at 1,000,000 lines (FINAI_PERFORMANCE_REPORT.md) |
| 20 | Statistical confidence bands on the 13-week cash forecast | Versions, approval, accuracy and evidence mix exist |
| 21 | Staging and production hosts; first CI run (no git remote); error tracker; uptime monitor; scheduled off-host backups | Runbook and backup/verify tool exist (FINAI_OPERATIONS_RUNBOOK.md) |
| 22 | Multi-instance scheduler lock | The scheduler is safe on one API instance |

Closed in this phase: delegation, escalation and withdrawal of approvals; report builder sources, calculated fields,
grouping, filters, comparatives, combined companies and drill-down; forecast monthly view, saved versions, approval,
actual against forecast and accuracy; linting and secret scanning in CI; DSCR on actual debt reduction and lender
schedules.
