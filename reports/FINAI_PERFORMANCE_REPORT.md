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

- Multi-company load, concurrent users, imports and consolidation were not benchmarked.
- Reports still scale with ledger size. The next step is period-end balance snapshots (a closing balance per account
  per closed period, invalidated when a period reopens), so a report sums only the open periods. Not built: it needs
  careful invalidation to stay correct.
- No caching was added; every report reads posted journals directly, which keeps figures current.

## One million lines (2026-12-02)

**Load.** `ledger-scale.ts 10000 100000 1000000` loaded and posted 1,000,000 lines (500,000 journals) through the
database's posting rules in 5,850 s (97.5 min, 154 lines/s). The database (`financeai_v2_t_perf`, 1.7 GB) was kept so
reports can be re-timed without reloading: `node dist-test/test/perf/ledger-probe.js perf` (one request per report,
`node:http` with no client timeout; machine otherwise idle unless noted).

**Defect found.** The first report at 1M lines never returned. The balance query joined every line to a derived table
of "non-cash journals"; MariaDB scanned that table once per line. The trial balance was still running after
**16 h 17 min** (58,614 s) when it was stopped; Node's `fetch` had already given up after 300 s, which is the
`fetch failed` the first run reported. Fixed in `ledger/balances.ts`: two passes (totals by account; the non-cash
part reached from the non-cash journals through the `journal_id` index), merged exactly. Results are unchanged: the
2,100 finance checks and the full API suite pass after the change.

**Second defect.** The general-ledger page ran four separate scans of the account's lines (opening balance, lines
before the page, count, the page). Now one pass gives the opening balance and count, the lines before the page are
summed only after page one, and the passes run together: **106 s → 8.0 s** for the first page at 1M lines.

| Report, 1,000,000 posted lines | ms | API DB queries |
|---|---|---|
| Trial balance | 34,836 | 23 |
| Custom report (report builder, trial balance) | 30,579 | 37 |
| 13-week cash forecast | 70,465 | 42 |
| General ledger, receivables, year, first page | 8,012 (106,520 before the fix) | 13 |
| Income statement (YTD) | 45,222 | 21 |
| Balance sheet | 26,765 | 20 |
| Cash flow (YTD) | 31,113 | 20 |
| Ratios (YTD) | 41,294 | 50 |
| Overview (YTD) | 37,348 | 79 |
| Formula run, 98 formulas | 62,557 | 37 |
| 10 trial balances at once | 140.5 s in all, 0.07/s, all 200 | — |

API heap stayed at 50–65 MB and API CPU under 1 s per report: the time is spent in the database.

**Verdict.** Every report now completes at 1M lines, but none meets an interactive target (under 3 s). The plan for
the trial balance is already index-only (range on `idx_journal_lookup`, covering `idx_line_journal_cover`); the cost
is about a million random index lookups on UUID keys per report. Reaching interactive times at this size needs
**pre-aggregated period balances per account** (written when a journal posts or reverses, rebuilt for a period that
reopens), so a report reads at most one row per account per period. That is a design change to the posting path and
was not made in this phase.

**Targets** (proposed for sign-off): ledger reports under 2 s at 100,000 lines and under 3 s at 1,000,000; general
ledger page under 1 s; formula run under 10 s. Today: met at 10,000 lines; close at 100,000 (about 2 s); not met at
1,000,000.
