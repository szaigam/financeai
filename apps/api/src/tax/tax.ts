import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../db/db.js';
import { parse, providerNotConfigured } from '../http.js';
import { audit, controlAccount, loadEntity } from '../ledger/entities.js';
import { isoDate, JournalBody, type JournalHooks, JournalsService } from '../ledger/journals.service.js';
import { fillForm } from './form-engine.js';

const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Use a percentage with up to 4 decimals');
const CodeBody = z.object({
  jurisdictionCode: z.string().length(2),
  taxType: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(96),
  authority: z.string().min(1).max(96),
});
const RateBody = z.object({ rate: percent, effectiveFrom: isoDate, note: z.string().max(255).optional().nullable() });
const RegistrationBody = z.object({
  entityId: z.string().min(1),
  taxType: z.string().min(1),
  jurisdictionCode: z.string().length(2),
  registrationNumber: z.string().min(1).max(64),
  filingFrequency: z.string().min(1),
  dueDays: z.coerce.number().int().min(0).max(366).default(30),
  effectiveFrom: isoDate,
});
const PreviewQuery = z.object({ entityId: z.string().min(1), taxType: z.string().min(1), to: isoDate });
const ReturnBody = z.object({
  entityId: z.string().min(1), taxType: z.string().min(1), periodFrom: isoDate, periodTo: isoDate,
  filingDate: isoDate.optional(), reference: z.string().max(64).optional().nullable(),
  // The statutory form to fill, when one is published for the entity's jurisdiction and this tax type.
  formCode: z.string().min(1).max(32).optional(),
});
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const endOfMonths = (start: string, months: number) => {
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 0)).toISOString().slice(0, 10);
};

@Injectable()
export class TaxService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  async codes(actor: Actor) {
    const [codes, rates] = await Promise.all([
      this.db.query('SELECT id, jurisdiction_code, tax_type, code, name, authority, pack_code, is_active FROM tax_codes WHERE tenant_id = ? ORDER BY jurisdiction_code, code', [actor.tenantId]),
      this.db.query(
        `SELECT r.id, r.tax_code_id, r.rate, r.effective_from, r.effective_to, r.status, r.note, r.prepared_by, u.name AS prepared_by_name, a.name AS approved_by_name
         FROM tax_rates r JOIN users u ON u.id = r.prepared_by LEFT JOIN users a ON a.id = r.approved_by
         WHERE r.tenant_id = ? ORDER BY r.effective_from DESC`,
        [actor.tenantId],
      ),
    ]);
    return codes.map((c) => ({ ...c, rates: rates.filter((r) => r.tax_code_id === c.id) }));
  }

  private async insertCode(tx: Queryable, actor: Actor, input: z.infer<typeof CodeBody>, packCode: string | null) {
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO tax_codes (id, tenant_id, jurisdiction_code, tax_type, code, name, authority, pack_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.tenantId, input.jurisdictionCode, input.taxType, input.code, input.name, input.authority, packCode, timestamp()],
    );
    return id;
  }

  private async insertRate(tx: Queryable, actor: Actor, codeId: string, rate: string, from: string, note: string | null) {
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO tax_rates (id, tenant_id, tax_code_id, rate, effective_from, note, prepared_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.tenantId, codeId, rate, from, note, actor.id, timestamp()],
    );
    return id;
  }

  async createCode(actor: Actor, input: z.infer<typeof CodeBody>) {
    const [taken] = await this.db.query('SELECT id FROM tax_codes WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const [known] = await this.db.query(
      'SELECT 1 AS ok FROM tax_types t JOIN jurisdictions j ON j.code = ? WHERE t.code = ?', [input.jurisdictionCode, input.taxType],
    );
    if (!known) throw new UnprocessableEntityException('Unknown tax type or jurisdiction.');
    const id = await this.db.tx(async (tx) => {
      const codeId = await this.insertCode(tx, actor, input, null);
      await audit(tx, actor, 'tax.code_created', 'tax_code', codeId, input);
      return codeId;
    });
    return { id };
  }

  async addRate(actor: Actor, codeId: string, input: z.infer<typeof RateBody>) {
    const [code] = await this.db.query('SELECT id FROM tax_codes WHERE id = ? AND tenant_id = ?', [codeId, actor.tenantId]);
    if (!code) throw new NotFoundException('Tax code not found.');
    const [taken] = await this.db.query('SELECT id FROM tax_rates WHERE tax_code_id = ? AND effective_from = ?', [codeId, input.effectiveFrom]);
    if (taken) throw new ConflictException('A rate already exists for that date.');
    const id = await this.db.tx(async (tx) => {
      const rateId = await this.insertRate(tx, actor, codeId, input.rate, input.effectiveFrom, input.note ?? null);
      await audit(tx, actor, 'tax.rate_drafted', 'tax_rate', rateId, input);
      return rateId;
    });
    return { id };
  }

  private async loadRate(actor: Actor, id: string) {
    const [rate] = await this.db.query('SELECT * FROM tax_rates WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!rate) throw new NotFoundException('Tax rate not found.');
    return rate;
  }

  /** Approving a new rate ends the one before it, so exactly one rate applies on any date. */
  async approveRate(actor: Actor, id: string) {
    const rate = await this.loadRate(actor, id);
    if (rate.status !== 'DRAFT') throw new ConflictException('This rate is already approved.');
    if (rate.prepared_by === actor.id) throw new ForbiddenException('Maker-checker: the preparer cannot approve their own rate.');
    await this.db.tx(async (tx) => {
      const [later] = await tx.query(
        `SELECT MIN(effective_from) AS next_from FROM tax_rates WHERE tax_code_id = ? AND status = 'APPROVED' AND effective_from > ?`,
        [rate.tax_code_id, rate.effective_from],
      );
      await tx.run(
        `UPDATE tax_rates SET effective_to = ? WHERE tax_code_id = ? AND status = 'APPROVED' AND effective_from < ?
         AND (effective_to IS NULL OR effective_to >= ?)`,
        [dayBefore(rate.effective_from), rate.tax_code_id, rate.effective_from, rate.effective_from],
      );
      await tx.run(
        `UPDATE tax_rates SET status = 'APPROVED', approved_by = ?, approved_at = ?, effective_to = ? WHERE id = ? AND status = 'DRAFT'`,
        [actor.id, timestamp(), later.next_from ? dayBefore(later.next_from) : null, id],
      );
      await audit(tx, actor, 'tax.rate_approved', 'tax_rate', id, { rate: rate.rate, from: rate.effective_from });
    });
    return { ok: true };
  }

  async deleteRate(actor: Actor, id: string) {
    const rate = await this.loadRate(actor, id);
    if (rate.status !== 'DRAFT') throw new ConflictException('An approved rate cannot be deleted; add a new rate instead.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM tax_rates WHERE id = ?', [id]);
      await audit(tx, actor, 'tax.rate_deleted', 'tax_rate', id, { rate: rate.rate });
    });
    return { ok: true };
  }

  async packs(actor: Actor) {
    const [packs, rates, installed] = await Promise.all([
      this.db.query(`SELECT p.*, j.name AS jurisdiction_name FROM tax_packs p JOIN jurisdictions j ON j.code = p.jurisdiction_code ORDER BY j.name`),
      this.db.query('SELECT pack_code, code, name, rate, effective_from FROM tax_pack_rates ORDER BY pack_code, rate DESC'),
      this.db.query('SELECT DISTINCT pack_code FROM tax_codes WHERE tenant_id = ? AND pack_code IS NOT NULL', [actor.tenantId]),
    ]);
    const done = new Set(installed.map((i) => i.pack_code));
    return packs.map((p) => ({ ...p, installed: done.has(p.pack_code), rates: rates.filter((r) => r.pack_code === p.pack_code) }));
  }

  /** Creates tax codes with draft rates. Nothing is usable until a second person approves each rate. */
  async installPack(actor: Actor, packCode: string) {
    const [pack] = await this.db.query('SELECT * FROM tax_packs WHERE pack_code = ?', [packCode]);
    if (!pack) throw new NotFoundException('Tax pack not found.');
    const rates = await this.db.query('SELECT * FROM tax_pack_rates WHERE pack_code = ?', [packCode]);
    const existing = await this.db.query('SELECT code FROM tax_codes WHERE tenant_id = ?', [actor.tenantId]);
    const taken = new Set(existing.map((c) => c.code));
    const missing = rates.filter((r) => !taken.has(r.code));
    await this.db.tx(async (tx) => {
      for (const r of missing) {
        const id = await this.insertCode(tx, actor, {
          jurisdictionCode: pack.jurisdiction_code, taxType: pack.tax_type, code: r.code, name: `${pack.name}: ${r.name}`, authority: pack.authority,
        }, packCode);
        await this.insertRate(tx, actor, id, r.rate, r.effective_from, pack.source_note);
      }
      await audit(tx, actor, 'tax.pack_installed', 'tax_pack', packCode, { created: missing.length });
    });
    return { created: missing.length };
  }

  async registrations(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT r.id, r.tax_type, r.jurisdiction_code, r.registration_number, r.filing_frequency, r.due_days, r.effective_from, f.label AS frequency_label, t.label AS tax_label
       FROM tax_registrations r JOIN tax_filing_frequencies f ON f.code = r.filing_frequency JOIN tax_types t ON t.code = r.tax_type
       WHERE r.entity_id = ? ORDER BY t.sort_order`,
      [entityId],
    );
  }

  async createRegistration(actor: Actor, input: z.infer<typeof RegistrationBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query(
      'SELECT id FROM tax_registrations WHERE entity_id = ? AND tax_type = ? AND jurisdiction_code = ?', [input.entityId, input.taxType, input.jurisdictionCode],
    );
    if (taken) throw new ConflictException('This entity already has that registration.');
    const [known] = await this.db.query('SELECT 1 AS ok FROM tax_filing_frequencies WHERE code = ?', [input.filingFrequency]);
    if (!known) throw new UnprocessableEntityException('Unknown filing frequency.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tax_registrations (id, tenant_id, entity_id, tax_type, jurisdiction_code, registration_number, filing_frequency, due_days, effective_from, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.taxType, input.jurisdictionCode, input.registrationNumber, input.filingFrequency, input.dueDays, input.effectiveFrom, timestamp()],
      );
      await audit(tx, actor, 'tax.registration_created', 'tax_registration', id, input);
    });
    return { id };
  }

  /** Filing periods run from the registration date in steps of the frequency; the latest few are shown. */
  async calendar(actor: Actor, entityId: string) {
    const registrations = await this.registrations(actor, entityId);
    const shown = await getSetting(this.db, 'tax_calendar_periods');
    const today = new Date().toISOString().slice(0, 10);
    const filed = await this.db.query(
      `SELECT tax_type, period_from, period_to, status FROM tax_returns WHERE entity_id = ? AND status IN ('SUBMITTED','FILED')`, [entityId],
    );
    const frequencies = await this.db.query('SELECT code, months FROM tax_filing_frequencies');
    return registrations.flatMap((r) => {
      const months = frequencies.find((f) => f.code === r.filing_frequency)!.months;
      const periods: { from: string; to: string }[] = [];
      let from = `${r.effective_from.slice(0, 7)}-01`;
      while (from <= today) {
        const to = endOfMonths(from, months);
        periods.push({ from, to });
        from = nextDay(to);
      }
      return periods.slice(-shown).map((p) => {
        const match = filed.find((f) => f.tax_type === r.tax_type && f.period_from <= p.from && f.period_to >= p.to);
        const due = addDays(p.to, r.due_days);
        return {
          tax_type: r.tax_type, tax_label: r.tax_label, period_from: p.from, period_to: p.to, due_date: due,
          status: match?.status ?? (p.to >= today ? 'OPEN' : due < today ? 'OVERDUE' : 'DUE'),
        };
      });
    }).sort((a, b) => b.period_to.localeCompare(a.period_to));
  }

  /** Lines not yet on a return are included, so a late document falls into the next open return. */
  private unfiled(entityId: string, to: string, taxType: string | null, onlyFiledCount: boolean) {
    const taken = onlyFiledCount ? `r.status = 'FILED'` : `r.status IN ('SUBMITTED','FILED')`;
    return {
      sql: `FROM document_lines dl
        JOIN documents d ON d.id = dl.document_id
        JOIN document_types t ON t.code = d.type_code
        JOIN tax_rates tr ON tr.id = dl.tax_rate_id
        JOIN tax_codes c ON c.id = tr.tax_code_id
        WHERE d.entity_id = ? AND d.status = 'POSTED' AND d.document_date <= ? ${taxType ? 'AND c.tax_type = ?' : ''}
          AND NOT EXISTS (SELECT 1 FROM tax_return_lines x JOIN tax_returns r ON r.id = x.return_id WHERE x.document_line_id = dl.id AND ${taken})`,
      args: [entityId, to, ...(taxType ? [taxType] : [])],
    };
  }

  private async computeReturn(entityId: string, to: string, taxType: string | null, onlyFiledCount = false) {
    const { sql, args } = this.unfiled(entityId, to, taxType, onlyFiledCount);
    const rows = await this.db.query(
      `SELECT c.code AS tax_code, c.name AS tax_name, t.ledger_code AS ledger, t.direction,
         SUM(dl.base_amount) AS taxable, SUM(dl.base_tax_amount) AS tax
       ${sql} GROUP BY c.code, c.name, t.ledger_code, t.direction`,
      args,
    );
    const lines = await this.db.query(`SELECT dl.id ${sql}`, args);
    return { result: await this.calc.call('/v1/tax/return', { rows }), lineIds: lines.map((l) => l.id as string), rows };
  }

  /** The period's tax lines not yet on a return, grouped by tax code and side, for a statutory form. */
  async formLines(actor: Actor, entityId: string, to: string, taxType: string) {
    await loadEntity(this.db, actor, entityId);
    return (await this.computeReturn(entityId, to, taxType)).rows;
  }

  async preview(actor: Actor, q: z.infer<typeof PreviewQuery>) {
    await loadEntity(this.db, actor, q.entityId);
    return (await this.computeReturn(q.entityId, q.to, q.taxType)).result;
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const { result } = await this.computeReturn(entityId, asOf, null, true);
    const gl = async (role: string) => {
      const account = await controlAccount(this.db, actor.tenantId, role);
      const [row] = await this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
        [entityId, account, asOf],
      );
      return row;
    };
    const [output, input] = await Promise.all([gl('OUTPUT_TAX'), gl('INPUT_TAX')]);
    const check = (subledger: string, row: any, side: string) => this.calc.call('/v1/subledger/reconcile', {
      subledger_total: subledger, control_debit: row.debit, control_credit: row.credit, control_side: side,
    });
    return { output: await check(result.output_tax, output, 'CREDIT'), input: await check(result.input_tax, input, 'DEBIT') };
  }

  async listReturns(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT id, tax_type, period_from, period_to, reference, output_tax, input_tax, net_payable, status, journal_id, filed_at, detail
       FROM tax_returns WHERE entity_id = ? ORDER BY period_from DESC`,
      [entityId],
    );
    return rows.map((r) => {
      const detail = JSON.parse(r.detail);
      return { ...r, boxes: detail.boxes, form: detail.form ?? null, detail: undefined };
    });
  }

  async fileReturn(actor: Actor, input: z.infer<typeof ReturnBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    if (input.periodTo < input.periodFrom) throw new UnprocessableEntityException('The period ends before it starts.');
    const [overlap] = await this.db.query(
      `SELECT id FROM tax_returns WHERE entity_id = ? AND tax_type = ? AND status IN ('SUBMITTED','FILED') AND period_from <= ? AND period_to >= ?`,
      [input.entityId, input.taxType, input.periodTo, input.periodFrom],
    );
    if (overlap) throw new ConflictException('A return already covers part of this period.');

    const { result, lineIds, rows } = await this.computeReturn(input.entityId, input.periodTo, input.taxType);
    if (!lineIds.length) throw new UnprocessableEntityException('There is nothing to report for this period.');
    const form = input.formCode
      ? await fillForm(this.db, this.calc, actor.tenantId, entity, input.formCode, input.taxType, input.periodTo, rows)
      : null;
    if (form?.unmapped_tax_codes.length) {
      throw new UnprocessableEntityException(`Map these tax codes to a box of ${form.form.code} first: ${form.unmapped_tax_codes.join(', ')}.`);
    }

    const accounts: Record<string, string> = {};
    for (const role of ['OUTPUT_TAX', 'INPUT_TAX', 'TAX_PAYABLE']) accounts[role] = await controlAccount(this.db, actor.tenantId, role);
    const journal = result.entries.length ? await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: input.filingDate ?? input.periodTo, reference: input.reference,
      narration: `${input.taxType} return ${input.periodFrom} to ${input.periodTo}`,
      lines: result.entries.map((e: any) => ({ accountId: accounts[e.role], currency: entity.functional_currency, debit: e.debit, credit: e.credit })),
    }), 'TAX') : null;

    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tax_returns (id, tenant_id, entity_id, tax_type, period_from, period_to, reference, output_tax, input_tax, net_payable, detail, status,
           journal_id, prepared_by, filed_at, created_at, form_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.taxType, input.periodFrom, input.periodTo, input.reference ?? null, result.output_tax, result.input_tax,
          result.net_payable, JSON.stringify({ boxes: result.boxes, ...(form ? { form: { code: form.form.code, version: form.form.version, name: form.form.name, boxes: form.boxes } } : {}) }),
          journal ? 'SUBMITTED' : 'FILED', journal?.id ?? null, actor.id, journal ? null : timestamp(), timestamp(), form?.form.id ?? null],
      );
      for (const lineId of lineIds) await tx.run('INSERT INTO tax_return_lines (document_line_id, return_id) VALUES (?, ?)', [lineId, id]);
      await audit(tx, actor, 'tax.return_prepared', 'tax_return', id, { net: result.net_payable });
    });
    if (journal) await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal?.id ?? null, ...result, form: form ? { code: form.form.code, version: form.form.version, boxes: form.boxes } : null };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const [ret] = await tx.query(`SELECT id FROM tax_returns WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (!ret) return;
    await tx.run(`UPDATE tax_returns SET status = 'FILED', filed_at = ? WHERE id = ?`, [timestamp(), ret.id]);
    await audit(tx, actor, 'tax.return_filed', 'tax_return', ret.id);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const [ret] = await tx.query(`SELECT id FROM tax_returns WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (!ret) return;
    await tx.run('DELETE FROM tax_return_lines WHERE return_id = ?', [ret.id]);
    await tx.run(`UPDATE tax_returns SET status = 'REJECTED', journal_id = NULL WHERE id = ?`, [ret.id]);
    await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [own] = await this.db.query(`SELECT id FROM tax_returns WHERE journal_id = ? AND status = 'FILED'`, [journal.id]);
    if (own) throw new ConflictException('A filed tax return cannot be reversed. Correct it in the next return.');
    const [used] = await this.db.query(
      `SELECT COUNT(*) AS total FROM tax_return_lines x JOIN document_lines l ON l.id = x.document_line_id
       JOIN documents d ON d.id = l.document_id WHERE d.journal_id = ?`,
      [journal.id],
    );
    if (Number(used.total) > 0) throw new ConflictException('This document is on a tax return. Raise a credit note instead.');
  }

  /**
   * US sales tax by address needs a rate provider (Avalara, Vertex, TaxJar); none is configured, so no rate is invented.
   * Document tax is still worked out from the organisation's own tax codes.
   */
  async calculateSalesTax(actor: Actor, input: { entityId?: string }): Promise<never> {
    await loadEntity(this.db, actor, String(input?.entityId ?? ''));
    providerNotConfigured('Address-based sales tax', 'Tax is calculated from the tax codes on each document line.');
  }

  /**
   * An IRN is issued only by the GST Invoice Registration Portal through a GSP with the taxpayer's credentials. None is
   * configured, so no IRN or QR code is produced and the invoice is not marked registered.
   */
  async generateEInvoice(actor: Actor, documentId: string): Promise<never> {
    const [doc] = await this.db.query('SELECT id FROM documents WHERE id = ? AND tenant_id = ?', [documentId, actor.tenantId]);
    if (!doc) throw new NotFoundException('Document not found for e-invoicing.');
    providerNotConfigured('E-invoicing (GST IRP)', 'Register the invoice on the e-invoice portal and record the IRN it returns.');
  }
}

@Controller('tax')
export class TaxController {
  constructor(@Inject(TaxService) private tax: TaxService) {}

  @Get('codes')
  @RequirePermission('ledger.read')
  codes(@CurrentActor() actor: Actor) {
    return this.tax.codes(actor);
  }

  @Post('codes')
  @RequirePermission('tax.manage')
  createCode(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.tax.createCode(actor, parse(CodeBody, body));
  }

  @Post('codes/:id/rates')
  @RequirePermission('tax.manage')
  addRate(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.tax.addRate(actor, id, parse(RateBody, body));
  }

  @Post('rates/:id/approve')
  @HttpCode(200)
  @RequirePermission('tax.approve')
  approveRate(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.tax.approveRate(actor, id);
  }

  @Delete('rates/:id')
  @RequirePermission('tax.manage')
  deleteRate(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.tax.deleteRate(actor, id);
  }

  @Get('packs')
  @RequirePermission('ledger.read')
  packs(@CurrentActor() actor: Actor) {
    return this.tax.packs(actor);
  }

  @Post('packs/:code/install')
  @HttpCode(200)
  @RequirePermission('tax.manage')
  install(@CurrentActor() actor: Actor, @Param('code') code: string) {
    return this.tax.installPack(actor, code);
  }

  @Get('registrations')
  @RequirePermission('ledger.read')
  registrations(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.tax.registrations(actor, entityId);
  }

  @Post('registrations')
  @RequirePermission('tax.manage')
  createRegistration(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.tax.createRegistration(actor, parse(RegistrationBody, body));
  }

  @Get('calendar')
  @RequirePermission('ledger.read')
  calendar(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.tax.calendar(actor, entityId);
  }

  @Get('preview')
  @RequirePermission('reports.read')
  preview(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.tax.preview(actor, parse(PreviewQuery, query));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.tax.reconciliation(actor, q.entityId, q.asOf);
  }

  @Get('returns')
  @RequirePermission('reports.read')
  returns(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.tax.listReturns(actor, entityId);
  }

  @Post('returns')
  @RequirePermission('tax.manage')
  file(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.tax.fileReturn(actor, parse(ReturnBody, body));
  }

  @Post('calculate-sales-tax')
  @RequirePermission('ledger.read')
  calculateSalesTax(@CurrentActor() actor: Actor, @Body() body: any) {
    return this.tax.calculateSalesTax(actor, body);
  }

  @Post('einvoice/generate')
  @RequirePermission('tax.manage')
  generateEInvoice(@CurrentActor() actor: Actor, @Body() body: any) {
    return this.tax.generateEInvoice(actor, String(body?.documentId ?? ''));
  }
}
