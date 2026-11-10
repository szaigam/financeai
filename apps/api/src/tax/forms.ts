import { Body, Controller, Get, Inject, Injectable, NotFoundException, Param, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { parse } from '../http.js';
import { audit, loadEntity } from '../ledger/entities.js';
import { isoDate } from '../ledger/journals.service.js';
import { fillForm, formInForce, loadForm } from './form-engine.js';
import { TaxService } from './tax.js';

const FormsQuery = z.object({ entityId: z.string().min(1), on: isoDate.optional() });
const MappingBody = z.object({ boxes: z.array(z.object({ boxCode: z.string().min(1).max(16), taxCodeIds: z.array(z.string().min(1)).max(200) })).max(200) });
const FormPreview = z.object({ entityId: z.string().min(1), to: isoDate });

@Injectable()
export class TaxFormsService {
  constructor(
    @Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient, @Inject(TaxService) private tax: TaxService,
  ) {}

  /** Forms in force for the company's tax registrations, with how this organisation has mapped its tax codes. */
  async forEntity(actor: Actor, q: z.infer<typeof FormsQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const on = q.on ?? new Date().toISOString().slice(0, 10);
    const candidates = await this.db.query(
      `SELECT DISTINCT f.code, f.tax_type FROM tax_forms f JOIN tax_registrations r ON r.tax_type = f.tax_type AND r.jurisdiction_code = f.jurisdiction_code
       WHERE r.entity_id = ? AND f.jurisdiction_code = ? AND f.status IN ('PUBLISHED','RETIRED')`, [q.entityId, entity.jurisdiction_code],
    );
    const forms = [];
    for (const c of candidates) {
      const form = await formInForce(this.db, c.code, entity.jurisdiction_code, c.tax_type, on);
      if (!form) continue;
      const mapping = await this.db.query('SELECT box_code, tax_code_id FROM tax_form_mappings WHERE tenant_id = ? AND form_code = ?', [actor.tenantId, form.code]);
      forms.push({ ...form, mapping });
    }
    const taxCodes = await this.db.query(
      'SELECT id, code, name, tax_type FROM tax_codes WHERE tenant_id = ? AND jurisdiction_code = ? AND is_active = 1 ORDER BY code', [actor.tenantId, entity.jurisdiction_code],
    );
    return { on, forms, tax_codes: taxCodes };
  }

  async setMapping(actor: Actor, formCode: string, input: z.infer<typeof MappingBody>) {
    const [latest] = await this.db.query(`SELECT id FROM tax_forms WHERE code = ? AND status = 'PUBLISHED' ORDER BY version DESC LIMIT 1`, [formCode]);
    if (!latest) throw new NotFoundException('Form not found.');
    const form = (await loadForm(this.db, latest.id))!;
    const sumBoxes = new Set(form.boxes.filter((b: any) => b.kind === 'SUM').map((b: any) => b.box_code));
    const wrong = input.boxes.filter((b) => !sumBoxes.has(b.boxCode)).map((b) => b.boxCode);
    if (wrong.length) throw new UnprocessableEntityException(`Only boxes that add tax codes can be mapped; not ${wrong.join(', ')}.`);
    const ids = [...new Set(input.boxes.flatMap((b) => b.taxCodeIds))];
    if (ids.length) {
      const own = await this.db.query(`SELECT id FROM tax_codes WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [actor.tenantId, ...ids]);
      if (own.length !== ids.length) throw new UnprocessableEntityException('A tax code was not found.');
    }
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM tax_form_mappings WHERE tenant_id = ? AND form_code = ?', [actor.tenantId, formCode]);
      for (const box of input.boxes) {
        for (const taxCodeId of new Set(box.taxCodeIds)) {
          await tx.run(
            'INSERT INTO tax_form_mappings (tenant_id, form_code, box_code, tax_code_id, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            [actor.tenantId, formCode, box.boxCode, taxCodeId, actor.id, timestamp()],
          );
        }
      }
      await audit(tx, actor, 'tax.form_mapping_set', 'tax_form', formCode, { boxes: input.boxes });
    });
    return { ok: true };
  }

  async preview(actor: Actor, formCode: string, q: z.infer<typeof FormPreview>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [any] = await this.db.query(`SELECT tax_type FROM tax_forms WHERE code = ? AND status IN ('PUBLISHED','RETIRED') LIMIT 1`, [formCode]);
    if (!any) throw new NotFoundException('Form not found.');
    const rows = await this.tax.formLines(actor, q.entityId, q.to, any.tax_type);
    return fillForm(this.db, this.calc, actor.tenantId, entity, formCode, any.tax_type, q.to, rows);
  }
}

@Controller('tax/forms')
export class TaxFormsController {
  constructor(@Inject(TaxFormsService) private s: TaxFormsService) {}

  @Get() @RequirePermission('ledger.read')
  list(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.forEntity(a, parse(FormsQuery, q)); }

  @Put(':code/mapping') @RequirePermission('tax.manage')
  map(@CurrentActor() a: Actor, @Param('code') code: string, @Body() b: unknown) { return this.s.setMapping(a, code, parse(MappingBody, b)); }

  @Get(':code/preview') @RequirePermission('reports.read')
  preview(@CurrentActor() a: Actor, @Param('code') code: string, @Query() q: unknown) { return this.s.preview(a, code, parse(FormPreview, q)); }
}
