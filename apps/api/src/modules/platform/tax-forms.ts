import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Req, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { isoDate } from '../../ledger/journals.service.js';
import { loadForm } from '../../tax/form-engine.js';
import { operatorAudit } from './billing-rules.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const BoxBody = z.object({
  boxCode: z.string().min(1).max(16),
  label: z.string().min(1).max(255),
  kind: z.enum(['SUM', 'FORMULA']),
  measure: z.enum(['TAXABLE', 'TAX']).optional().nullable(),
  ledger: z.enum(['AR', 'AP']).optional().nullable(),
  wholeUnits: z.boolean().default(false),
  terms: z.array(z.object({ boxCode: z.string().min(1).max(16), sign: z.union([z.literal(1), z.literal(-1)]) })).max(50).default([]),
});
const FormContent = z.object({
  name: z.string().min(1).max(128),
  authority: z.string().min(1).max(96),
  sourceNote: z.string().min(5).max(255),
  effectiveFrom: isoDate,
  boxes: z.array(BoxBody).min(1).max(200),
});
const FormCreate = FormContent.extend({
  code: z.string().regex(/^[A-Z0-9_-]{2,32}$/, 'Use capitals, digits, hyphen or underscore'),
  jurisdictionCode: z.string().length(2),
  taxType: z.string().min(1).max(16),
});

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** The operator enters statutory forms from the authority's published layout, and publishes versions. */
@Injectable()
export class TaxFormAdminService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  list() {
    return this.db.query(
      `SELECT f.id, f.code, f.version, f.jurisdiction_code, f.tax_type, f.name, f.authority, f.effective_from, f.effective_to, f.status, f.published_at,
         (SELECT COUNT(*) FROM tax_form_boxes b WHERE b.form_id = f.id) AS boxes,
         (SELECT COUNT(DISTINCT m.tenant_id) FROM tax_form_mappings m WHERE m.form_code = f.code) AS organisations_mapped
       FROM tax_forms f ORDER BY f.jurisdiction_code, f.code, f.version DESC`,
    );
  }

  async get(id: string) {
    const form = await loadForm(this.db, id);
    if (!form) throw new NotFoundException('Form not found.');
    return form;
  }

  private async writeBoxes(tx: Queryable, formId: string, boxes: z.infer<typeof BoxBody>[]) {
    const codes = new Set<string>();
    for (const b of boxes) {
      if (codes.has(b.boxCode)) throw new UnprocessableEntityException(`Box ${b.boxCode} appears twice.`);
      codes.add(b.boxCode);
      if (b.kind === 'SUM' && !b.measure) throw new UnprocessableEntityException(`Box ${b.boxCode} must add the taxable amount or the tax.`);
      if (b.kind === 'FORMULA' && !b.terms.length) throw new UnprocessableEntityException(`Formula box ${b.boxCode} needs at least one term.`);
    }
    await tx.run('DELETE FROM tax_form_box_terms WHERE form_id = ?', [formId]);
    await tx.run('DELETE FROM tax_form_boxes WHERE form_id = ?', [formId]);
    for (const [i, b] of boxes.entries()) {
      await tx.run(
        'INSERT INTO tax_form_boxes (form_id, box_code, label, kind, measure, ledger, whole_units, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [formId, b.boxCode, b.label, b.kind, b.kind === 'SUM' ? b.measure : null, b.kind === 'SUM' ? (b.ledger ?? null) : null, b.wholeUnits, (i + 1) * 10],
      );
    }
    for (const b of boxes.filter((x) => x.kind === 'FORMULA')) {
      for (const t of b.terms) {
        if (!codes.has(t.boxCode)) throw new UnprocessableEntityException(`Box ${b.boxCode} refers to box ${t.boxCode}, which is not on the form.`);
        await tx.run('INSERT INTO tax_form_box_terms (form_id, box_code, term_box_code, sign) VALUES (?, ?, ?, ?)', [formId, b.boxCode, t.boxCode, t.sign]);
      }
    }
  }

  async create(operator: Operator, input: z.infer<typeof FormCreate>) {
    const [[jurisdiction], [type]] = await Promise.all([
      this.db.query('SELECT code FROM jurisdictions WHERE code = ?', [input.jurisdictionCode]),
      this.db.query('SELECT code FROM tax_types WHERE code = ?', [input.taxType]),
    ]);
    if (!jurisdiction) throw new UnprocessableEntityException('Unknown jurisdiction.');
    if (!type) throw new UnprocessableEntityException('Unknown tax type.');
    return this.db.tx(async (tx) => {
      const prior = await tx.query('SELECT version, jurisdiction_code, tax_type, status FROM tax_forms WHERE code = ? ORDER BY version DESC FOR UPDATE', [input.code]);
      if (prior.some((p) => p.status === 'DRAFT')) throw new ConflictException(`${input.code} already has a draft version; edit that one.`);
      if (prior[0] && (prior[0].jurisdiction_code !== input.jurisdictionCode || prior[0].tax_type !== input.taxType)) {
        throw new UnprocessableEntityException(`${input.code} is a ${prior[0].tax_type} form for ${prior[0].jurisdiction_code}; a new version must keep both.`);
      }
      const id = crypto.randomUUID();
      const version = (prior[0]?.version ?? 0) + 1;
      await tx.run(
        `INSERT INTO tax_forms (id, code, version, jurisdiction_code, tax_type, name, authority, source_note, effective_from, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
        [id, input.code, version, input.jurisdictionCode, input.taxType, input.name, input.authority, input.sourceNote, input.effectiveFrom, `Platform operator ${operator.name}`, timestamp()],
      );
      await this.writeBoxes(tx, id, input.boxes);
      await operatorAudit(tx, operator, 'tax_form.drafted', 'tax_form', id, { code: input.code, version });
      return { id, version };
    });
  }

  private async draft(tx: Queryable, id: string) {
    const [form] = await tx.query('SELECT * FROM tax_forms WHERE id = ? FOR UPDATE', [id]);
    if (!form) throw new NotFoundException('Form not found.');
    if (form.status !== 'DRAFT') throw new ConflictException('A published form cannot change; create a new version.');
    return form;
  }

  async update(operator: Operator, id: string, input: z.infer<typeof FormContent>) {
    return this.db.tx(async (tx) => {
      await this.draft(tx, id);
      await tx.run('UPDATE tax_forms SET name = ?, authority = ?, source_note = ?, effective_from = ? WHERE id = ?',
        [input.name, input.authority, input.sourceNote, input.effectiveFrom, id]);
      await this.writeBoxes(tx, id, input.boxes);
      await operatorAudit(tx, operator, 'tax_form.edited', 'tax_form', id);
      return { ok: true };
    });
  }

  async remove(operator: Operator, id: string) {
    return this.db.tx(async (tx) => {
      await this.draft(tx, id);
      await tx.run('DELETE FROM tax_form_box_terms WHERE form_id = ?', [id]);
      await tx.run('DELETE FROM tax_form_boxes WHERE form_id = ?', [id]);
      await tx.run('DELETE FROM tax_forms WHERE id = ?', [id]);
      await operatorAudit(tx, operator, 'tax_form.draft_deleted', 'tax_form', id);
      return { ok: true };
    });
  }

  /** Publishing checks the formulas with the engine and ends the previous version the day before this one starts. */
  async publish(operator: Operator, id: string) {
    return this.db.tx(async (tx) => {
      const form = await this.draft(tx, id);
      const full = (await loadForm(tx, id))!;
      await this.calc.call('/v1/tax/form', {
        boxes: full.boxes.map((b: any) => ({ box_code: b.box_code, label: b.label, kind: b.kind, measure: b.measure, ledger: b.ledger, terms: b.terms, whole_units: b.whole_units, tax_codes: [] })),
        lines: [],
      });
      const [previous] = await tx.query(
        `SELECT id, effective_from, effective_to FROM tax_forms WHERE code = ? AND status = 'PUBLISHED' AND version < ? ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [form.code, form.version],
      );
      if (previous && String(previous.effective_from) >= String(form.effective_from)) {
        throw new UnprocessableEntityException(`Version ${form.version} must start after the version in force from ${previous.effective_from}.`);
      }
      if (previous && (!previous.effective_to || String(previous.effective_to) >= String(form.effective_from))) {
        await tx.run('UPDATE tax_forms SET effective_to = ? WHERE id = ?', [dayBefore(String(form.effective_from)), previous.id]);
      }
      await tx.run(`UPDATE tax_forms SET status = 'PUBLISHED', published_by = ?, published_at = ? WHERE id = ?`, [`Platform operator ${operator.name}`, timestamp(), id]);
      await operatorAudit(tx, operator, 'tax_form.published', 'tax_form', id, { code: form.code, version: form.version, effectiveFrom: form.effective_from });
      return { ok: true };
    });
  }

  /** A retired form stays in force for the periods it covered, so returns for them can still be prepared. */
  async retire(operator: Operator, id: string) {
    return this.db.tx(async (tx) => {
      const [form] = await tx.query('SELECT * FROM tax_forms WHERE id = ? FOR UPDATE', [id]);
      if (!form) throw new NotFoundException('Form not found.');
      if (form.status !== 'PUBLISHED') throw new ConflictException('Only a published form can be retired.');
      const end = form.effective_to ?? new Date().toISOString().slice(0, 10);
      await tx.run(`UPDATE tax_forms SET status = 'RETIRED', effective_to = ? WHERE id = ?`, [String(end) < String(form.effective_from) ? form.effective_from : end, id]);
      await operatorAudit(tx, operator, 'tax_form.retired', 'tax_form', id, { code: form.code, version: form.version });
      return { ok: true };
    });
  }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform/tax-forms')
export class PlatformTaxFormsController {
  constructor(@Inject(TaxFormAdminService) private s: TaxFormAdminService) {}

  @OperatorArea('configuration') @Get() list() { return this.s.list(); }
  @OperatorArea('configuration') @Get(':id') get(@Param('id') id: string) { return this.s.get(id); }
  @OperatorArea('configuration') @Post() create(@Req() r: any, @Body() b: unknown) { return this.s.create(r.operator, parse(FormCreate, b)); }
  @OperatorArea('configuration') @Put(':id') update(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.s.update(r.operator, id, parse(FormContent, b)); }
  @OperatorArea('configuration') @Delete(':id') remove(@Req() r: any, @Param('id') id: string) { return this.s.remove(r.operator, id); }
  @OperatorArea('configuration') @Post(':id/publish') @HttpCode(200) publish(@Req() r: any, @Param('id') id: string) { return this.s.publish(r.operator, id); }
  @OperatorArea('configuration') @Post(':id/retire') @HttpCode(200) retire(@Req() r: any, @Param('id') id: string) { return this.s.retire(r.operator, id); }
}
