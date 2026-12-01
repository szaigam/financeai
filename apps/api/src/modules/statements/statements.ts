import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Optional, Param, Patch, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import { fiscalYearStartFor, generatePeriods, createEntity } from '../../admin/provision.js';
import { type Actor, CurrentActor, holdsIn, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity } from '../../ledger/entities.js';
import { isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';
import { CalculationOrchestratorService } from '../formulas/formulas.service.js';
import { assertWithinLimit } from '../platform/billing-rules.js';
import { recordUsage } from '../platform/metering.js';
import { createHash } from 'node:crypto';
import { type AutoMapResult, autoMap, splitCode } from './automap.js';
import { accountClassifier } from './classify.js';
import { clearMapping, confirmMappings, methodsNeedingReview, saveMapping } from './mapping-store.js';
import { meaningReader } from './meanings.js';
import { lineKey, readAmount, readPeriodEnd, readSheets } from './spreadsheet.js';
import { syncWorkbookSubledgers } from './subledger-sync.js';
import { type CrossCheck, columnAliases, crossCheck, readTrialBalanceSheet, type TbTable } from './trial-balance.js';

const TRIAL_BALANCE = 'TRIAL_BALANCE';
/** The statement type when the person leaves it to the file. */
const AUTO = 'AUTO';

const SOURCE = 'STATEMENT_IMPORT';
const MAX_FILE_CHARS = 8_000_000;
const MAX_LINES = 400;
const MAX_COLUMNS = 24;
/** A trial balance may carry many periods: five years of months is sixty. */
const MAX_TB_COLUMNS = 120;
/** Sheet names that say a sheet is a guide or reference page, or a supporting schedule rather than a statement. */
const REFERENCE_NAME = /^(start here|instructions?|readme|guide|cover|company profile|data dictionary|about)\b/i;
const SCHEDULE_NAME = /^(ap\s*invoices?|ar\s*invoices?|purchase\s*orders?|sales\s*register|fixed\s*assets?|inventory|expenses?|tax\s*register|payroll|debt\s*schedule|budget|forecast\s*assumptions?|capex\s*projects?|project\s*accounting|fx\s*rates?|intercompany|shareholding|market\s*data|comparable\s*companies|precedent\s*transactions?|deal\s*data|merger\s*assumptions?|credit\s*risk|operational\s*risk|audit\s*evidence|fx\s*exposure|close\s*checklist|recurring\s*journals?|coa|chart\s*of\s*accounts?|general\s*ledger|journal\s*entries|payments?|bank\s*transactions?|source\s*registry|reconciliation\s*checks)/i;

const CreateBody = z.object({
  entityId: z.string().min(1), title: z.string().trim().min(1).max(160), frequencyCode: z.string().min(1).max(16).default('ANNUAL'), expensesNegative: z.boolean().default(false),
});
const CsvFormatBody = z.object({
  delimiter: z.enum([',', ';', '\t', '|']).default(','),
  decimal: z.enum(['.', ',']).default('.'),
  thousands: z.enum(['', ',', '.', ' ', "'"]).default(','),
}).refine((f) => f.decimal !== f.thousands, 'The decimal and thousands separators must differ.')
  .refine((f) => f.delimiter !== f.decimal, 'A comma cannot be both the delimiter and the decimal separator.');
const FileBody = z.object({
  kindCode: z.string().min(1).max(16), fileName: z.string().trim().min(1).max(190), content: z.string().min(1).max(MAX_FILE_CHARS),
  encoding: z.enum(['text', 'base64']).default('text'),
  /** How a CSV writes its table (delimiter, decimal and thousands separators); ignored for workbooks. */
  csv: CsvFormatBody.optional(),
  /** Only these worksheets of a workbook are read; all of them when left out. */
  sheets: z.array(z.string().max(190)).max(200).optional(),
});
const UpdateBody = z.object({
  title: z.string().trim().min(1).max(160).optional(), frequencyCode: z.string().min(1).max(16).optional(), expensesNegative: z.boolean().optional(),
  retainedAccountId: z.string().min(1).optional(),
  columns: z.array(z.object({ kindCode: z.string().max(16), columnNo: z.number().int().min(0), periodEnd: isoDate.nullable() })).max(200).default([]),
  lines: z.array(z.object({
    kindCode: z.string().max(16), lineKey: z.string().max(160), treatment: z.enum(['ACCOUNT', 'IGNORE', 'NET_CASH_CHANGE']).nullable(), accountId: z.string().optional().nullable(),
  })).max(2000).default([]),
});

export const OnboardBody = z.object({
  fileName: z.string().trim().min(1).max(190),
  content: z.string().min(1).max(MAX_FILE_CHARS),
  encoding: z.enum(['text', 'base64']).default('text'),
  entityName: z.string().optional(),
  jurisdictionCode: z.string().optional(),
  standardCode: z.string().optional(),
  functionalCurrency: z.string().optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
});

const toIso = (date: any): string => {
  if (!date) return '';
  if (date instanceof Date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(date).trim();
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  return s.slice(0, 10);
};
const addMonths = (date: any, months: number) => {
  const [y, m] = toIso(date).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months + 1, 0)).toISOString().slice(0, 10);
};
const nextDay = (date: any) => new Date(Date.parse(`${toIso(date)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * The period end one period before each end, by the upload's frequency. A 52/53-week year ends on a weekday, so its
 * previous end can be up to a week from the same date a period earlier (Apple: 2022-09-24 follows 2021-09-25): an end
 * in the upload within a week of the expected date is that previous period. Otherwise the expected date is kept, so
 * opening figures are never compared across a missing period.
 */
export function previousEnds(ends: string[], months: number) {
  const WEEK = 7 * 86_400_000;
  return Object.fromEntries(ends.map((end) => {
    const expected = addMonths(end, -months);
    const actual = ends.find((e) => e < end && Math.abs(Date.parse(`${e}T00:00:00Z`) - Date.parse(`${expected}T00:00:00Z`)) <= WEEK);
    return [end, actual ?? expected];
  }));
}

@Injectable()
export class StatementsService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
    @Optional() @Inject(ModuleRef) private moduleRef?: ModuleRef,
  ) {
    journals.hooks.push(this);
  }

  private async triggerFormulaRecalculation(actor: Actor, entityId: string, uploadId: string) {
    try {
      const orchestrator = this.moduleRef?.get(CalculationOrchestratorService, { strict: false });
      if (orchestrator) {
        await orchestrator.onStatementsPosted(actor, entityId, uploadId);
      }
    } catch {
      // Non-fatal so statement posting succeeds even if calc service is cold or partial
    }
  }

  async options(actor: Actor) {
    const [kinds, frequencies, accounts, subtypes, tags] = await Promise.all([
      this.db.query('SELECT code, label, statement FROM statement_kinds ORDER BY sort_order'),
      this.db.query('SELECT code, label, months FROM statement_frequencies ORDER BY sort_order'),
      this.db.query(
        `SELECT a.id, a.code, a.name, s.statement, s.label AS subtype_label FROM accounts a JOIN account_subtypes s ON s.code = a.subtype
         WHERE a.tenant_id = ? AND a.is_active = 1 AND a.id NOT IN (
           SELECT c.account_id FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ? AND r.subledger_only = 1)
         ORDER BY a.code`, [actor.tenantId, actor.tenantId],
      ),
      this.db.query('SELECT code, label, statement, default_cash_flow_tag FROM account_subtypes ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM cash_flow_tags ORDER BY sort_order'),
    ]);
    return { kinds, frequencies, accounts, subtypes, cashFlowTags: tags };
  }

  async list(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT i.id, i.title, i.status, i.frequency_code, i.created_at, u.name AS created_by_name,
         (SELECT GROUP_CONCAT(DISTINCT c.kind_code) FROM statement_import_columns c WHERE c.import_id = i.id) AS kinds
       FROM statement_imports i JOIN users u ON u.id = i.created_by WHERE i.tenant_id = ? AND i.entity_id = ? ORDER BY i.created_at DESC LIMIT 100`,
      [actor.tenantId, entityId],
    );
  }

  private async load(actor: Actor, id: string, db: Queryable = this.db) {
    const [row] = await db.query('SELECT * FROM statement_imports WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Upload not found.');
    return row;
  }

  private async editable(actor: Actor, id: string) {
    const row = await this.load(actor, id);
    if (!['DRAFT', 'REJECTED'].includes(row.status)) throw new ConflictException(`This upload is ${row.status.toLowerCase()} and cannot change.`);
    return row;
  }

  async create(actor: Actor, input: z.infer<typeof CreateBody>) {
    await loadEntity(this.db, actor, input.entityId);
    if (!(await this.db.query('SELECT code FROM statement_frequencies WHERE code = ?', [input.frequencyCode])).length) throw new UnprocessableEntityException('Unknown frequency.');
    await assertWithinLimit(this.db, actor.tenantId, 'imports');
    const id = crypto.randomUUID();
    const retained = await controlAccount(this.db, actor.tenantId, 'RETAINED_EARNINGS');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO statement_imports (id, tenant_id, entity_id, title, frequency_code, expenses_negative, retained_account_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.title, input.frequencyCode, input.expensesNegative, retained, actor.id, timestamp(), timestamp()],
      );
      await audit(tx, actor, 'statements.upload_created', 'statement_import', id, { title: input.title });
      await recordUsage(tx, actor.tenantId, 'STATEMENT_IMPORTS', 1, { userId: actor.id, subjectType: 'statement_import', subjectId: id });
    });
    return { id };
  }

  /**
   * Reads a file into the upload. Every sheet of a workbook is read (or those named in `sheets`). A sheet whose headings
   * name account and debit and credit columns is a trial balance, wherever its heading row sits; of several, the one with
   * the most periods is posted (monthly over annual) and the others, with any opening balances or ledger listing, check
   * it. Any other sheet is a statement whose kind comes from its name or contents. Sheets and files for further periods
   * add columns; a period already held is replaced. A sheet without figures, such as a cover page or notes, is skipped
   * and said so. What the reading found (periods, totals, checks) is kept with the upload and shown before Analyse.
   */
  async addFile(actor: Actor, id: string, input: z.infer<typeof FileBody>) {
    const upload = await this.editable(actor, id);
    const entity = await loadEntity(this.db, actor, upload.entity_id);
    const kinds = await this.db.query('SELECT code, label, statement FROM statement_kinds');
    if (input.kindCode !== AUTO && !kinds.some((k) => k.code === input.kindCode)) throw new UnprocessableEntityException('Unknown statement type.');
    let sheets: { name: string; rows: string[][]; hidden?: boolean }[];
    if (/\.pdf$/i.test(input.fileName)) {
      if (input.encoding !== 'base64') throw new UnprocessableEntityException('Send a PDF as base64.');
      // The engine reads the text layer; the rows then go through the same checks as a spreadsheet.
      sheets = [{ name: input.fileName.replace(/\.pdf$/i, ''), rows: (await this.calc.call('/v1/documents/pdf-table', { content: input.content })).rows, hidden: false }];
    } else {
      try {
        sheets = readSheets(input.fileName, input.content, input.encoding, input.csv);
      } catch (error) {
        throw new UnprocessableEntityException((error as Error).message);
      }
    }
    const allSheets = sheets.map((s) => ({ name: s.name, hidden: Boolean(s.hidden), rows: s.rows.length }));
    if (input.sheets?.length) {
      const wanted = new Set(input.sheets.map((n) => n.trim().toLowerCase()));
      sheets = sheets.filter((s) => wanted.has(s.name.trim().toLowerCase()));
      if (!sheets.length) throw new UnprocessableEntityException(`None of the chosen worksheets is in the file. It has: ${allSheets.map((s) => s.name).join(', ')}.`);
    }

    type Table = {
      sheet: string; kind: string; headings: { heading: string; period_end: string | null }[]; balanced: boolean | null; hidden?: boolean;
      lines: { label: string; amounts: (string | null)[]; movements?: (string | null)[] | null; type?: string | null }[];
    };
    const tables: Table[] = [];
    const report: { sheet: string; kind_code: string | null; lines: number; columns: number; balanced: boolean | null; skipped: string | null; hidden?: boolean; note?: string; check?: CrossCheck }[] = [];
    // A statement type chosen for a one-sheet file is taken as given; in a workbook, or left to the file, each sheet says what it is.
    const chosenFits = sheets.length === 1 && input.kindCode !== AUTO && input.kindCode !== TRIAL_BALANCE;
    const hasVisible = sheets.some((s) => !s.hidden);
    const aliases = await columnAliases(this.db);
    const readOptions = {
      fiscalStartMonth: Number(entity.fiscal_year_start_month), currency: entity.functional_currency, minorUnits: Number(entity.minor_units ?? 2),
      // A date such as 04/05/2025 is read day first, as written everywhere but the United States.
      dateFormat: (entity.jurisdiction_code === 'US' ? 'MDY' : 'DMY') as 'DMY' | 'MDY',
    };
    const trialBalances: TbTable[] = [];
    const figure = /^\s*[(\-+]?\s*[^\d\s(]{0,3}\s*\d[\d,]*(\.\d+)?\s*\)?\s*$/;
    for (const sheet of sheets) {
      if (hasVisible && sheet.hidden) {
        report.push({
          sheet: sheet.name, kind_code: null, lines: 0, columns: 0, balanced: null,
          skipped: 'Hidden worksheet skipped (reference or helper sheet).', hidden: true,
        });
        continue;
      }
      try {
        // 1. A trial balance, opening balances or ledger listing, by what its headings say. Reference sheets and supporting
        // schedules (named so) are not, except a ledger or journal listing, which checks the trial balance's movements.
        const byName = this.sheetRole(sheet.name);
        if (!byName || /\b(trial\s*balance|tb|general\s*ledger|gl|journal\s*entries|day\s*book)\b/i.test(sheet.name.replace(/[^a-zA-Z0-9]+/g, ' '))) {
          const tb = readTrialBalanceSheet(sheet.name, sheet.rows, aliases, readOptions);
          if (tb) { trialBalances.push(tb); continue; }
        }
        // 2. A sheet with no figures at all is notes or a cover page.
        // Only in a workbook: a one-sheet file chosen as a statement but holding no figures is refused (below), not kept.
        if (sheets.length > 1 && !sheet.rows.some((r) => r.some((c) => figure.test(c ?? '')))) {
          report.push({ sheet: sheet.name, kind_code: 'REFERENCE', lines: 0, columns: 0, balanced: null, skipped: 'Notes or reference sheet with no figures; kept for context, nothing to post.', hidden: sheet.hidden });
          continue;
        }

        // 3. Reference & Metadata sheets
        const detectedKind = this.statementKind(sheet.name, sheet.rows, input.kindCode, sheets.length);
        if (detectedKind === 'REFERENCE') {
          report.push({
            sheet: sheet.name, kind_code: 'REFERENCE', lines: Math.max(0, sheet.rows.length - 1), columns: sheet.rows[0]?.length ?? 0,
            balanced: null, skipped: 'Reference sheet (entity profile / guide / data dictionary) preserved for audit context.', hidden: sheet.hidden,
          });
          continue;
        }

        // 4. Known Supporting Schedules & Subledgers
        if (detectedKind === 'SCHEDULE') {
          report.push({
            sheet: sheet.name, kind_code: 'SCHEDULE', lines: Math.max(0, sheet.rows.length - 1), columns: sheet.rows[0]?.length ?? 0,
            balanced: null, skipped: 'Supporting schedule verified and available for subledger & valuation modules.', hidden: sheet.hidden,
          });
          continue;
        }
        if (detectedKind === TRIAL_BALANCE) throw new UnprocessableEntityException('This sheet mentions a trial balance, but no heading row names an account column with debit and credit columns beside it.');

        // 5. Financial Statements (BALANCE, INCOME, CASH_FLOW)
        const kind = chosenFits ? input.kindCode : detectedKind;
        const stmt = this.readStatement(sheet.rows, entity);
        if (!stmt.lines.length) throw new UnprocessableEntityException('No lines with figures were found under the heading row.');
        if (stmt.lines.length > MAX_LINES) throw new UnprocessableEntityException(`A statement can have at most ${MAX_LINES} lines.`);
        tables.push({ sheet: sheet.name, kind, headings: stmt.headings, lines: stmt.lines, balanced: null, hidden: sheet.hidden });
      } catch (error) {
        // A one-sheet file has nothing else to offer, so its problem is the answer; in a workbook the other sheets still count.
        if (sheets.length === 1) throw error;
        report.push({ sheet: sheet.name, kind_code: null, lines: 0, columns: 0, balanced: null, skipped: sheet.hidden ? 'Hidden worksheet inspected: reference or helper sheet without statement figures' : (error as Error).message, hidden: sheet.hidden });
      }
    }

    // The trial balance to post: the one with the most periods (monthly over annual), a full trial balance over opening
    // balances alone. Every other one, and any ledger listing, is compared with it and never posted, so nothing counts twice.
    const postable = trialBalances.filter((t) => t.shape !== 'LEDGER')
      .sort((a, b) => Number(b.shape === 'TRIAL_BALANCE') - Number(a.shape === 'TRIAL_BALANCE') || b.headings.length - a.headings.length || b.lines.length - a.lines.length);
    const main = postable[0] ?? null;
    // Trial balances of other periods (a workbook with one sheet per year) are joined to the main one rather than set
    // aside: they hold different dates, so nothing counts twice, and leaving them out lost every year but one. Only a
    // sheet of the same kind and currency whose every period is one the main sheet lacks is joined; a sheet sharing any
    // date stays a cross-check. An account a year's trial balance does not list has a zero balance that year.
    const joined = main ? postable.filter((t) => t !== main && t.shape === main.shape && (t.currency ?? null) === (main.currency ?? null)
      && t.headings.length > 0 && t.headings.every((h) => h.period_end && !main.headings.some((m) => m.period_end === h.period_end))) : [];
    for (const other of joined) {
      const at = main!.headings.length;
      const width = at + other.headings.length;
      const pad = <T>(a: T[], fill: T) => { while (a.length < width) a.push(fill); };
      for (const l of main!.lines) { pad(l.amounts, '0'); pad(l.movements, null); pad(l.openings, null); }
      const byKey = new Map(main!.lines.map((l) => [l.key, l]));
      for (const ol of other.lines) {
        let l = byKey.get(ol.key);
        if (!l) {
          l = { ...ol, amounts: Array(width).fill('0'), movements: Array(width).fill(null), openings: Array(width).fill(null) };
          main!.lines.push(l);
          byKey.set(l.key, l);
        }
        ol.amounts.forEach((v, i) => { l!.amounts[at + i] = v ?? '0'; });
        ol.movements.forEach((v, i) => { l!.movements[at + i] = v; });
        ol.openings.forEach((v, i) => { l!.openings[at + i] = v; });
        if (!l.type && ol.type) l.type = ol.type;
      }
      main!.headings.push(...other.headings);
      main!.periods.push(...other.periods);
      main!.warnings.push(...other.warnings.map((w) => (w.startsWith(other.sheet) ? w : `${other.sheet}: ${w}`)));
      main!.errors.push(...other.errors);
    }
    if (main && joined.length) {
      // Columns in date order, whatever order the sheets came in.
      const order = main.headings.map((h, i) => [h.period_end ?? '', i] as const).sort((a, b) => a[0].localeCompare(b[0])).map(([, i]) => i);
      const reorder = <T>(a: T[]) => order.map((i) => a[i]);
      main.headings = reorder(main.headings);
      main.periods = reorder(main.periods);
      for (const l of main.lines) { l.amounts = reorder(l.amounts); l.movements = reorder(l.movements); l.openings = reorder(l.openings); }
    }
    const checks: CrossCheck[] = [];
    // A trial balance without an account type column takes each account's type from the workbook's own chart of
    // accounts sheet, matched by code, so new accounts are classified by what the company says they are.
    const chart = sheets.find((s) => /^(coa|chart[_\s]*of[_\s]*accounts?)$/i.test(s.name.trim()));
    if (main && chart && main.lines.some((l) => !l.type && l.code)) {
      const header = chart.rows[0]?.map((h) => (h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()) ?? [];
      const codeAt = header.findIndex((h) => /\bcode\b/.test(h) && !/company|parent|tax/.test(h));
      const typeAt = header.findIndex((h) => /\btype\b|\bclass/.test(h));
      if (codeAt >= 0 && typeAt >= 0) {
        const typeOf = new Map(chart.rows.slice(1).map((r) => [(r[codeAt] ?? '').trim().toLowerCase(), (r[typeAt] ?? '').trim()]));
        for (const l of main.lines) if (!l.type && l.code && typeOf.get(l.code.toLowerCase())) l.type = typeOf.get(l.code.toLowerCase())!;
      }
    }
    if (main) {
      const columns = main.headings.length;
      if (columns > MAX_TB_COLUMNS) throw new UnprocessableEntityException(`${main.sheet} holds ${columns} periods; a trial balance upload can hold at most ${MAX_TB_COLUMNS}. Split the file by financial year.`);
      tables.push({
        sheet: main.sheet, kind: TRIAL_BALANCE, headings: main.headings, balanced: main.periods.every((p) => p.balanced),
        lines: main.lines.map((l) => ({ label: l.label, amounts: l.amounts, movements: l.movements.some((m) => m !== null) ? l.movements : null, type: l.type })),
      });
      for (const other of joined) {
        report.push({ sheet: other.sheet, kind_code: TRIAL_BALANCE, lines: other.lines.length, columns: other.headings.length,
          balanced: other.periods.every((p) => p.balanced), skipped: null, note: `Joined to ${main.sheet}: its periods are posted with it.` });
      }
      for (const other of trialBalances.filter((t) => t !== main && !joined.includes(t))) {
        const check = crossCheck(other, main, readOptions.minorUnits);
        checks.push(check);
        const verdict = check.compared === 0 ? 'nothing to compare (no date in common)' : check.agreed === check.compared ? `all ${check.compared} figures agree` : `${check.compared - check.agreed} of ${check.compared} figures differ`;
        report.push({
          sheet: other.sheet, kind_code: other.shape === 'LEDGER' ? 'LEDGER' : TRIAL_BALANCE, lines: other.shape === 'LEDGER' ? (other.postings?.length ?? 0) : other.lines.length,
          columns: other.headings.length, balanced: other.shape === 'LEDGER' ? null : other.periods.every((p) => p.balanced), check,
          skipped: `Not posted: used to check ${main.sheet} (${verdict}). ${check.note}`,
        });
      }
    } else {
      for (const ledger of trialBalances) {
        report.push({ sheet: ledger.sheet, kind_code: 'LEDGER', lines: ledger.postings?.length ?? 0, columns: 0, balanced: null,
          skipped: 'A ledger listing is not posted from an upload; upload the trial balance it belongs to, and the listing checks it.' });
      }
    }
    if (!tables.length && !report.some((r) => ['REFERENCE', 'SCHEDULE', 'LEDGER'].includes(r.kind_code ?? ''))) {
      throw new UnprocessableEntityException(`No sheet holds figures to read. ${report.map((r) => `${r.sheet}: ${r.skipped}`).join(' ')}`.trim());
    }

    // A trial balance covers every statement, so once one is present, statements in the same upload are left aside.
    const existingKinds: string[] = (await this.db.query('SELECT DISTINCT kind_code FROM statement_import_lines WHERE import_id = ?', [id])).map((r) => r.kind_code);
    const hasTrial = tables.some((t) => t.kind === TRIAL_BALANCE) || existingKinds.includes(TRIAL_BALANCE);
    // A trial balance prepared after the year-end close has no income or expense accounts: the year's profit is already in
    // retained earnings. An income statement in the same upload then adds what the trial balance lacks, and is kept when
    // every one of its lines carries an account code and none of those codes is in the trial balance (so no account can be
    // counted twice). The engine posts both and books the difference, the year's profit, back out of retained earnings.
    // Without codes on every line there is no safe way to tell, so the statement is set aside and the reason given.
    const code = (label: string) => { const first = label.trim().split(/\s+/)[0] ?? ''; return /\d/.test(first) ? first : null; };
    const trialCodes = new Set(tables.filter((t) => t.kind === TRIAL_BALANCE).flatMap((t) => t.lines.map((l) => code(l.label))).filter(Boolean));
    const complements = (t: Table) => t.kind === 'INCOME' && tables.some((x) => x.kind === TRIAL_BALANCE) && t.lines.length > 0
      && t.lines.every((l) => code(l.label) !== null) && t.lines.every((l) => !trialCodes.has(code(l.label)));
    const used = hasTrial ? tables.filter((t) => t.kind === TRIAL_BALANCE || complements(t)) : tables;
    // A statement kept beside a trial balance says why; the note goes on its one entry in the report, written when it is
    // saved below, so the sheet is not listed twice.
    const keptWithTrial = new Set(used.filter((x) => x.kind !== TRIAL_BALANCE && hasTrial));
    const keptNote = 'Kept with the trial balance: it holds none of these accounts, as after a year-end close. The year\'s profit is booked back out of retained earnings.';
    for (const t of tables.filter((x) => !used.includes(x))) {
      report.push({ sheet: t.sheet, kind_code: t.kind, lines: t.lines.length, columns: t.headings.length, balanced: t.balanced, hidden: t.hidden,
        skipped: t.kind === 'INCOME' && !t.lines.every((l) => code(l.label) !== null)
          ? 'Set aside: the trial balance is used for posting, and without an account code on every line this statement cannot be checked against it for accounts counted twice.'
          : 'Set aside: the trial balance already holds these accounts and is used for posting.' });
    }
    // Extract company profile if present in workbook
    const profileSheet = sheets.find((s) => /company[_\s]*profile/i.test(s.name));
    let companyProfile: any = null;
    if (profileSheet && profileSheet.rows.length > 1) {
      const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const h = profileSheet.rows[0].map(norm);
      const r = profileSheet.rows[1];
      const getCol = (key: string) => {
        const idx = h.findIndex((c) => c.includes(key));
        return idx >= 0 ? (r[idx] ?? '').trim() : null;
      };
      companyProfile = {
        companyId: getCol('company id'),
        name: getCol('legal name') ?? getCol('company name') ?? getCol('name'),
        currency: getCol('functional currency') ?? getCol('currency'),
        framework: getCol('accounting framework') ?? getCol('framework'),
        fiscalStart: getCol('fiscal year start') ?? getCol('start'),
        fiscalEnd: getCol('fiscal year end') ?? getCol('end'),
        country: getCol('country code') ?? getCol('country'),
        industry: getCol('industry'),
        entityType: getCol('entity type'),
      };
    }

    // The same file read before for this company: posting it again moves nothing (only differences from the ledger
    // post), but a person should know before they do it.
    const hash = createHash('sha256').update(input.content).digest('hex');
    const earlier = await this.db.query(
      `SELECT title, status, created_at FROM statement_imports WHERE entity_id = ? AND source_hash = ? AND id <> ? ORDER BY created_at DESC LIMIT 1`,
      [upload.entity_id, hash, id],
    );
    const validation = main ? {
      file: input.fileName, sheet: main.sheet, header_row: main.header_row, roles: main.roles, currency: main.currency ?? entity.functional_currency,
      months: main.months, periods: main.periods, checks, notes: main.notes, sheets: allSheets,
      // A file stated in another currency, or an account twice in a period, cannot be posted. The other sheets' own
      // problems are warnings: only the posted sheet's figures reach the ledger.
      errors: [...main.errors, ...trialBalances.filter((t) => t !== main && !joined.includes(t)).flatMap((t) => t.errors.filter((e) => / is stated in /.test(e)))],
      warnings: [
        ...main.warnings,
        // A sheet that only checks posts nothing, so its rounding goes nowhere and is not mentioned.
        ...trialBalances.filter((t) => t !== main && !joined.includes(t)).flatMap((t) => t.warnings.filter((w) => !/differ by rounding alone/.test(w)).map((w) => (w.startsWith(t.sheet) ? w : `${t.sheet}: ${w}`))),
        ...checks.filter((c) => c.agreed < c.compared).map((c) => `${c.sheet} does not agree with ${c.sheet === c.against ? 'itself' : c.against} for ${c.compared - c.agreed} of ${c.compared} figures: ${c.differences.slice(0, 3).join('; ')}.`),
        ...(earlier.length ? [`The same file was read into the upload "${earlier[0].title}" (${String(earlier[0].status).toLowerCase()}). Only differences from the ledger post, so nothing is posted twice.`] : []),
      ],
    } : null;

    let subledgerResult: any = null;
    let frequency: string | null = null;
    await this.db.tx(async (tx) => {
      // 1. Accounts from a chart of accounts sheet, of the kind its type column and each name say. A name nothing
      // recognises creates nothing: its line waits for a person rather than landing in a guessed account.
      const coaSheet = sheets.find((s) => /^(coa|chart[_\s]*of[_\s]*accounts?)$/i.test(s.name));
      if (coaSheet && coaSheet.rows.length > 1) {
        const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const h = coaSheet.rows[0].map(norm);
        const codeCol = h.findIndex((c) => c.includes('code'));
        const nameCol = h.findIndex((c) => c.includes('name'));
        const subCol = h.findIndex((c) => c.includes('subtype') || c.includes('type'));
        if (codeCol >= 0 && nameCol >= 0) {
          const classifier = await accountClassifier(tx);
          const subtypes = new Map((await tx.query('SELECT code, default_cash_flow_tag FROM account_subtypes')).map((s: any) => [s.code, s.default_cash_flow_tag]));
          const existingAccounts = await tx.query('SELECT code, name FROM accounts WHERE tenant_id = ?', [actor.tenantId]);
          const existingCodes = new Set(existingAccounts.map((r: any) => r.code));
          const existingNames = new Set(existingAccounts.map((r: any) => norm(r.name)));
          for (const r of coaSheet.rows.slice(1)) {
            const accountCode = (r[codeCol] ?? '').trim();
            const name = (r[nameCol] ?? '').trim();
            const found = name ? classifier.classify(name, subCol >= 0 ? (r[subCol] ?? '').trim() : null) : null;
            if (found && accountCode && !existingCodes.has(accountCode) && !existingNames.has(norm(name)) && norm(name) !== 'retained earnings') {
              await tx.run(
                'INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [crypto.randomUUID(), actor.tenantId, accountCode.slice(0, 32), name.slice(0, 160), found.subtype, subtypes.get(found.subtype) ?? 'OPERATING', timestamp()],
              );
              existingCodes.add(accountCode);
              existingNames.add(norm(name));
            }
          }
        }
      }

      if (used.some((t) => t.kind === TRIAL_BALANCE)) {
        await tx.run('DELETE FROM statement_import_columns WHERE import_id = ?', [id]);
        await tx.run('DELETE FROM statement_import_lines WHERE import_id = ?', [id]);
      }
      for (const t of used) {
        const merged = await this.mergeTable(tx, id, t.kind, t.headings, t.lines, t.kind === TRIAL_BALANCE ? MAX_TB_COLUMNS : MAX_COLUMNS);
        report.unshift({
          sheet: t.sheet, kind_code: t.kind, lines: t.lines.length, columns: t.headings.length, balanced: t.balanced, hidden: t.hidden,
          skipped: merged.dropped ? `${merged.dropped} period(s) beyond the ${t.kind === TRIAL_BALANCE ? MAX_TB_COLUMNS : MAX_COLUMNS}-column limit were not read.` : null,
          note: t.kind === TRIAL_BALANCE && main ? `Posted from this sheet: ${t.lines.length} accounts over ${t.headings.length} period(s), heading row ${main.header_row}.`
            : keptWithTrial.has(t) ? keptNote : undefined,
        });
      }
      // Each column of a trial balance covers the months between its period ends, so the upload's frequency follows them.
      if (main?.months) {
        const [f] = await tx.query('SELECT code FROM statement_frequencies WHERE months = ?', [main.months]);
        if (f) frequency = f.code;
      }
      await tx.run(
        `UPDATE statement_imports SET updated_at = ?, source_file = ?, source_hash = ?, frequency_code = COALESCE(?, frequency_code)${validation ? ', validation = ?' : ''} WHERE id = ?`,
        [timestamp(), input.fileName.slice(0, 190), hash, frequency, ...(validation ? [JSON.stringify(validation)] : []), id],
      );
      subledgerResult = await syncWorkbookSubledgers(tx, actor, upload.entity_id, sheets);
      await audit(tx, actor, 'statements.file_read', 'statement_import', id, {
        file: input.fileName, hash, frequency, sheets: report.map((r) => ({ sheet: r.sheet, kind: r.kind_code, lines: r.lines, skipped: r.skipped, hidden: r.hidden })),
      });
    });
    const autoMapped: AutoMapResult = { mapped: 0, created: [], unmatched: [], to_review: 0 };
    for (const kind of new Set(used.map((t) => t.kind))) {
      const r = await autoMap(this.db, actor, upload, kind);
      autoMapped.mapped += r.mapped;
      autoMapped.created.push(...r.created);
      autoMapped.unmatched.push(...r.unmatched);
      autoMapped.to_review += r.to_review;
    }
    const first = report.find((r) => r.kind_code && !r.skipped) ?? report.find((r) => r.kind_code) ?? { kind_code: 'TRIAL_BALANCE', lines: 0, columns: 0 };
    return {
      kind_code: first.kind_code, detected_trial_balance: used.some((t) => t.kind === TRIAL_BALANCE), lines: first.lines, columns: first.columns,
      balanced: used.some((t) => t.balanced === false) ? false : used.some((t) => t.balanced) ? true : null, sheets: report, auto_map: autoMapped,
      all_sheets: allSheets, frequency_code: frequency, validation,
      company_profile: companyProfile, subledgers: subledgerResult,
    };
  }

  /** What a sheet's name alone says it is: a reference page, a supporting schedule, or nothing (read its contents). */
  private sheetRole(name: string): 'REFERENCE' | 'SCHEDULE' | null {
    const cleanName = (name ?? '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
    if (REFERENCE_NAME.test(cleanName) || /information\s*only|template\s*guide/i.test(cleanName)) return 'REFERENCE';
    if (SCHEDULE_NAME.test(cleanName)) return 'SCHEDULE';
    return null;
  }

  /** A statement's kind from the sheet's name, then its headings and lines; failing both, the kind the person chose. */
  private statementKind(name: string, rows: string[][], chosen: string, totalSheets = 1): string {
    const cleanName = (name ?? '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
    const head = `${cleanName} ${rows.slice(0, 5).map((r) => r.join(' ')).join(' ')}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    const body = rows.slice(0, 40).map((r) => (r.slice(0, 5).join(' ')).toLowerCase()).join('\n');

    // 1. Reference & Guide sheets
    if (REFERENCE_NAME.test(cleanName) ||
        /information\s*only|template\s*guide/i.test(cleanName)) {
      return 'REFERENCE';
    }

    // 2. Trial Balance by name
    if (/\b(trial\s*balance|tb)\b/i.test(cleanName)) return TRIAL_BALANCE;

    // 3. Financial Statements by name
    if (/\b(balance sheet|financial position)\b/i.test(cleanName) || cleanName === 'bs') return 'BALANCE';
    if (/\b(cash\s*flow|cfs)\b/i.test(cleanName) || cleanName === 'cf') return 'CASH_FLOW';
    if (/\b(income statement|profit\s*(and|&)?\s*loss|p\s*&?\s*l|operations|comprehensive income|revenue)\b/i.test(cleanName) || cleanName === 'pl' || cleanName === 'is') return 'INCOME';

    // 4. Known Supporting Schedules & Subledgers by name
    if (SCHEDULE_NAME.test(cleanName)) {
      return 'SCHEDULE';
    }

    // 5. Statement detection by header content
    if (/trial\s*balance/.test(head)) return TRIAL_BALANCE;
    if (/balance sheet|statement of financial position/.test(head)) return 'BALANCE';
    if (/cash\s*flow statement|statement of cash flows/.test(head)) return 'CASH_FLOW';
    if (/income statement|statement of profit|profit and loss/.test(head)) return 'INCOME';

    // 6. Statement detection by body lines
    if (/total assets|total liabilities|shareholders?\s*equity|total equity/.test(body)) return 'BALANCE';
    if (/net cash|cash generated|cash used|operating activities/.test(body)) return 'CASH_FLOW';
    if (/revenue|turnover|cost of goods sold|gross profit|operating profit|net income|net profit/.test(body)) return 'INCOME';

    // 7. User explicit choice
    if (chosen !== AUTO && chosen !== TRIAL_BALANCE) return chosen;

    // 8. If this is a workbook with multiple sheets, treat unknown sheets as supporting schedules rather than breaking
    if (totalSheets > 1) return 'SCHEDULE';

    throw new UnprocessableEntityException('Could not tell which statement this is. Name the sheet, for example "Balance sheet", or choose the statement type.');
  }

  /** A statement: handles both tabular layouts (with Line_Item and Amount columns) and matrix layouts (one column per period). */
  private readStatement(table: string[][], entity: any) {
    const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const headerRowIdx = table.slice(0, 10).findIndex((r) => {
      const cells = r.map(norm);
      return (cells.includes('line item') || cells.includes('line') || cells.includes('particulars') || cells.includes('account name')) &&
             (cells.includes('amount') || cells.includes('balance') || cells.includes('value') || cells.includes('net amount'));
    });

    if (headerRowIdx >= 0) {
      const header = table[headerRowIdx].map(norm);
      const lineCol = header.findIndex((h) => h === 'line item' || h === 'particulars' || h === 'account name' || h === 'line' || h === 'item');
      const amountCol = header.findIndex((h) => h === 'amount' || h === 'balance' || h === 'value' || h === 'net amount');
      const codeCol = header.findIndex((h) => h === 'account code' || h === 'code');
      const periodCol = header.findIndex((h) => h === 'period end' || h === 'as of date' || h === 'as at date' || h === 'fiscal period' || h === 'period' || h === 'date');

      const rawPeriods = [...new Set(table.slice(headerRowIdx + 1).map((r) => periodCol >= 0 ? (r[periodCol] ?? '').trim() : 'Current Period').filter(Boolean))];
      const periods = rawPeriods.length ? rawPeriods : ['Current Period'];

      const headings = periods.map((p) => {
        const pEnd = p ? readPeriodEnd(p, entity.fiscal_year_start_month) : null;
        return { heading: p.slice(0, 64), period_end: pEnd ?? (/^\d{4}-\d{2}-\d{2}$/.test(p) ? p : null) };
      });

      const linesMap = new Map<string, (string | null)[]>();
      for (const r of table.slice(headerRowIdx + 1)) {
        const label = [codeCol >= 0 ? (r[codeCol] ?? '').trim() : '', lineCol >= 0 ? (r[lineCol] ?? '').trim() : ''].filter(Boolean).join(' ');
        if (!label) continue;
        const amount = readAmount(r[amountCol] ?? '');
        const periodVal = periodCol >= 0 ? (r[periodCol] ?? '').trim() : periods[0];
        const pIdx = periods.indexOf(periodVal);
        if (!linesMap.has(label)) {
          linesMap.set(label, periods.map(() => null));
        }
        if (pIdx >= 0 && amount !== null) {
          if (linesMap.get(label)![pIdx] !== null) {
            throw new UnprocessableEntityException(`"${label}" appears twice for ${periodVal || 'the same period'}. Give each line one row per period, or combine the figures.`);
          }
          linesMap.get(label)![pIdx] = amount;
        }
      }

      return {
        headings,
        lines: [...linesMap.entries()].map(([label, amounts]) => ({ label, amounts })).filter((l) => l.amounts.some((a) => a !== null)),
      };
    }

    // Classic matrix layout
    const width = Math.max(0, ...table.map((r) => r.length));
    const isVarianceOrNote = (text: string) => /(\$|%|percent)?\s*(change|variance|var\b|diff|growth|concern|comment|note\b|notes\b|ref\b|where did)/i.test((text ?? '').trim());

    // Find header row: row containing dates/periods or header text. A heading row holds no figures besides its period
    // headings, so a line such as "2001 Trade payables 0 15,00,000" is never taken for headings because its code reads as a year.
    const isPeriod = (c: string) => readPeriodEnd(c ?? '', entity.fiscal_year_start_month) !== null;
    const headingsOnly = (r: string[]) => r.every((c) => !(c ?? '').trim() || isPeriod(c) || readAmount(c) === null);
    let headerRow = table.findIndex((r) => r.some(isPeriod) && headingsOnly(r));
    if (headerRow < 0) {
      headerRow = table.findIndex((r) => headingsOnly(r) && r.some((c) => /^(20\d{2}|fy\s*\d{2,4}|q[1-4]|mar|dec)/i.test((c ?? '').trim())));
    }
    if (headerRow < 0) {
      const allFigureCols = Array.from({ length: width }, (_, c) => c).filter((c) => table.filter((r) => readAmount(r[c] ?? '') !== null).length > 0);
      headerRow = table.findIndex((r) => allFigureCols.some((c) => (r[c] ?? '').trim() !== '' && readAmount(r[c]) === null));
    }
    if (headerRow < 0) headerRow = 0;
    const header = headerRow >= 0 ? table[headerRow] : [];

    // Filter candidate value columns: has figures below headerRow, and header is not a variance/note column
    const candidateCols: number[] = [];
    for (let c = 0; c < width; c++) {
      const hText = (header[c] ?? '').trim();
      if (isVarianceOrNote(hText)) continue;
      let count = 0;
      for (let r = headerRow + 1; r < table.length; r++) {
        if (readAmount(table[r][c] ?? '') !== null) count++;
      }
      if (count > 0) candidateCols.push(c);
    }

    // If some columns have recognized period dates, prefer those over unparseable columns
    const datedCols = candidateCols.filter((c) => readPeriodEnd(header[c] ?? '', entity.fiscal_year_start_month) !== null);
    const valueColumns = (datedCols.length > 0 ? datedCols : candidateCols).slice(0, MAX_COLUMNS);

    if (!valueColumns.length) throw new UnprocessableEntityException('No column of figures was found. Put line names in a text column and one column per period, or upload a trial balance with Debit and Credit columns.');

    const minValCol = Math.min(...valueColumns);

    // Detect label column among columns < minValCol
    let bestLabelCol = 0;
    let maxLabelCount = -1;
    for (let c = 0; c < minValCol; c++) {
      let count = 0;
      for (let r = headerRow + 1; r < table.length; r++) {
        const text = (table[r][c] ?? '').trim();
        if (text && readAmount(text) === null) count++;
      }
      if (count > maxLabelCount) {
        maxLabelCount = count;
        bestLabelCol = c;
      }
    }

    // Check if another column < minValCol holds account codes (e.g. 1010, 4000)
    let codeCol = -1;
    for (let c = 0; c < minValCol; c++) {
      if (c === bestLabelCol) continue;
      const isCodeLike = table.slice(headerRow + 1).some((r) => /^[1-9]\d{2,5}\b/.test((r[c] ?? '').trim()));
      if (isCodeLike) { codeCol = c; break; }
    }

    const headings = valueColumns.map((c) => {
      const heading = String(header[c] ?? `Column ${c + 1}`).slice(0, 64);
      return { heading, period_end: readPeriodEnd(heading, entity.fiscal_year_start_month) };
    });

    const seenKeys = new Map<string, number>();
    const lines: { label: string; amounts: (string | null)[] }[] = [];
    for (let r = headerRow + 1; r < table.length; r++) {
      const row = table[r];
      let label = (row[bestLabelCol] ?? '').trim();
      if (codeCol >= 0) {
        const code = (row[codeCol] ?? '').trim();
        if (code && !label.startsWith(code)) label = `${code} ${label}`;
      }
      if (!label) continue;
      const amounts = valueColumns.map((c) => readAmount(row[c] ?? ''));
      if (amounts.every((a) => a === null)) continue;

      const k = lineKey(label);
      if (seenKeys.has(k)) {
        throw new UnprocessableEntityException(`"${label}" appears twice. Give each line a unique name or combine their figures.`);
      }
      seenKeys.set(k, 1);
      lines.push({ label, amounts });
    }

    return { headings, lines };
  }

  /**
   * Adds a table's periods to what the upload already holds for that kind. A period already there is replaced by the new
   * figures; a new period becomes another column. Lines are matched by name. A trial balance line also keeps each
   * period's movement and the account type its file stated.
   */
  private async mergeTable(
    tx: Queryable, id: string, kind: string, headings: { heading: string; period_end: string | null }[],
    lines: { label: string; amounts: (string | null)[]; movements?: (string | null)[] | null; type?: string | null }[], maxColumns = MAX_COLUMNS,
  ) {
    const columns: { heading: string; period_end: string | null }[] = (await tx.query('SELECT heading, period_end FROM statement_import_columns WHERE import_id = ? AND kind_code = ? ORDER BY column_no', [id, kind]))
      .map((c) => ({ heading: c.heading, period_end: c.period_end ? toIso(c.period_end) : null }));
    type Held = { label: string; line_key: string; amounts: (string | null)[]; movements: (string | null)[] | null; source_type: string | null };
    const existing: Held[] = (await tx.query('SELECT label, line_key, amounts, movements, source_type FROM statement_import_lines WHERE import_id = ? AND kind_code = ? ORDER BY line_no', [id, kind]))
      .map((l) => ({ label: l.label, line_key: l.line_key, amounts: JSON.parse(l.amounts), movements: l.movements ? JSON.parse(l.movements) : null, source_type: l.source_type ?? null }));
    const identity = (c: { heading: string; period_end: string | null }) => (c.period_end ? toIso(c.period_end) : `heading:${c.heading.trim().toLowerCase()}`);
    let dropped = 0;
    const target = headings.map((h) => {
      let at = columns.findIndex((c) => identity(c) === identity(h));
      if (at < 0) {
        if (columns.length >= maxColumns) { dropped++; return -1; }
        columns.push({ heading: h.heading, period_end: h.period_end ? toIso(h.period_end) : null });
        at = columns.length - 1;
      }
      return at;
    });
    const byKey = new Map(existing.map((l) => [l.line_key, { ...l }]));
    const replaced = new Set(target.filter((t) => t >= 0));
    // The new figures are the whole truth for the periods they cover, so a line they leave out is cleared there.
    for (const line of byKey.values()) for (const at of replaced) { line.amounts[at] = null; if (line.movements) line.movements[at] = null; }
    for (const l of lines) {
      const key = lineKey(l.label);
      const line: Held = byKey.get(key) ?? { label: l.label, line_key: key, amounts: [], movements: null, source_type: null };
      l.amounts.forEach((a, i) => { if (target[i] >= 0) line.amounts[target[i]] = a; });
      if (l.movements) {
        line.movements ??= [];
        l.movements.forEach((m, i) => { if (target[i] >= 0) line.movements![target[i]] = m; });
      }
      if (l.type) line.source_type = l.type.slice(0, 64);
      byKey.set(key, line);
    }
    const rows = [...byKey.values()].map((l) => ({
      ...l, amounts: columns.map((_, i) => l.amounts[i] ?? null), movements: l.movements ? columns.map((_, i) => l.movements![i] ?? null) : null,
    })).filter((l) => l.amounts.some((a) => a !== null));
    await tx.run('DELETE FROM statement_import_columns WHERE import_id = ? AND kind_code = ?', [id, kind]);
    await tx.run('DELETE FROM statement_import_lines WHERE import_id = ? AND kind_code = ?', [id, kind]);
    for (const [n, c] of columns.entries()) {
      await tx.run('INSERT INTO statement_import_columns (import_id, kind_code, column_no, heading, period_end) VALUES (?, ?, ?, ?, ?)', [id, kind, n, c.heading.slice(0, 64), c.period_end ? toIso(c.period_end) : null]);
    }
    for (const [n, l] of rows.entries()) {
      await tx.run(
        'INSERT INTO statement_import_lines (import_id, kind_code, line_no, line_key, label, amounts, movements, source_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, kind, n, l.line_key, l.label.slice(0, 255), JSON.stringify(l.amounts), l.movements ? JSON.stringify(l.movements) : null, l.source_type],
      );
    }
    return { columns: columns.length, lines: rows.length, dropped };
  }

  /** Maps whatever lines of an upload are still unmapped, for uploads read before automatic mapping existed. */
  /** Accepts suggested mappings for this upload's lines as they stand (all of them, or the lines named). */
  async confirmSuggestions(actor: Actor, id: string, input: z.infer<typeof ConfirmBody>) {
    const upload = await this.editable(actor, id);
    const lines = input.lines?.length
      ? input.lines
      : (await this.db.query(
        `SELECT l.kind_code, l.line_key FROM statement_import_lines l JOIN statement_line_maps m ON m.entity_id = ? AND m.kind_code = l.kind_code AND m.line_key = l.line_key
         WHERE l.import_id = ? AND m.review_status = 'PENDING_REVIEW'`, [upload.entity_id, id],
      )).map((r: any) => ({ kindCode: r.kind_code, lineKey: r.line_key }));
    const confirmed = await this.db.tx((tx) => confirmMappings(tx, actor, upload.entity_id, lines, id));
    await audit(this.db, actor, 'statements.mappings_confirmed', 'statement_import', id, { confirmed });
    return { confirmed };
  }

  async remap(actor: Actor, id: string) {
    const upload = await this.editable(actor, id);
    const kinds: string[] = (await this.db.query('SELECT DISTINCT kind_code FROM statement_import_lines WHERE import_id = ?', [id])).map((r) => r.kind_code);
    const results = [];
    for (const k of kinds) results.push({ kind_code: k, ...(await autoMap(this.db, actor, upload, k)) });
    return results;
  }

  /** The upload with each line's treatment: what the client chose before, else a subtotal guess, else an account of the same name. */
  async get(actor: Actor, id: string): Promise<any> {
    const upload = await this.load(actor, id);
    const [columns, lines, maps, patterns, accounts, journals] = await Promise.all([
      this.db.query('SELECT kind_code, column_no, heading, period_end FROM statement_import_columns WHERE import_id = ? ORDER BY kind_code, column_no', [id]),
      this.db.query('SELECT kind_code, line_no, line_key, label, amounts, movements, source_type FROM statement_import_lines WHERE import_id = ? ORDER BY kind_code, line_no', [id]),
      this.db.query(`SELECT m.kind_code, m.line_key, m.treatment, m.account_id, m.method_code, m.review_status, mm.label AS method_label, mm.confidence
         FROM statement_line_maps m JOIN mapping_methods mm ON mm.code = m.method_code WHERE m.entity_id = ?`, [upload.entity_id]),
      this.db.query('SELECT pattern FROM statement_total_patterns'),
      this.db.query(`SELECT a.id, LOWER(a.name) AS name, s.statement FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? AND a.is_active = 1`, [actor.tenantId]),
      this.db.query(`SELECT x.journal_id, x.period_end, j.status, j.number FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ? ORDER BY x.period_end`, [id]),
    ]);
    const kinds = await this.db.query('SELECT code, statement FROM statement_kinds');
    const statementOf = (kind: string) => kinds.find((k) => k.code === kind)?.statement ?? null;
    return {
      ...upload, expenses_negative: Boolean(upload.expenses_negative), validation: upload.validation ? JSON.parse(upload.validation) : null,
      columns: columns.map((c) => ({ ...c, period_end: c.period_end ? toIso(c.period_end) : null })),
      journals, approval_required: await this.approvalRequired(actor),
      lines: lines.map((l) => {
        const saved = maps.find((m) => m.kind_code === l.kind_code && m.line_key === l.line_key);
        let treatment = saved?.treatment ?? null;
        let accountId = saved?.account_id ?? null;
        if (!saved) {
          if (!statementOf(l.kind_code)) treatment = /net (increase|decrease|change) in cash/.test(l.line_key) ? 'NET_CASH_CHANGE' : 'IGNORE';
          else if (patterns.some((p) => l.line_key.startsWith(p.pattern))) treatment = 'IGNORE';
          else {
            const match = accounts.find((a) => a.name === l.line_key && (statementOf(l.kind_code) === 'TB' || a.statement === statementOf(l.kind_code)));
            if (match) { treatment = 'ACCOUNT'; accountId = match.id; }
          }
        }
        return {
          kind_code: l.kind_code, line_no: l.line_no, line_key: l.line_key, label: l.label, amounts: JSON.parse(l.amounts), treatment, account_id: accountId, remembered: Boolean(saved),
          movements: l.movements ? JSON.parse(l.movements) : null, source_type: l.source_type ?? null,
          method_code: saved?.method_code ?? null, method_label: saved?.method_label ?? null, confidence: saved?.confidence ?? null,
          review_status: saved?.review_status ?? null,
        };
      }),
    };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof UpdateBody>) {
    const upload = await this.editable(actor, id);
    if (input.frequencyCode && !(await this.db.query('SELECT code FROM statement_frequencies WHERE code = ?', [input.frequencyCode])).length) throw new UnprocessableEntityException('Unknown frequency.');
    const accountIds = [...new Set([...input.lines.flatMap((l) => (l.accountId ? [l.accountId] : [])), ...(input.retainedAccountId ? [input.retainedAccountId] : [])])];
    if (accountIds.length) {
      const found = await this.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND id IN (?)', [actor.tenantId, accountIds]);
      if (found.length !== accountIds.length) throw new UnprocessableEntityException('One or more accounts are not available.');
    }
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE statement_imports SET title = ?, frequency_code = ?, expenses_negative = ?, retained_account_id = ?, updated_at = ? WHERE id = ?',
        [input.title ?? upload.title, input.frequencyCode ?? upload.frequency_code, input.expensesNegative ?? upload.expenses_negative, input.retainedAccountId ?? upload.retained_account_id, timestamp(), id],
      );
      for (const c of input.columns) {
        const pEnd = c.periodEnd && toIso(c.periodEnd) ? toIso(c.periodEnd) : null;
        await tx.run('UPDATE statement_import_columns SET period_end = ? WHERE import_id = ? AND kind_code = ? AND column_no = ?', [pEnd, id, c.kindCode, c.columnNo]);
      }
      const review = await methodsNeedingReview(tx);
      for (const l of input.lines) {
        if (!l.treatment) {
          await clearMapping(tx, actor, { entityId: upload.entity_id, kindCode: l.kindCode, lineKey: l.lineKey, importId: id });
          continue;
        }
        if (l.treatment === 'ACCOUNT' && !l.accountId) throw new UnprocessableEntityException('Choose an account for each line mapped to an account.');
        // Saving the same choice again changes nothing; a different choice is the person's own (MANUAL) and approved.
        const [now] = await tx.query('SELECT treatment, account_id FROM statement_line_maps WHERE entity_id = ? AND kind_code = ? AND line_key = ?', [upload.entity_id, l.kindCode, l.lineKey]);
        const accountId = l.treatment === 'ACCOUNT' ? l.accountId! : null;
        if (now && now.treatment === l.treatment && (now.account_id ?? null) === accountId) continue;
        await saveMapping(tx, actor, { entityId: upload.entity_id, kindCode: l.kindCode, lineKey: l.lineKey, treatment: l.treatment, accountId, method: 'MANUAL', importId: id }, review);
        continue;
        await tx.run(
          `INSERT INTO statement_line_maps (entity_id, kind_code, line_key, treatment, account_id, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE treatment = VALUES(treatment), account_id = VALUES(account_id), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
          [upload.entity_id, l.kindCode, l.lineKey, l.treatment, l.treatment === 'ACCOUNT' ? l.accountId : null, actor.id, timestamp()],
        );
      }
      await audit(tx, actor, 'statements.mapping_saved', 'statement_import', id, { lines: input.lines.length, columns: input.columns.length });
    });
    return { ok: true };
  }

  /** Everything the journals would hold, without posting. Problems that block submission are listed rather than thrown. */
  async preview(actor: Actor, id: string) {
    const upload = await this.get(actor, id);
    const entity = await loadEntity(this.db, actor, upload.entity_id);
    const problems: string[] = [];
    let fiscalYearFix: Record<string, unknown> | null = null;
    const kinds = await this.db.query('SELECT code, label, statement FROM statement_kinds');
    if (!upload.lines.length) problems.push('Add at least one statement.');
    const accountRows = await this.db.query(
      `SELECT a.id, a.code, a.name, a.subtype, s.statement, s.normal_side, s.code = 'CASH' AS is_cash FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?`, [actor.tenantId],
    );
    const account = new Map(accountRows.map((a) => [a.id as string, a]));
    const values: { account_id: string; period_end: string; amount: string; debit_positive: boolean; balance?: string }[] = [];
    const cashChecks = new Map<string, number>();
    const cashStated: { period_end: string; stated: string }[] = [];
    for (const line of upload.lines) {
      const kind = kinds.find((k) => k.code === line.kind_code)!;
      const cols = upload.columns.filter((c: any) => c.kind_code === line.kind_code);
      if (!line.treatment) { problems.push(`${kind.label}: choose what "${line.label}" is.`); continue; }
      if (line.review_status === 'PENDING_REVIEW') { problems.push(`${kind.label}: confirm or change the suggested mapping of "${line.label}" (${line.method_label}).`); continue; }
      if (line.treatment === 'IGNORE') continue;
      if (line.treatment === 'NET_CASH_CHANGE') {
        line.amounts.forEach((amount: string | null, n: number) => {
          const end = cols.find((c: any) => c.column_no === n)?.period_end;
          if (amount !== null && end && !cashChecks.has(end)) { cashChecks.set(end, 1); cashStated.push({ period_end: end, stated: amount }); }
        });
        continue;
      }
      const target = account.get(line.account_id);
      if (!target) { problems.push(`${kind.label}: "${line.label}" points at an account that no longer exists.`); continue; }
      if (!kind.statement) { problems.push(`${kind.label}: "${line.label}" cannot post to an account; mark it ignored or as the net change in cash.`); continue; }
      if (kind.statement !== 'TB' && target.statement !== kind.statement) { problems.push(`${kind.label}: "${line.label}" is mapped to ${target.code} ${target.name}, which belongs on the other statement.`); continue; }
      line.amounts.forEach((amount: string | null, n: number) => {
        const end = cols.find((c: any) => c.column_no === n)?.period_end;
        if (amount === null) return;
        if (!end) return;
        // A trial balance gives an income or expense account's balance to date; what posts for the period is its movement
        // (the period's debits less credits) where the file states it, so profit is right whether or not the books close
        // it into retained earnings at the year end. The closing balance still counts in the check that debits equal credits.
        const movement = kind.statement === 'TB' && target.statement === 'PL' ? line.movements?.[n] ?? null : null;
        values.push({ account_id: target.id, period_end: end, amount: movement ?? amount, debit_positive: kind.statement === 'TB', ...(movement !== null ? { balance: amount } : {}) });
      });
    }
    for (const c of upload.columns) {
      const used = upload.lines.some((l: any) => l.kind_code === c.kind_code && l.amounts[c.column_no] !== null && l.treatment && l.treatment !== 'IGNORE');
      if (used && !c.period_end) problems.push(`${kinds.find((k) => k.code === c.kind_code)?.label}: give the period end of column "${c.heading}".`);
    }
    if (!upload.retained_account_id) problems.push('Choose the retained earnings account.');
    const [readMeaning, checkDefinitions] = await Promise.all([
      meaningReader(this.db),
      this.db.query('SELECT code, name, description, severity, is_implemented, resolution FROM statement_checks ORDER BY sort_order'),
    ]);
    // The statements' own lines read by what their wording means, for the validation checks. The engine keeps the first
    // line of each meaning for each period, which is the bottom line that statements put first, such as "Profit for the
    // year" before its attribution.
    const stated: { kind: string; meaning: string; period_end: string; amount: string; sign_rule: string }[] = [];
    for (const line of upload.lines) {
      const meaning = readMeaning(line.kind_code, line.line_key);
      if (!meaning) continue;
      line.amounts.forEach((amount: string | null, n: number) => {
        const end = upload.columns.find((c: any) => c.kind_code === line.kind_code && c.column_no === n)?.period_end;
        if (amount !== null && end) stated.push({ kind: line.kind_code, meaning: meaning.meaning, period_end: end, amount, sign_rule: meaning.sign_rule });
      });
    }
    // A period stated in two columns of one statement would be counted twice (V9).
    const duplicates: { statement: string; period_end: string; columns: string[] }[] = [];
    for (const kind of kinds) {
      const byEnd = new Map<string, any[]>();
      for (const c of upload.columns.filter((c: any) => c.kind_code === kind.code && c.period_end)) {
        const used = upload.lines.some((l: any) => l.kind_code === kind.code && l.amounts[c.column_no] !== null && l.treatment === 'ACCOUNT');
        if (used) byEnd.set(c.period_end, [...(byEnd.get(c.period_end) ?? []), c]);
      }
      for (const [end, cols] of byEnd) if (cols.length > 1) duplicates.push({ statement: kind.label, period_end: end, columns: cols.map((c) => c.heading) });
    }
    const ends = [...new Set(values.map((v) => v.period_end))].sort();
    const [frequency] = await this.db.query('SELECT months FROM statement_frequencies WHERE code = ?', [upload.frequency_code]);
    // Annual statements must end where the company's financial year ends (within a week, for 52/53-week years).
    // Otherwise year-to-date figures and day-based ratios (DSO, DIO, DPO) would cover the wrong months, silently.
    if (Number(frequency?.months) === 12) {
      const startMonth = Number(entity.fiscal_year_start_month);
      // A financial year ends on the last day of the month before it starts: Date.UTC(Y, startMonth - 1, 0).
      const misaligned = ends.filter((end) => {
        const y = Number(end.slice(0, 4));
        const at = Date.parse(`${end}T00:00:00Z`);
        return ![y, y + 1].some((Y) => Math.abs(at - Date.UTC(Y, startMonth - 1, 0)) <= 7 * 86_400_000);
      });
      if (misaligned.length) {
        const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, (startMonth + 10) % 12, 1)));
        problems.push(`These are annual statements for years ending ${misaligned.join(', ')}, but ${entity.name}'s financial year ends in ${month}. `
          + 'Year-to-date figures and day-based ratios would cover the wrong months. Change the company\'s financial year in its settings, or upload statements for its financial year.');
        // When every year ends in the same month, the year the statements follow is plain, and the screen can offer it.
        // A year ending in the first half of a month (a 52/53-week year) belongs to the month before.
        const endMonths = new Set(ends.map((end) => {
          const d = new Date(`${end}T00:00:00Z`);
          return d.getUTCDate() >= 15 ? d.getUTCMonth() : (d.getUTCMonth() + 11) % 12;
        }));
        if (endMonths.size === 1) {
          const suggested = ([...endMonths][0] + 1) % 12 + 1;
          const [{ closed }] = await this.db.query(`SELECT COUNT(*) AS closed FROM accounting_periods WHERE entity_id = ? AND status = 'CLOSED'`, [upload.entity_id]);
          const name = (m: number) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m - 1, 1)));
          fiscalYearFix = {
            entity_id: upload.entity_id, current_start_month: startMonth, suggested_start_month: suggested,
            label: `Make ${entity.name}'s financial year run ${name(suggested)} to ${name((suggested + 10) % 12 + 1)}`,
            allowed: !Number(closed),
            reason: Number(closed) ? 'The financial year cannot change while a period is closed. Reopen the closed periods first.' : null,
          };
        }
      }
    }
    const accountsUsed = [...new Set(values.map((v) => v.account_id))];
    const ledger: { account_id: string; period_end: string; debit_balance: string }[] = [];
    for (const end of ends) {
      if (!accountsUsed.length) break;
      const start = nextDay(addMonths(end, -Number(frequency.months)));
      const rows = await this.db.query(
        `SELECT l.account_id, s.statement, COALESCE(SUM(CASE WHEN s.statement = 'BS' OR j.journal_date >= ? THEN l.base_debit - l.base_credit ELSE 0 END), 0) AS balance
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id JOIN account_subtypes s ON s.code = a.subtype
         WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ? AND l.account_id IN (?) GROUP BY l.account_id, s.statement`,
        [start, upload.entity_id, end, accountsUsed],
      );
      for (const r of rows) ledger.push({ account_id: r.account_id, period_end: end, debit_balance: r.balance });
    }
    const plan = ends.length && upload.retained_account_id ? await this.calc.call('/v1/statements/import-plan', {
      period_ends: ends, values, ledger, retained_account_id: upload.retained_account_id, expenses_negative: upload.expenses_negative, minor_units: entity.minor_units,
      accounts: accountsUsed.map((a) => ({ account_id: a, statement: account.get(a)!.statement, normal_side: account.get(a)!.normal_side, is_cash: Boolean(account.get(a)!.is_cash) })),
      cash_checks: cashStated, stated, duplicates,
      // One period back by the upload's frequency, so opening figures are never compared across a missing year.
      previous_ends: previousEnds(ends, Number(frequency.months)),
    }) : { periods: [], nothing_to_post: true };
    const label = (id: string) => `${account.get(id)?.code} ${account.get(id)?.name}`;
    const definition = new Map(checkDefinitions.map((d) => [d.code, d]));
    // The engine names accounts by id in its notes; people read them by code and name.
    const named = (note: string | null) => note && accountsUsed.reduce((text: string, id: string) => text.split(id).join(label(id)), note);
    for (const p of plan.periods) for (const c of p.checks) c.note = named(c.note);
    // A critical check that fails stops the upload from posting, with the figures that failed.
    for (const p of plan.periods) {
      for (const c of p.checks.filter((c: any) => c.status === 'FAIL' && definition.get(c.code)?.severity === 'CRITICAL')) {
        const d = definition.get(c.code)!;
        problems.push(`${c.code} ${d.name} fails for ${p.period_end}: ${c.note ?? `expected ${c.expected}, found ${c.actual}, a difference of ${c.difference}`}. ${d.resolution ?? ''}`.trim());
      }
    }
    // What reading the file found: problems that stop posting (another currency, an account twice in a period), and
    // warnings a person should see but that do not stop it. Nothing is ever added to make a trial balance balance.
    const validation = upload.validation;
    for (const e of validation?.errors ?? []) problems.push(e);
    const warnings: string[] = [...(validation?.warnings ?? [])];
    const classifier = await accountClassifier(this.db);
    const abnormal: string[] = [];
    const misfiled: string[] = [];
    const kindDiffers: string[] = [];
    const subtypeLabel = new Map((await this.db.query('SELECT code, label FROM account_subtypes')).map((s: any) => [s.code as string, s.label as string]));
    for (const line of upload.lines.filter((l: any) => l.source_type)) {
      const classCode = classifier.classOf(line.source_type);
      const side = classifier.balanceSide(classCode);
      const n = line.amounts.map((a: string | null, i: number) => (a === null ? -1 : i)).filter((i: number) => i >= 0).pop();
      const last = n === undefined ? null : Number(line.amounts[n]);
      if (side && last !== null && ((side === 'DEBIT' && last < 0) || (side === 'CREDIT' && last > 0))) abnormal.push(`${line.label} (${line.source_type}, ${last < 0 ? 'credit' : 'debit'} balance)`);
      const target = line.treatment === 'ACCOUNT' ? account.get(line.account_id) : null;
      const allowed = classifier.subtypesOf(classCode);
      if (target && allowed && !allowed.has(target.subtype)) misfiled.push(`${line.label} is ${line.source_type} in the file but mapped to ${target.code} ${target.name}`);
      // The account is of the right class but its kind contradicts the wording (cost of goods sold kept as an operating
      // expense): the company's chart decides, but a person should know, since gross profit or EBITDA would move.
      const said = target && allowed?.has(target.subtype) ? classifier.classify(splitCode(line.label).name, line.source_type) : null;
      if (target && said?.phrase && said.subtype !== target.subtype) {
        kindDiffers.push(`${line.label} → ${target.code} ${target.name} is filed as ${subtypeLabel.get(target.subtype) ?? target.subtype}, but its name says ${subtypeLabel.get(said.subtype) ?? said.subtype}`);
      }
    }
    if (kindDiffers.length) warnings.push(`${kindDiffers.length} account(s) in the chart are of a different kind than their names suggest: ${kindDiffers.slice(0, 5).join('; ')}. Reclassify them under Chart of Accounts if that is wrong (only possible before anything posts to them).`);
    if (abnormal.length) warnings.push(`${abnormal.length} account(s) have a balance on the unusual side for their type at the latest period: ${abnormal.slice(0, 5).join('; ')}.`);
    if (misfiled.length) warnings.push(`${misfiled.length} line(s) are mapped to an account of another class than the file states: ${misfiled.slice(0, 5).join('; ')}.`);
    const dated = upload.columns.filter((c: any) => c.period_end).map((c: any) => c.period_end).sort();
    const summary = {
      file: upload.source_file ?? null, sheet: validation?.sheet ?? null,
      lines: upload.lines.length,
      mapped: upload.lines.filter((l: any) => l.treatment === 'ACCOUNT' && l.review_status !== 'PENDING_REVIEW').length,
      ignored: upload.lines.filter((l: any) => l.treatment && l.treatment !== 'ACCOUNT' && l.review_status !== 'PENDING_REVIEW').length,
      to_review: upload.lines.filter((l: any) => l.review_status === 'PENDING_REVIEW').length,
      unmapped: upload.lines.filter((l: any) => !l.treatment).length,
      periods: new Set(dated).size, undated: upload.columns.length - dated.length, first_period: dated[0] ?? null, last_period: dated[dated.length - 1] ?? null,
      frequency: upload.frequency_code, currency: validation?.currency ?? entity.functional_currency,
      latest: validation?.periods?.length ? validation.periods[validation.periods.length - 1] : null,
      balanced_periods: validation?.periods ? validation.periods.filter((p: any) => p.balanced).length : null,
    };
    return {
      problems, warnings, summary, validation, fiscal_year_fix: fiscalYearFix, currency: entity.functional_currency, nothing_to_post: plan.nothing_to_post,
      checks: checkDefinitions.map((d) => ({ ...d, is_implemented: Boolean(d.is_implemented) })),
      periods: plan.periods.map((p: any) => ({ ...p, lines: p.lines.map((l: any) => ({ ...l, account: label(l.account_id) })) })),
    };
  }

  /** Each period becomes one journal for approval, so the normal maker-checker rule applies to uploaded figures too. */
  async submit(actor: Actor, id: string, forApproval = true) {
    const upload = await this.editable(actor, id);
    const linked = await this.db.query(`SELECT j.id, j.status FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ?`, [id]);
    if (linked.some((j) => j.status === 'PENDING_APPROVAL')) throw new ConflictException('Some journals from the last submission are still waiting for approval. Approve or reject them first.');
    // An earlier attempt that stopped part way left drafts: they never reached the ledger, so they are discarded and the
    // plan, which compares with what the ledger holds, posts only what is still missing.
    const drafts = linked.filter((j) => j.status === 'DRAFT');
    if (drafts.length) {
      await this.db.tx(async (tx) => {
        for (const j of drafts) {
          await tx.run('DELETE FROM statement_import_journals WHERE journal_id = ?', [j.id]);
          await this.journals.discard(tx, actor, j.id);
        }
        await audit(tx, actor, 'statements.retry_discarded_drafts', 'statement_import', id, { journals: drafts.length });
      });
    }
    const plan = await this.preview(actor, id);
    if (plan.problems.length) throw new UnprocessableEntityException(plan.problems[0]);
    if (plan.nothing_to_post) throw new ConflictException('The ledger already holds these figures, so there is nothing to post.');
    const entity = await loadEntity(this.db, actor, upload.entity_id);
    for (const period of plan.periods.filter((p: any) => p.lines.length)) {
      const [found] = await this.db.query('SELECT status FROM accounting_periods WHERE entity_id = ? AND start_date <= ? AND end_date >= ?', [upload.entity_id, period.period_end, period.period_end]);
      if (!found) {
        await generatePeriods(this.db, actor.tenantId, upload.entity_id, fiscalYearStartFor(new Date(`${period.period_end}T00:00:00Z`), entity.fiscal_year_start_month), entity.fiscal_year_start_month);
      } else if (found.status !== 'OPEN') {
        throw new ConflictException(`The period holding ${period.period_end} is closed. Reopen it under Financial Close first.`);
      }
    }
    const created: string[] = [];
    for (const period of plan.periods.filter((p: any) => p.lines.length)) {
      const journal = await this.journals.create(actor, JournalBody.parse({
        entityId: upload.entity_id, journalDate: period.period_end, reference: 'STATEMENTS', narration: `Uploaded statements: ${upload.title}, period ended ${period.period_end}`.slice(0, 500),
        lines: period.lines.map((l: any) => ({ accountId: l.account_id, currency: entity.functional_currency, ...(Number(l.debit) ? { debit: l.debit } : { credit: l.credit }) })),
      }), SOURCE);
      await this.db.run('INSERT INTO statement_import_journals (import_id, journal_id, period_end) VALUES (?, ?, ?)', [id, journal.id, period.period_end]);
      if (forApproval) await this.journals.submit(actor, journal.id);
      created.push(journal.id);
    }
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE statement_imports SET status = 'SUBMITTED', updated_at = ? WHERE id = ?`, [timestamp(), id]);
      await audit(tx, actor, forApproval ? 'statements.submitted' : 'statements.analysed', 'statement_import', id, { journals: created.length });
    });
    return { journals: created };
  }

  /**
   * Analyse: saves nothing new, checks the mapping, and posts the figures. Where the organisation asks for approval of uploads,
   * this is the same as sending for approval; otherwise the journals post straight away and every report reads them.
   */
  async analyse(actor: Actor, id: string): Promise<any> {
    const loaded = await this.load(actor, id);
    // Sent for approval earlier, but the organisation no longer asks for it. Its journals were planned against the ledger as it
    // was then, and other figures may have posted since, so they are withdrawn and the upload is planned again below.
    if (loaded.status === 'SUBMITTED' && !(await this.approvalRequired(actor))) {
      const waiting = await this.db.query(
        `SELECT j.id FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ? AND j.status IN ('DRAFT','PENDING_APPROVAL')`, [id],
      );
      await this.db.tx(async (tx) => {
        for (const j of waiting) {
          await tx.run(`UPDATE journals SET status = 'DRAFT', submitted_by = NULL, updated_at = ? WHERE id = ? AND status = 'PENDING_APPROVAL'`, [timestamp(), j.id]);
          await tx.run('DELETE FROM statement_import_journals WHERE journal_id = ?', [j.id]);
          await this.journals.discard(tx, actor, j.id);
        }
        await tx.run(`UPDATE statement_imports SET status = 'DRAFT', updated_at = ? WHERE id = ?`, [timestamp(), id]);
        await audit(tx, actor, 'statements.withdrawn_to_analyse', 'statement_import', id, { journals: waiting.length });
      });
      return this.analyse(actor, id);
    }
    // Analysing again after posting just shows the results; the figures are already in the ledger.
    if (loaded.status === 'POSTED' || loaded.status === 'SUBMITTED') {
      const ends = (await this.db.query('SELECT period_end FROM statement_import_journals WHERE import_id = ? ORDER BY period_end', [id])).map((r) => String(r.period_end instanceof Date ? r.period_end.toISOString().slice(0, 10) : r.period_end).slice(0, 10));
      return { status: loaded.status, posted: 0, period_ends: ends, approval_required: loaded.status === 'SUBMITTED', already_held: loaded.status === 'POSTED' };
    }
    const upload = await this.editable(actor, id);
    const plan = await this.preview(actor, id);
    if (plan.problems.length) throw new UnprocessableEntityException({ message: plan.problems[0], problems: plan.problems });
    const ends = plan.periods.map((p: any) => p.period_end);
    if (plan.nothing_to_post) return { status: upload.status, posted: 0, period_ends: ends, approval_required: false, already_held: true };
    if (await this.approvalRequired(actor)) {
      await this.submit(actor, id);
      return { status: 'SUBMITTED', posted: 0, period_ends: ends, approval_required: true };
    }
    const { journals } = await this.submit(actor, id, false);
    for (const journalId of journals) await this.journals.postWithoutApproval(actor, journalId, 'Uploaded statements; the organisation does not require approval of uploads');
    await this.triggerFormulaRecalculation(actor, upload.entity_id, id);
    return { status: 'POSTED', posted: journals.length, period_ends: ends, approval_required: false };
  }

  private async approvalRequired(actor: Actor) {
    const [row] = await this.db.query('SELECT upload_approval_required FROM organisation_settings WHERE tenant_id = ?', [actor.tenantId]);
    return Boolean(row?.upload_approval_required);
  }

  /** Approves and posts every journal of the upload in date order, as the person approving. */
  async approve(actor: Actor, id: string) {
    const upload = await this.load(actor, id);
    if (upload.status !== 'SUBMITTED') throw new ConflictException('Only a submitted upload can be approved.');
    if (!holdsIn(actor, 'journal.post', upload.entity_id)) throw new ForbiddenException('Approving an upload also posts it, which needs the journal.post permission.');
    const rows = await this.db.query(`SELECT j.id, j.status FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ? ORDER BY x.period_end`, [id]);
    for (const row of rows) {
      if (row.status === 'PENDING_APPROVAL') await this.journals.approve(actor, row.id);
      if (row.status !== 'POSTED') await this.journals.post(actor, row.id);
    }
    await this.triggerFormulaRecalculation(actor, upload.entity_id, id);
    return this.get(actor, id);
  }

  async reject(actor: Actor, id: string, reason: string) {
    const upload = await this.load(actor, id);
    if (upload.status !== 'SUBMITTED') throw new ConflictException('Only a submitted upload can be rejected.');
    const rows = await this.db.query(`SELECT j.id FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ? AND j.status = 'PENDING_APPROVAL'`, [id]);
    for (const row of rows) await this.journals.reject(actor, row.id, reason);
    return { ok: true };
  }

  private async importOf(tx: Queryable, journalId: string) {
    const [row] = await tx.query('SELECT import_id FROM statement_import_journals WHERE journal_id = ?', [journalId]);
    return row?.import_id as string | undefined;
  }

  async onPosted(tx: Queryable, _actor: Actor, journal: any) {
    const id = await this.importOf(tx, journal.id);
    if (!id) return;
    const [open] = await tx.query(`SELECT COUNT(*) AS n FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ? AND j.status <> 'POSTED' AND j.id <> ?`, [id, journal.id]);
    if (!Number(open.n)) await tx.run(`UPDATE statement_imports SET status = 'POSTED', updated_at = ? WHERE id = ?`, [timestamp(), id]);
  }

  /** A rejected period sends the whole upload back for correction; the rejected journal is discarded so it blocks nothing. */
  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const id = await this.importOf(tx, journal.id);
    if (!id) return;
    await tx.run('DELETE FROM statement_import_journals WHERE journal_id = ?', [journal.id]);
    await tx.run(`UPDATE statement_imports SET status = 'REJECTED', updated_at = ? WHERE id = ?`, [timestamp(), id]);
    await this.journals.discard(tx, actor, journal.id);
  }

  /** Clears all statements and columns in a draft upload to allow a fresh start. */
  async clear(actor: Actor, id: string) {
    await this.editable(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM statement_import_columns WHERE import_id = ?', [id]);
      await tx.run('DELETE FROM statement_import_lines WHERE import_id = ?', [id]);
      await tx.run('UPDATE statement_imports SET updated_at = ? WHERE id = ?', [timestamp(), id]);
      await audit(tx, actor, 'statements.cleared', 'statement_import', id);
    });
    return this.get(actor, id);
  }

  /** Deletes a specific column from an upload draft and cleans up lines that have no other amounts. */
  async deleteColumn(actor: Actor, id: string, kindCode: string, columnNo: number) {
    await this.editable(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM statement_import_columns WHERE import_id = ? AND kind_code = ? AND column_no = ?', [id, kindCode, columnNo]);
      const remaining = await tx.query('SELECT column_no FROM statement_import_columns WHERE import_id = ? AND kind_code = ? ORDER BY column_no', [id, kindCode]);
      for (let i = 0; i < remaining.length; i++) {
        await tx.run('UPDATE statement_import_columns SET column_no = ? WHERE import_id = ? AND kind_code = ? AND column_no = ?', [i, id, kindCode, remaining[i].column_no]);
      }
      const lines = await tx.query('SELECT line_no, amounts FROM statement_import_lines WHERE import_id = ? AND kind_code = ?', [id, kindCode]);
      for (const l of lines) {
        const amounts: (string | null)[] = JSON.parse(l.amounts);
        amounts.splice(columnNo, 1);
        if (amounts.every((a) => a === null) || amounts.length === 0) {
          await tx.run('DELETE FROM statement_import_lines WHERE import_id = ? AND kind_code = ? AND line_no = ?', [id, kindCode, l.line_no]);
        } else {
          await tx.run('UPDATE statement_import_lines SET amounts = ? WHERE import_id = ? AND kind_code = ? AND line_no = ?', [JSON.stringify(amounts), id, kindCode, l.line_no]);
        }
      }
      await tx.run('UPDATE statement_imports SET updated_at = ? WHERE id = ?', [timestamp(), id]);
      await audit(tx, actor, 'statements.column_deleted', 'statement_import', id, { kindCode, columnNo });
    });
    return this.get(actor, id);
  }

  /**
   * Complete 1-click enterprise onboarding from a financial workbook.
   * Creates the legal entity (extracting profile if present), generates fiscal periods,
   * creates the import, ingests all sheets & subledgers, maps accounts, posts journals,
   * and triggers full valuation & compliance intelligence synthesis.
   */
  async onboardFromFile(actor: Actor, input: z.infer<typeof OnboardBody>) {
    let sheets: { name: string; rows: string[][]; hidden?: boolean }[];
    if (/\.pdf$/i.test(input.fileName)) {
      if (input.encoding !== 'base64') throw new UnprocessableEntityException('Send a PDF as base64.');
      sheets = [{ name: input.fileName.replace(/\.pdf$/i, ''), rows: (await this.calc.call('/v1/documents/pdf-table', { content: input.content })).rows, hidden: false }];
    } else {
      try {
        sheets = readSheets(input.fileName, input.content, input.encoding);
      } catch (error) {
        throw new UnprocessableEntityException((error as Error).message);
      }
    }

    // Inspect Company_Profile sheet if present
    const profileSheet = sheets.find((s) => /company[_\s]*profile/i.test(s.name));
    let prof: any = null;
    if (profileSheet && profileSheet.rows.length > 1) {
      const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const h = profileSheet.rows[0].map(norm);
      const r = profileSheet.rows[1];
      const getCol = (key: string) => {
        const idx = h.findIndex((c) => c.includes(key));
        return idx >= 0 ? (r[idx] ?? '').trim() : null;
      };
      prof = {
        name: getCol('legal name') ?? getCol('company name') ?? getCol('name'),
        currency: getCol('functional currency') ?? getCol('currency'),
        framework: getCol('accounting framework') ?? getCol('framework'),
        fiscalStart: getCol('fiscal year start') ?? getCol('start'),
        country: getCol('country code') ?? getCol('country'),
        industry: getCol('industry'),
      };
    }

    const companyName = input.entityName?.trim() || prof?.name || input.fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    // Country, currency, standard and fiscal year come from the person's choice, else the file's Company_Profile sheet.
    // Nothing is assumed: a company whose currency nobody stated is refused, never booked in INR by default.
    const missing: string[] = [];
    const jurisdictionText = (input.jurisdictionCode || prof?.country || '').trim();
    const [jurisdiction] = jurisdictionText
      ? await this.db.query('SELECT code FROM jurisdictions WHERE code = ? OR LOWER(name) = LOWER(?) LIMIT 1', [jurisdictionText.slice(0, 2).toUpperCase(), jurisdictionText])
      : [];
    if (!jurisdiction) missing.push(jurisdictionText ? `country "${jurisdictionText}" is not one the platform knows` : 'country');
    const currencyText = (input.functionalCurrency || prof?.currency || '').trim().slice(0, 3).toUpperCase();
    const [currency] = currencyText ? await this.db.query('SELECT code FROM currencies WHERE code = ?', [currencyText]) : [];
    if (!currency) missing.push(currencyText ? `currency "${currencyText}" is not an ISO 4217 code the platform knows` : 'functional currency');
    const standardText = (input.standardCode || prof?.framework || '').trim();
    const [standard] = standardText
      ? await this.db.query(
        `SELECT code FROM accounting_standards WHERE code = ? OR LOWER(name) = LOWER(?) OR LOWER(?) LIKE CONCAT('%', LOWER(name), '%') OR LOWER(REPLACE(?, ' ', '_')) = LOWER(code)
         ORDER BY code = ? DESC, LENGTH(name) DESC LIMIT 1`, [standardText.toUpperCase(), standardText, standardText, standardText, standardText.toUpperCase()],
      )
      : [];
    if (!standard) missing.push(standardText ? `accounting standard "${standardText}" is not one the platform knows` : 'accounting standard');
    let fiscalYearStartMonth = input.fiscalYearStartMonth ?? null;
    if (!fiscalYearStartMonth && prof?.fiscalStart) {
      const month = String(prof.fiscalStart).match(/^\d{4}-(\d{2})-\d{2}$/) ?? String(prof.fiscalStart).match(/^(\d{1,2})$/);
      if (month && Number(month[1]) >= 1 && Number(month[1]) <= 12) fiscalYearStartMonth = Number(month[1]);
    }
    if (!fiscalYearStartMonth) missing.push('month the fiscal year starts');
    if (missing.length) {
      throw new UnprocessableEntityException({ message: `Choose the company's ${missing.join(', ')}. The file does not state it, and none is assumed.`, missing });
    }
    const jurisdictionCode = jurisdiction.code as string;
    const functionalCurrency = currency.code as string;
    const standardCode = standard.code as string;

    let entityId: string;
    const [existing] = await this.db.query(
      'SELECT id FROM legal_entities WHERE tenant_id = ? AND LOWER(name) = ? LIMIT 1',
      [actor.tenantId, companyName.toLowerCase()],
    );

    if (existing) {
      entityId = existing.id;
    } else {
      entityId = crypto.randomUUID();
      await this.db.run(
        `INSERT INTO legal_entities (id, tenant_id, name, jurisdiction_code, functional_currency, fiscal_year_start_month, standard_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [entityId, actor.tenantId, companyName, jurisdictionCode, functionalCurrency, fiscalYearStartMonth, standardCode, timestamp()],
      );
      const nowYear = new Date().getUTCFullYear();
      for (let y = nowYear - 2; y <= nowYear + 2; y++) {
        await generatePeriods(this.db, actor.tenantId, entityId, y, fiscalYearStartMonth!);
      }
      if (actor.entityIds) {
        await this.db.run('INSERT IGNORE INTO user_entities (user_id, entity_id) VALUES (?, ?)', [actor.id, entityId]);
      }
      await audit(this.db, actor, 'entity.created', 'entity', entityId, { name: companyName, functionalCurrency, standardCode, jurisdictionCode });
    }

    // Create statement import
    const upload = await this.create(actor, {
      entityId,
      title: `${companyName} Complete Financial Records`,
      frequencyCode: 'ANNUAL',
      expensesNegative: false,
    });

    // Ingest the file into the upload
    const fileResult = await this.addFile(actor, upload.id, {
      kindCode: AUTO,
      fileName: input.fileName,
      content: input.content,
      encoding: input.encoding,
    });

    // Auto map accounts. Uncertain matches wait for a person: the upload is left for review instead of posting.
    const mapping = await autoMap(this.db, actor, { id: upload.id, entity_id: entityId }, TRIAL_BALANCE);
    const toReview = mapping.to_review + (fileResult.auto_map?.to_review ?? 0);
    if (toReview) {
      return { success: true, entityId, entityName: companyName, uploadId: upload.id, fileResult, needs_review: toReview, analyseResult: null };
    }

    // Analyse and Post
    const analyseResult = await this.analyse(actor, upload.id);

    return {
      success: true,
      entityId,
      entityName: companyName,
      uploadId: upload.id,
      fileResult,
      analyseResult,
    };
  }
}

const ReasonBody = z.object({ reason: z.string().trim().min(1).max(500) });
const ConfirmBody = z.object({ lines: z.array(z.object({ kindCode: z.string().min(1).max(16), lineKey: z.string().min(1).max(160) })).max(5000).optional() });

@Controller('statement-imports')
export class StatementsController {
  constructor(@Inject(StatementsService) private s: StatementsService) {}

  @Post('onboard') @HttpCode(200) @RequirePermission('statements.import') onboard(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.onboardFromFile(a, parse(OnboardBody, b)); }

  @Get('options') @RequirePermission('statements.import') options(@CurrentActor() a: Actor) { return this.s.options(a); }
  @Get() @RequirePermission('ledger.read') list(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.s.list(a, e); }
  @Post() @RequirePermission('statements.import') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.create(a, parse(CreateBody, b)); }
  @Get(':id') @RequirePermission('ledger.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.get(a, id); }
  @Patch(':id') @RequirePermission('statements.import') update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.update(a, id, parse(UpdateBody, b)); }
  @Post(':id/files') @RequirePermission('statements.import') file(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.addFile(a, id, parse(FileBody, b)); }
  @Get(':id/preview') @RequirePermission('ledger.read') preview(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.preview(a, id); }
  @Post(':id/analyse') @HttpCode(200) @RequirePermission('statements.import') analyse(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.analyse(a, id); }
  @Post(':id/confirm-mappings') @HttpCode(200) @RequirePermission('statements.import') confirm(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.confirmSuggestions(a, id, parse(ConfirmBody, b ?? {})); }
  @Post(':id/auto-map') @HttpCode(200) @RequirePermission('statements.import') remap(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.remap(a, id); }
  @Post(':id/clear') @HttpCode(200) @RequirePermission('statements.import') clear(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.clear(a, id); }
  @Delete(':id/columns/:kindCode/:columnNo') @HttpCode(200) @RequirePermission('statements.import') deleteColumn(@CurrentActor() a: Actor, @Param('id') id: string, @Param('kindCode') kindCode: string, @Param('columnNo') columnNo: string) { return this.s.deleteColumn(a, id, kindCode, Number(columnNo)); }
  @Post(':id/submit') @HttpCode(200) @RequirePermission('statements.import') submit(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.submit(a, id); }
  @Post(':id/approve') @HttpCode(200) @RequirePermission('journal.approve') approve(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.approve(a, id); }
  @Post(':id/reject') @HttpCode(200) @RequirePermission('journal.approve') reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.reject(a, id, parse(ReasonBody, b).reason); }
}

/** Every company the person can reach, with what a practice needs at a glance: how its books arrive and how current they are. */
@Controller('clients')
export class ClientsController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  async list(@CurrentActor() actor: Actor) {
    const rows = await this.db.query(
      `SELECT e.id, e.name, e.legal_name, e.registration_number, e.jurisdiction_code, j.name AS jurisdiction, e.functional_currency,
         e.fiscal_year_start_month, e.standard_code, s.name AS standard, e.company_type_code, t.label AS company_type, e.industry_code, i.label AS industry,
         e.status_code, st.label AS status_label, st.is_default_listed, st.allows_postings, e.legal_hold, e.created_at, e.time_zone,
         (SELECT MAX(x.journal_date) FROM journals x WHERE x.entity_id = e.id AND x.status = 'POSTED') AS last_posting,
         (SELECT COUNT(*) FROM journals x WHERE x.entity_id = e.id AND x.status = 'POSTED' AND x.source = 'STATEMENT_IMPORT') AS uploaded_periods,
         (SELECT COUNT(*) FROM journals x WHERE x.entity_id = e.id AND x.status = 'POSTED' AND x.source <> 'STATEMENT_IMPORT') AS booked_journals,
         (SELECT COUNT(*) FROM journals x WHERE x.entity_id = e.id AND x.status = 'PENDING_APPROVAL') AS awaiting_approval,
         (SELECT COUNT(*) FROM journal_lines l JOIN journals x ON x.id = l.journal_id WHERE x.entity_id = e.id AND x.status = 'POSTED') AS posted_lines,
         (SELECT COUNT(*) FROM tasks k JOIN task_statuses ks ON ks.code = k.status_code WHERE k.entity_id = e.id AND ks.is_closed = 0) AS open_tasks,
         (SELECT i2.status FROM statement_imports i2 WHERE i2.entity_id = e.id ORDER BY i2.created_at DESC LIMIT 1) AS last_upload_status,
         (SELECT p.name FROM accounting_periods p WHERE p.entity_id = e.id AND p.status = 'OPEN' ORDER BY p.start_date LIMIT 1) AS earliest_open_period,
         (SELECT p.name FROM accounting_periods p JOIN journals x ON x.period_id = p.id AND x.status = 'POSTED' WHERE p.entity_id = e.id ORDER BY p.start_date DESC LIMIT 1) AS latest_period_with_data,
         (SELECT MAX(x.updated_at) FROM journals x WHERE x.entity_id = e.id) AS last_activity
       FROM legal_entities e JOIN jurisdictions j ON j.code = e.jurisdiction_code JOIN accounting_standards s ON s.code = e.standard_code
       JOIN company_statuses st ON st.code = e.status_code
       LEFT JOIN company_types t ON t.code = e.company_type_code LEFT JOIN industries i ON i.code = e.industry_code
       WHERE e.tenant_id = ? ORDER BY e.name`, [actor.tenantId],
    );
    // Who can open each company: everyone with access to all companies, and those given this one.
    const [everywhere, given] = await Promise.all([
      this.db.query('SELECT id, name FROM users WHERE tenant_id = ? AND is_active = 1 AND all_entities = 1', [actor.tenantId]),
      this.db.query(
        `SELECT DISTINCT u.id, u.name, x.entity_id FROM users u
         JOIN (SELECT user_id, entity_id FROM user_entities UNION SELECT user_id, entity_id FROM user_entity_roles) x ON x.user_id = u.id
         WHERE u.tenant_id = ? AND u.is_active = 1 AND u.all_entities = 0`, [actor.tenantId],
      ),
    ]);
    return rows.filter((r) => canAccessEntity(actor, r.id)).map((r) => {
      const team = [...everywhere, ...given.filter((g) => g.entity_id === r.id)].map((u) => ({ id: u.id, name: u.name }));
      return {
        ...r,
        uploaded_periods: Number(r.uploaded_periods), booked_journals: Number(r.booked_journals), awaiting_approval: Number(r.awaiting_approval),
        posted_lines: Number(r.posted_lines), open_tasks: Number(r.open_tasks), legal_hold: Boolean(r.legal_hold),
        is_default_listed: Boolean(r.is_default_listed), allows_postings: Boolean(r.allows_postings),
        team_size: team.length, team,
        source: Number(r.uploaded_periods) && !Number(r.booked_journals) ? 'UPLOADED' : Number(r.booked_journals) && !Number(r.uploaded_periods) ? 'BOOKKEEPING' : Number(r.uploaded_periods) ? 'BOTH' : 'NONE',
      };
    });
  }
}
