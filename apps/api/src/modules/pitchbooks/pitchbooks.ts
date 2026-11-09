import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { CalcClient } from '../../calc.js';
import { CorporateService } from '../corporate/corporate.js';
import { AnalysisService } from '../treasury/analysis.js';
import { autoInitializeCompanyIntelligence } from '../corporate/company-intelligence.js';

const CreateBody = z.object({
  entityId: z.string().min(1), periodId: z.string().min(1), dealId: z.string().optional().nullable(), title: z.string().trim().min(1).max(160),
  preparedFor: z.string().trim().max(160).optional().nullable(),
});
const PatchBody = patchOf(CreateBody.omit({ entityId: true }));
const SectionBody = z.object({ typeCode: z.string().min(1).max(24), heading: z.string().trim().min(1).max(160), modelId: z.string().optional().nullable(), commentary: z.string().max(4000).optional().nullable() });
const SectionPatch = patchOf(SectionBody.omit({ typeCode: true })).extend({ sortOrder: z.number().int().min(0).max(1000).optional() });
const RATIO_CATEGORIES = new Set(['PROFITABILITY', 'LIQUIDITY', 'LEVERAGE', 'SOLVENCY']);

@Injectable()
export class PitchbooksService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(AnalysisService) private analysis: AnalysisService,
    @Inject(CorporateService) private corporate: CorporateService,
    @Inject(CalcClient) private calc: CalcClient,
  ) {}

  async options() {
    return { sections: (await this.db.query('SELECT code, label, description, needs_model FROM pitchbook_section_types ORDER BY sort_order')).map((s) => ({ ...s, needs_model: Boolean(s.needs_model) })) };
  }

  async list(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    let rows = await this.db.query(
      `SELECT b.id, b.title, b.prepared_for, b.status, b.updated_at, p.name AS period, d.name AS deal, u.name AS created_by_name FROM pitchbooks b
       JOIN accounting_periods p ON p.id = b.period_id LEFT JOIN deals d ON d.id = b.deal_id JOIN users u ON u.id = b.created_by
       WHERE b.tenant_id = ? AND b.entity_id = ? ORDER BY b.updated_at DESC LIMIT 100`, [actor.tenantId, entityId],
    );
    if (rows.length === 0) {
      try {
        await autoInitializeCompanyIntelligence(this.db, this.calc, actor, entityId);
        rows = await this.db.query(
          `SELECT b.id, b.title, b.prepared_for, b.status, b.updated_at, p.name AS period, d.name AS deal, u.name AS created_by_name FROM pitchbooks b
           JOIN accounting_periods p ON p.id = b.period_id LEFT JOIN deals d ON d.id = b.deal_id JOIN users u ON u.id = b.created_by
           WHERE b.tenant_id = ? AND b.entity_id = ? ORDER BY b.updated_at DESC LIMIT 100`, [actor.tenantId, entityId],
        );
      } catch (err) {
        console.error('autoInitializeCompanyIntelligence error in pitchbooks list:', err);
      }
    }
    return rows;
  }

  private async load(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM pitchbooks WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Pitchbook not found.');
    return row;
  }

  private async draft(actor: Actor, id: string) {
    const row = await this.load(actor, id);
    if (row.status === 'FINAL') throw new ConflictException('A final pitchbook cannot change. Copy it to start a new draft.');
    return row;
  }

  private async checkLinks(actor: Actor, entityId: string, input: { periodId?: string; dealId?: string | null }) {
    if (input.periodId && !(await this.db.query('SELECT id FROM accounting_periods WHERE id = ? AND entity_id = ?', [input.periodId, entityId])).length) throw new UnprocessableEntityException('Choose a period of this company.');
    if (input.dealId && !(await this.db.query('SELECT id FROM deals WHERE id = ? AND entity_id = ? AND tenant_id = ?', [input.dealId, entityId, actor.tenantId])).length) throw new UnprocessableEntityException('Choose a deal of this company.');
  }

  /** A new pitchbook starts with the usual sections, so it is useful before anyone edits it. */
  async create(actor: Actor, input: z.infer<typeof CreateBody>) {
    await loadEntity(this.db, actor, input.entityId);
    await this.checkLinks(actor, input.entityId, input);
    const id = crypto.randomUUID();
    const types = await this.db.query('SELECT code, label FROM pitchbook_section_types WHERE needs_model = 0 ORDER BY sort_order');
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO pitchbooks (id, tenant_id, entity_id, period_id, deal_id, title, prepared_for, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.periodId, input.dealId ?? null, input.title, input.preparedFor ?? null, actor.id, timestamp(), timestamp()],
      );
      for (const [n, t] of types.filter((t) => t.code !== 'DEAL' || input.dealId).entries()) {
        await tx.run('INSERT INTO pitchbook_sections (id, pitchbook_id, sort_order, type_code, heading) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), id, (n + 1) * 10, t.code, t.label]);
      }
      await audit(tx, actor, 'pitchbook.created', 'pitchbook', id, { title: input.title });
    });
    return { id };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof PatchBody>) {
    const row = await this.draft(actor, id);
    await this.checkLinks(actor, row.entity_id, input);
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE pitchbooks SET title = ?, prepared_for = ?, period_id = ?, deal_id = ?, updated_at = ? WHERE id = ?',
        [input.title ?? row.title, input.preparedFor === undefined ? row.prepared_for : input.preparedFor, input.periodId ?? row.period_id, input.dealId === undefined ? row.deal_id : input.dealId, timestamp(), id],
      );
      await audit(tx, actor, 'pitchbook.updated', 'pitchbook', id, input);
    });
    return { ok: true };
  }

  async addSection(actor: Actor, id: string, input: z.infer<typeof SectionBody>) {
    const row = await this.draft(actor, id);
    const [type] = await this.db.query('SELECT needs_model FROM pitchbook_section_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown section.');
    if (type.needs_model && !input.modelId) throw new UnprocessableEntityException('Choose a model for this section.');
    if (input.modelId && !(await this.db.query('SELECT id FROM finance_models WHERE id = ? AND entity_id = ?', [input.modelId, row.entity_id])).length) throw new UnprocessableEntityException('Choose a model of this company.');
    const [{ last }] = await this.db.query('SELECT COALESCE(MAX(sort_order), 0) AS last FROM pitchbook_sections WHERE pitchbook_id = ?', [id]);
    const sectionId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO pitchbook_sections (id, pitchbook_id, sort_order, type_code, heading, model_id, commentary) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        sectionId, id, Number(last) + 10, input.typeCode, input.heading, type.needs_model ? input.modelId : null, input.commentary ?? null,
      ]);
      await tx.run('UPDATE pitchbooks SET updated_at = ? WHERE id = ?', [timestamp(), id]);
      await audit(tx, actor, 'pitchbook.section_added', 'pitchbook', id, { type: input.typeCode });
    });
    return { id: sectionId };
  }

  private async section(actor: Actor, sectionId: string) {
    const [section] = await this.db.query('SELECT * FROM pitchbook_sections WHERE id = ?', [sectionId]);
    if (!section) throw new NotFoundException('Section not found.');
    await this.draft(actor, section.pitchbook_id).catch((e) => { throw e instanceof ConflictException ? e : new NotFoundException('Section not found.'); });
    return section;
  }

  async updateSection(actor: Actor, sectionId: string, input: z.infer<typeof SectionPatch>) {
    const section = await this.section(actor, sectionId);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE pitchbook_sections SET heading = ?, commentary = ?, sort_order = ? WHERE id = ?', [
        input.heading ?? section.heading, input.commentary === undefined ? section.commentary : input.commentary, input.sortOrder ?? section.sort_order, sectionId,
      ]);
      await tx.run('UPDATE pitchbooks SET updated_at = ? WHERE id = ?', [timestamp(), section.pitchbook_id]);
    });
    return { ok: true };
  }

  async removeSection(actor: Actor, sectionId: string) {
    const section = await this.section(actor, sectionId);
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM pitchbook_sections WHERE id = ?', [sectionId]);
      await audit(tx, actor, 'pitchbook.section_removed', 'pitchbook', section.pitchbook_id, { heading: section.heading });
    });
    return { ok: true };
  }

  /** Each section's figures come from the service that owns them, so a pitchbook can never disagree with the screens. */
  private async render(actor: Actor, book: any) {
    const sections = await this.db.query(
      `SELECT s.*, t.label AS type_label FROM pitchbook_sections s JOIN pitchbook_section_types t ON t.code = s.type_code WHERE s.pitchbook_id = ? ORDER BY s.sort_order`, [book.id],
    );
    const entity = await loadEntity(this.db, actor, book.entity_id);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ?', [book.period_id]);
    const cache: Record<string, Promise<any>> = {};
    const once = (key: string, load: () => Promise<any>) => (cache[key] ??= load());
    const content = await Promise.all(sections.map(async (s) => {
      let data: any = null;
      if (s.type_code === 'FINANCIALS') data = await once('fin', () => this.analysis.statements(actor, { entityId: book.entity_id, periodId: book.period_id, view: 'ytd', compare: 'year' } as any));
      if (s.type_code === 'RATIOS') {
        const report = await once('ratios', () => this.analysis.ratioReport(actor, entity, period, 'ytd', 'year'));
        data = { ratios: report.ratios.filter((r: any) => RATIO_CATEGORIES.has(r.category_code)), categories: report.categories };
      }
      if (s.type_code === 'VALUATION') data = await once('field', () => this.corporate.footballField(actor, book.entity_id));
      if (s.type_code === 'MODEL' && s.model_id) {
        const model: any = await this.corporate.get(actor, s.model_id).catch(() => null);
        data = model ? { name: model.name, version: model.versions[0]?.version_no, result: model.versions[0]?.result } : null;
      }
      if (s.type_code === 'DEAL' && book.deal_id) {
        const deal: any = await this.corporate.deal(actor, book.deal_id).catch(() => null);
        data = deal ? { name: deal.name, counterparty: deal.counterparty, profile: deal.counterparty_profile, indicative_value: deal.indicative_value, currency: deal.currency, stage: deal.stage_code, tasks: deal.tasks.length, tasks_done: deal.tasks.filter((t: any) => t.is_done).length } : null;
      }
      return { id: s.id, type_code: s.type_code, type_label: s.type_label, heading: s.heading, commentary: s.commentary, model_id: s.model_id, sort_order: s.sort_order, data };
    }));
    return { entity: entity.name, currency: entity.functional_currency, minor_units: entity.minor_units, standard: entity.accounting_standard, period: period.name, period_end: period.end_date, sections: content };
  }

  async get(actor: Actor, id: string) {
    const book = await this.load(actor, id);
    const rendered = book.status === 'FINAL' && book.snapshot ? JSON.parse(book.snapshot) : await this.render(actor, book);
    const [names] = await this.db.query('SELECT (SELECT name FROM users WHERE id = ?) AS created_by_name, (SELECT name FROM users WHERE id = ?) AS finalised_by_name', [book.created_by, book.finalised_by]);
    return { ...book, snapshot: undefined, ...names, ...rendered, frozen: book.status === 'FINAL' };
  }

  /** Freezes the figures as they stand, after a second person reviews them. */
  async finalise(actor: Actor, id: string) {
    const book = await this.draft(actor, id);
    if (book.created_by === actor.id) throw new ForbiddenException('A second person finalises a pitchbook.');
    const rendered = await this.render(actor, book);
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE pitchbooks SET status = 'FINAL', snapshot = ?, finalised_by = ?, finalised_at = ?, updated_at = ? WHERE id = ? AND status = 'DRAFT'`, [JSON.stringify(rendered), actor.id, timestamp(), timestamp(), id]);
      await audit(tx, actor, 'pitchbook.finalised', 'pitchbook', id);
    });
    return { ok: true };
  }

  async copy(actor: Actor, id: string) {
    const book = await this.load(actor, id);
    const newId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO pitchbooks (id, tenant_id, entity_id, period_id, deal_id, title, prepared_for, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [newId, actor.tenantId, book.entity_id, book.period_id, book.deal_id, `${book.title} (copy)`.slice(0, 160), book.prepared_for, actor.id, timestamp(), timestamp()],
      );
      await tx.run(
        `INSERT INTO pitchbook_sections (id, pitchbook_id, sort_order, type_code, heading, model_id, commentary) SELECT UUID(), ?, sort_order, type_code, heading, model_id, commentary FROM pitchbook_sections WHERE pitchbook_id = ?`,
        [newId, id],
      );
      await audit(tx, actor, 'pitchbook.copied', 'pitchbook', newId, { from: id });
    });
    return { id: newId };
  }
}

@Controller('pitchbooks')
export class PitchbooksController {
  constructor(@Inject(PitchbooksService) private p: PitchbooksService) {}

  @Get('options') @RequirePermission('deals.read') options() { return this.p.options(); }
  @Get() @RequirePermission('deals.read') list(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.p.list(a, e); }
  @Post() @RequirePermission('deals.manage') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.p.create(a, parse(CreateBody, b)); }
  @Patch('sections/:id') @RequirePermission('deals.manage') updateSection(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.p.updateSection(a, id, parse(SectionPatch, b)); }
  @Delete('sections/:id') @RequirePermission('deals.manage') removeSection(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.removeSection(a, id); }
  @Get(':id') @RequirePermission('deals.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.get(a, id); }
  @Patch(':id') @RequirePermission('deals.manage') update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.p.update(a, id, parse(PatchBody, b)); }
  @Post(':id/sections') @RequirePermission('deals.manage') addSection(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.p.addSection(a, id, parse(SectionBody, b)); }
  @Post(':id/finalise') @HttpCode(200) @RequirePermission('deals.approve') finalise(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.finalise(a, id); }
  @Post(':id/copy') @RequirePermission('deals.manage') copy(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.copy(a, id); }
}
