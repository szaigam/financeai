# FinAI Suite — Performance Report

Date: 2026-12-01. Machine: the development PC (Windows, XAMPP MariaDB 10.4, single API instance). Timings are the
median of three requests through the real API, signed in, on a disposable company.

## Method

`apps/api/test/perf/ledger-scale.ts` (`npm run perf:ledger -w apps/api -- 10000 100000`) creates a company in its own
throwaway database with the test harness, loads balanced two-line journals (credit sales, collections, purchases,
supplier payments, cash expenses) across the twelve months of 2026, and posts them through the database's own rules
(maker-checker constraint, balanced-journal and open-period triggers). It then times the reports a finance user opens.

## Original condition (measured)

| Report | 10,000 lines | 100,000 lines |
|---|---|---|
| Trial balance | 277 ms | 3,405 ms |
| General ledger, first page | 85 ms | 576 ms |
| Income statement (YTD) | 297 ms | 2,364 ms |
| Balance sheet | 386 ms | 2,419 ms |
| Cash flow (YTD) | 449 ms | 2,794 ms |
| Ratios (YTD) | 515 ms | 3,175 ms |
| Overview (YTD) | 1,654 ms | 12,586 ms |
| Formula run, 98 formulas | 1,126 ms | 6,274 ms |

Every report grew in step with the ledger: each sums journal lines by account for its range.

## Findings

1. **Lines read row by row.** The balance query reaches lines through `uq_line (journal_id, line_no)` and then reads
   each line for its account and amounts.
2. **The overview summed the whole ledger once per month.** Its monthly trend asked, for each of up to 36 months, for the
   balance "to the end of the month" — a full-history scan each time.

## Work performed

1. Migration `120_journal_line_covering_index.sql`: index `journal_lines (journal_id, account_id, base_debit,
   base_credit)`, holding everything the balance query reads from a line.
2. Overview (`reports/reports.ts`): each month's closing balances are the previous month's plus that month's movements
   (`addLedgerRows` in `ledger/balances.ts`, exact decimal arithmetic), so the full history is summed once. Months that
   do not follow on from each other are still read in full.

**Correctness check:** the overview's monthly trend for the company "syed" was compared before and after: 420 fields,
0 differences. `npm run verify:finance` (2,100 checks) and the overview, financial-analysis, workbook-parity,
finance-pages and end-to-end API suites (127 tests) pass after the change.

## Result

| Report | 100,000 lines before | after | Change |
|---|---|---|---|
| Trial balance | 3,405 ms | 1,814 ms | −47% |
| General ledger, first page | 576 ms | 504 ms | −13% |
| Income statement (YTD) | 2,364 ms | 1,867 ms | −21% |
| Balance sheet | 2,419 ms | 1,935 ms | −20% |
| Cash flow (YTD) | 2,794 ms | 2,036 ms | −27% |
| Ratios (YTD) | 3,175 ms | 2,592 ms | −18% |
| Overview (YTD) | 12,586 ms | 5,432 ms | −57% |
| Formula run, 98 formulas | 6,274 ms | 4,458 ms | −29% |

At 10,000 lines every report is under 0.75 s.

## Not done

- **1,000,000 lines was not run.** Loading and posting 100,000 lines took 67–86 s through the database's posting
  rules; a million would take hours on this machine and was not attempted in this phase.
- Multi-company load, concurrent users, imports and consolidation were not benchmarked.
- Reports still scale with ledger size. The next step is period-end balance snapshots (a closing balance per account
  per closed period, invalidated when a period reopens), so a report sums only the open periods. Not built: it needs
  careful invalidation to stay correct.
- No caching was added; every report reads posted journals directly, which keeps figures current.
