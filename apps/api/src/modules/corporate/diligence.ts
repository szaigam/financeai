import { Body, Controller, Get, Inject, Injectable, NotFoundException, Param, Patch, Post, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { isoDate } from '../../ledger/journals.service.js';
import { CorporateService } from './corporate.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
const FindingBody = z.object({ areaCode: text(24), title: text(255), detail: optionalText(4000), riskCode: text(16), ownerName: optionalText(160) });
const FindingPatch = z.object({ riskCode: text(16).optional(), resolution: optionalText(500), resolved: z.boolean().optional() });
const ActionBody = z.object({ title: text(255), findingId: z.string().min(1).optional().nullable(), ownerName: optionalText(160), dueOn: isoDate.optional().nullable() });
const ActionPatch = z.object({ done: z.boolean() });
const DocumentBody = z.object({ areaCode: text(24), title: text(255), location: text(500) });
const DocumentPatch = z.object({ statusCode: text(16).optional(), location: text(500).optional() });

/** Share of a count as a percentage to one decimal place, worked in integers so it never drifts. */
const share = (part: number, whole: number) => (whole ? Math.round((part * 1000) / whole) / 10 : null);

@Injectable()
export class DiligenceService {
  constructor(@Inject(DB) private db: Db, @Inject(CorporateService) private corporate: CorporateService) {}

  private async exists(table: string, code: string, message: string) {
    if (!(await this.db.query(`SELECT code FROM ${table} WHERE code = ?`, [code])).length) throw new UnprocessableEntityException(message);
  }

  /** A row on one of a deal's diligence tables, found only through a deal the person can reach. */
  private async row(actor: Actor, table: 'deal_findings' | 'deal_actions' | 'deal_documents', id: string, noun: string) {
    const [row] = await this.db.query(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!row) throw new NotFoundException(`${noun} not found.`);
    await this.corporate.loadDeal(actor, row.deal_id).catch(() => { throw new NotFoundException(`${noun} not found.`); });
    return row;
  }

  /** Everything the diligence page shows for one deal: progress by area, open risk, actions and the document register. */
  async overview(actor: Actor, dealId: string) {
    const deal = await this.corporate.loadDeal(actor, dealId);
    const [areas, levels, statuses, tasks, findings, actions, documents] = await Promise.all([
      this.db.query('SELECT code, label FROM deal_task_areas ORDER BY sort_order'),
      this.db.query('SELECT code, label, severity_rank, is_high FROM deal_risk_levels ORDER BY severity_rank DESC'),
      this.db.query('SELECT code, label, is_final FROM deal_document_statuses ORDER BY sort_order'),
      this.db.query('SELECT id, area_code, title, owner_name, due_on, evidence_reference, is_done, started_at FROM deal_tasks WHERE deal_id = ? ORDER BY created_at', [dealId]),
      this.db.query(
        `SELECT f.id, f.area_code, f.title, f.detail, f.risk_code, f.owner_name, f.raised_at, f.resolved_at, f.resolution, u.name AS raised_by_name
         FROM deal_findings f JOIN users u ON u.id = f.raised_by WHERE f.deal_id = ? ORDER BY f.resolved_at IS NOT NULL, f.raised_at DESC`, [dealId],
      ),
      this.db.query('SELECT id, finding_id, title, owner_name, due_on, created_at, done_at FROM deal_actions WHERE deal_id = ? ORDER BY done_at IS NOT NULL, due_on IS NULL, due_on, created_at', [dealId]),
      this.db.query(
        `SELECT d.id, d.area_code, d.title, d.location, d.version_no, d.status_code, d.added_at, d.reviewed_at, u.name AS added_by_name
         FROM deal_documents d JOIN users u ON u.id = d.added_by WHERE d.deal_id = ? ORDER BY d.added_at DESC`, [dealId],
      ),
    ]);
    const rank = new Map(levels.map((l) => [l.code, Number(l.severity_rank)]));
    const open = findings.filter((f) => !f.resolved_at);
    const byArea = areas.map((a) => {
      const items = tasks.filter((t) => t.area_code === a.code);
      const done = items.filter((t) => t.is_done).length;
      const inProgress = items.filter((t) => !t.is_done && t.started_at).length;
      const areaFindings = open.filter((f) => f.area_code === a.code);
      const worst = areaFindings.reduce<string | null>((w, f) => (w === null || rank.get(f.risk_code)! > rank.get(w)! ? f.risk_code : w), null);
      return { code: a.code, label: a.label, items: items.length, done, in_progress: inProgress, progress_pct: share(done, items.length), open_findings: areaFindings.length, risk_code: worst };
    }).filter((a) => a.items || a.open_findings || documents.some((d) => d.area_code === a.code));
    const done = tasks.filter((t) => t.is_done).length;
    const inProgress = tasks.filter((t) => !t.is_done && t.started_at).length;
    const high = new Set(levels.filter((l) => l.is_high).map((l) => l.code));
    const finalStatus = new Set(statuses.filter((s) => s.is_final).map((s) => s.code));
    const today = timestamp().slice(0, 10);
    return {
      deal: { id: deal.id, name: deal.name, counterparty: deal.counterparty, stage_code: deal.stage_code },
      options: { areas, risk_levels: levels.map((l) => ({ ...l, is_high: Boolean(l.is_high) })), document_statuses: statuses.map((s) => ({ ...s, is_final: Boolean(s.is_final) })) },
      totals: {
        items: tasks.length, done, in_progress: inProgress, not_started: tasks.length - done - inProgress, progress_pct: share(done, tasks.length),
        open_items: tasks.length - done, high_risk_open: open.filter((f) => high.has(f.risk_code)).length, open_findings: open.length,
        open_actions: actions.filter((x) => !x.done_at).length, overdue_actions: actions.filter((x) => !x.done_at && x.due_on && String(x.due_on).slice(0, 10) < today).length,
        documents: documents.length, documents_reviewed: documents.filter((d) => finalStatus.has(d.status_code)).length,
      },
      areas: byArea,
      tasks: tasks.map((t) => ({ ...t, is_done: Boolean(t.is_done) })),
      findings, actions, documents,
    };
  }

  async addFinding(actor: Actor, dealId: string, input: z.infer<typeof FindingBody>) {
    await this.corporate.loadDeal(actor, dealId);
    await this.exists('deal_task_areas', input.areaCode, 'Unknown area.');
    await this.exists('deal_risk_levels', input.riskCode, 'Unknown risk level.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO deal_findings (id, deal_id, area_code, title, detail, risk_code, owner_name, raised_by, raised_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, dealId, input.areaCode, input.title, input.detail ?? null, input.riskCode, input.ownerName ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'deal.finding_raised', 'deal', dealId, { title: input.title, risk: input.riskCode });
    });
    return { id };
  }

  /** Resolving needs a resolution written down; reopening clears it. */
  async updateFinding(actor: Actor, id: string, input: z.infer<typeof FindingPatch>) {
    const finding = await this.row(actor, 'deal_findings', id, 'Finding');
    if (input.riskCode) await this.exists('deal_risk_levels', input.riskCode, 'Unknown risk level.');
    const resolution = input.resolution === undefined ? finding.resolution : input.resolution;
    if (input.resolved === true && !resolution) throw new UnprocessableEntityException('Say how the finding was resolved.');
    const resolved = input.resolved === undefined ? Boolean(finding.resolved_at) : input.resolved;
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE deal_findings SET risk_code = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?', [
        input.riskCode ?? finding.risk_code, resolved ? resolution : null,
        resolved ? finding.resolved_by ?? actor.id : null, resolved ? finding.resolved_at ?? timestamp() : null, id,
      ]);
      await audit(tx, actor, 'deal.finding_updated', 'deal', finding.deal_id, { finding: finding.title, ...input });
    });
    return { ok: true };
  }

  async addAction(actor: Actor, dealId: string, input: z.infer<typeof ActionBody>) {
    await this.corporate.loadDeal(actor, dealId);
    if (input.findingId && !(await this.db.query('SELECT id FROM deal_findings WHERE id = ? AND deal_id = ?', [input.findingId, dealId])).length) {
      throw new UnprocessableEntityException('That finding is not on this deal.');
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO deal_actions (id, deal_id, finding_id, title, owner_name, due_on, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, dealId, input.findingId ?? null, input.title, input.ownerName ?? null, input.dueOn ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'deal.action_added', 'deal', dealId, { title: input.title });
    });
    return { id };
  }

  async updateAction(actor: Actor, id: string, input: z.infer<typeof ActionPatch>) {
    const action = await this.row(actor, 'deal_actions', id, 'Action');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE deal_actions SET done_by = ?, done_at = ? WHERE id = ?', [input.done ? actor.id : null, input.done ? action.done_at ?? timestamp() : null, id]);
      await audit(tx, actor, input.done ? 'deal.action_done' : 'deal.action_reopened', 'deal', action.deal_id, { title: action.title });
    });
    return { ok: true };
  }

  /** A document already in the register under the same title becomes its next version, back to the first status for review. */
  async addDocument(actor: Actor, dealId: string, input: z.infer<typeof DocumentBody>) {
    await this.corporate.loadDeal(actor, dealId);
    await this.exists('deal_task_areas', input.areaCode, 'Unknown category.');
    const [first] = await this.db.query('SELECT code FROM deal_document_statuses ORDER BY sort_order LIMIT 1');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      const [{ latest }] = await tx.query('SELECT MAX(version_no) AS latest FROM deal_documents WHERE deal_id = ? AND title = ?', [dealId, input.title]);
      const version = Number(latest ?? 0) + 1;
      await tx.run(
        'INSERT INTO deal_documents (id, deal_id, area_code, title, location, version_no, status_code, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, dealId, input.areaCode, input.title, input.location, version, first.code, actor.id, timestamp()],
      );
      await audit(tx, actor, 'deal.document_added', 'deal', dealId, { title: input.title, version });
    });
    return { id };
  }

  async updateDocument(actor: Actor, id: string, input: z.infer<typeof DocumentPatch>) {
    const document = await this.row(actor, 'deal_documents', id, 'Document');
    const [status] = input.statusCode ? await this.db.query('SELECT code, is_final FROM deal_document_statuses WHERE code = ?', [input.statusCode]) : [null];
    if (input.statusCode && !status) throw new UnprocessableEntityException('Unknown document status.');
    const final = status ? Boolean(status.is_final) : Boolean(document.reviewed_at);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE deal_documents SET status_code = ?, location = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', [
        input.statusCode ?? document.status_code, input.location ?? document.location,
        final ? document.reviewed_by ?? actor.id : null, final ? document.reviewed_at ?? timestamp() : null, id,
      ]);
      await audit(tx, actor, 'deal.document_updated', 'deal', document.deal_id, { title: document.title, ...input });
    });
    return { ok: true };
  }
}

@Controller('deals')
export class DiligenceController {
  constructor(@Inject(DiligenceService) private diligence: DiligenceService) {}

  @Get(':id/diligence') @RequirePermission('deals.read') overview(@CurrentActor() a: Actor, @Param('id') id: string) { return this.diligence.overview(a, id); }
  @Post(':id/findings') @RequirePermission('deals.manage') finding(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.addFinding(a, id, parse(FindingBody, b)); }
  @Patch('findings/:id') @RequirePermission('deals.manage') updateFinding(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.updateFinding(a, id, parse(FindingPatch, b)); }
  @Post(':id/actions') @RequirePermission('deals.manage') action(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.addAction(a, id, parse(ActionBody, b)); }
  @Patch('actions/:id') @RequirePermission('deals.manage') updateAction(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.updateAction(a, id, parse(ActionPatch, b)); }
  @Post(':id/documents') @RequirePermission('deals.manage') document(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.addDocument(a, id, parse(DocumentBody, b)); }
  @Patch('documents/:id') @RequirePermission('deals.manage') updateDocument(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.diligence.updateDocument(a, id, parse(DocumentPatch, b)); }
}
