# Global expansion: Phase 1 audit

Written for whoever plans and approves the global expansion. This is Phase 1 of the "Global Enterprise Financial Intelligence Expansion" brief: what exists today, measured against the brief, with evidence. It replaces the status claims in `GLOBAL_ENTERPRISE_TRACEABILITY_MATRIX.md`, several of which were not supported by the code (see the last section).

**Date:** 4 November 2026. **Database:** live `financeai`, migrations 001–055. **Method:** three read-only audits of schema, code and live row counts. The brief reached the project cut off in section 15 of its second part ("Enterprise operations and business continuity"); anything after that has not been read.

**Statuses:** Working = built and usable; Partial = some of the requirement is built; Missing = nothing built. "Not exercised" means the code exists but the live database holds no rows for it.

## Summary

The ledger core is sound: double entry and immutable posting history are enforced by database triggers, periods lock, reversals are controlled, and consolidation (eliminations, non-controlling interests, translation reserve) is real engine code with tests. Almost everything that makes the platform *global* is missing or a label: there is no maintained country registry, no jurisdiction hierarchy, no typed exchange rates, no dual-framework reporting, no accounting rule engine, no localisation and no tax logic beyond single-rate VAT/GST. No country should be described as production-supported today.

## By area

| Brief section | Status | Evidence | Main gaps |
|---|---|---|---|
| 2.1 Country registry | Partial | `jurisdictions(code, name, is_active)`, 280 rows generated from ICU (`apps/api/src/db/reference.ts:15`) | Includes non-countries (EU, UN, EZ, QO, XA, XB, ZZ…); no alpha-3, numeric, languages, currencies, time zone, formats, frameworks |
| 2.2 Jurisdiction hierarchy | Missing | Flat table, no parent | No state/province, tax jurisdiction or local authority levels |
| 2.3 Legal entity structure | Partial | `legal_entities`: jurisdiction, functional currency, fiscal start month, one standard | No entity type, registration details, reporting currency; one chart of accounts per tenant, not per entity; ownership only inside consolidation groups |
| 3 Accounting frameworks | Partial (label) | `accounting_standards` 9 rows; `legal_entities.standard_code` | No effective dating or versions; one framework per entity; no secondary/statutory/management framework; only behavioural use is the LIFO check (`inventory.ts:146`) |
| 3.3 Dual-framework reporting | Missing | No framework column on journals or adjustments | No adjustment ledger, no reconciliation between frameworks |
| 3.4 Standards rule engine | Missing | No IFRS 15/16, ASC 606/842 or IAS rules anywhere | — |
| 4 Tax engine | Partial | Effective-dated, maker-checker, immutable `tax_rates`; inclusive/exclusive; returns posted and reconciled | No withholding, corporate or deferred tax, reverse charge, place of supply, thresholds, compound taxes, partial exemption; filing calendar ignores fiscal year and holidays; no e-invoicing; 10 seed packs all marked "Unverified starting point", no US pack; `tax_codes`/`tax_rates` 0 rows live |
| 5 Currency and FX | Partial | `currencies` 162 rows from ICU; one untyped rate per pair per day | Wrong minor units (COP, HUF, IDR, IQD, MGA); CLF, UYW missing; no rate types (forward, budget, forecast, manual), no provenance, no approval, no provider feed; 0 rates live |
| 5.3 Realised/unrealised FX, revaluation | Working (not exercised) | `FX_GAIN_LOSS` role; `fx_revaluation_runs`; `fx_monetary_classes` | 0 runs live |
| 6 Consolidation | Partial | Eliminations, NCI, goodwill, translation and CTA in `services/calc/app/plugins/consolidation.py`; consolidated TB, BS, IS, SoCE | Runs not stored or versioned (recomputed from live rates); no unrealised-profit elimination; no consolidated cash flow; no control/associate/JV classification |
| 7 Treasury and banking | Partial | Bank reconciliation with auto-match; debt, covenants, stress tests, FX exposure | No CAMT/MT940/BAI2 parsing, open banking, cash pooling or payment rails |
| 8 Cost accounting and inventory | Partial | FIFO, weighted average, standard costing; LIFO gated to US GAAP | No BOM, routing, activity-based, process or batch costing, landed cost |
| 11 Benchmarking | Missing | — | — |
| 12 Forecasting | Partial | Statistical forecasts, scenarios, three-statement model | No forecast versions with input snapshots or accuracy tracking across all forecasts |
| 13 Imports | Partial | CSV, XLSX, PDF; validation; statement checks V1–V9, V16 | No XLS, XBRL/iXBRL, ISO 20022; no data-quality score |
| 15 Localisation | Partial | `Intl` number/date formatting by user locale; `dir` attribute for RTL languages | No i18n framework; all interface text hard-coded English in 119 files |
| 16 Calendars | Partial | Fiscal start month per entity | No 4-4-5, 4-5-4, 5-4-4, 52/53-week, half-year or custom calendars; no time zone per entity |
| Additional §1 Accounting foundation | Working, with gaps | Triggers enforce balance and immutability; reversals; period locks | No suspense role, accrual/prepayment schedules, year-end closing journal, second approver for reopening |
| Additional §2 Revenue recognition | Partial | Percentage-of-completion on project contracts | No contracts, performance obligations, allocation or schedules elsewhere |
| Additional §3 Fixed assets | Partial | Straight-line, reducing balance, units of production; disposal | No impairment, revaluation, CWIP or components |
| Additional §4 Leases | Missing | — | — |
| Additional §5 Financial instruments | Partial | Simplified ECL provision matrix | No classification, fair value, derivatives or hedging |
| Additional §12 Workflow | Partial | Single-level amount threshold on journals; maker-checker on several records | No multi-level, delegation, escalation, currency thresholds or versions |
| Additional §13 Data quality | Missing | — | — |

## Claims in `GLOBAL_ENTERPRISE_TRACEABILITY_MATRIX.md` that the code does not support

1. "Dual-framework reporting, framework-specific adjustment ledgers, and standard-specific rules (IFRS 15/16) — Verified & Functional": none of these exist.
2. "Multi-GAAP Framework Switching (`apps/api/src/ledger/entities.ts`)": that file only reads the standard's name.
3. "Jurisdiction registry with state/provincial hierarchy, tax authorities, and filing dates": the table has three columns.
4. "IN-GST (CGST/SGST/IGST)", "TDS/TCS, Advance Tax": the pack holds flat rates only.
5. "US … State/Federal Sales & Use Tax, Corporate Income Tax": there is no US pack.
6. "CA … + Provincial (HST/PST)": the pack's own note excludes them.
7. "EU cross-border reverse charge", "Intra-community VAT": not built.
8. "Multi-tier FX revaluation", "Verified & Operational": code exists, never run on live data, single tier.
9. "Production Ready" for IN, US, GB, AE, SA, SG, AU, CA, DE, FR, JP: no country has a tested, approved jurisdiction pack.

## Plan

Built in the brief's order, each phase only when the one before it passes its tests:

| Phase | Scope | Depends on |
|---|---|---|
| 2 | Country registry with ISO 3166-1 alpha-2/alpha-3/numeric from a maintained dataset, non-countries deactivated; ISO 4217 currencies with correct minor units; time zones per country; language registry and an i18n framework (English catalogue first, other languages only when professionally translated); typed, sourced, approvable exchange rates with an opt-in ECB provider | — |
| 3 | Jurisdiction hierarchy (subdivisions, tax jurisdictions); entity types, registrations, reporting currency; per-entity fiscal calendars including 4-4-5 and 52/53-week | 2 |
| 4 | Effective-dated framework registry; secondary framework per entity; framework adjustment layer and reconciliation without duplicating source entries; accounting policy tables | 3 |
| 5 | Tax engine: tax components (e.g. CGST/SGST/IGST), place of supply, reverse charge, withholding, thresholds; filing calendars with business-day rules; each country pack verified against cited sources before activation | 3 |
| 6–7 | Versioned, stored consolidation runs with rate-set snapshots; unrealised-profit elimination; consolidated cash flow | 2, 4 |
| 8+ | Banking formats (CAMT, MT940, BAI2), leases, deferred tax, workflow engine, data-quality scoring, as ordered in the brief | — |

No country is enabled for production use until its pack has cited sources, professional approval and passing tests, as the brief requires.
