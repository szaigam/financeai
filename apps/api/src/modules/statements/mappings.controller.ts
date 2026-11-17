import { Body, Controller, Get, HttpCode, Inject, Post, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { confirmMappings, methodsNeedingReview, saveMapping } from './mapping-store.js';

const ListQuery = z.object({
  entityId: z.string().min(1),
  status: z.enum(['ALL', 'PENDING_REVIEW', 'APPROVED', 'UNMAPPED']).default('ALL'),
  kindCode: z.string().max(16).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const HistoryQuery = z.object({ entityId: z.string().min(1), kindCode: z.string().min(1).max(16), lineKey: z.string().min(1).max(160) });
const Line = z.object({ kindCode: z.string().min(1).max(16), lineKey: z.string().min(1).max(160) });
const ConfirmBody = z.object({ entityId: z.string().min(1), lines: z.array(Line).min(1).max(5000) });
const ChangeBody = Line.extend({
  entityId: z.string().min(1),
  treatment: z.enum(['ACCOUNT', 'IGNORE', 'NET_CASH_CHANGE']),
  accountId: z.string().min(1).nullable().default(null),
});

/** The newest wording of a line across the company's uploads (mappings are keyed by the normalised line key). */
const LABEL = `(SELECT l.label FROM statement_import_lines l JOIN statement_imports i ON i.id = l.import_id
  WHERE i.entity_id = m.entity_id AND l.kind_code = m.kind_code AND l.line_key = m.line_key ORDER BY i.created_at DESC LIMIT 1)`;

/**
 * The company's account mapping: every uploaded line and the account it posts to, how the mapping was found and how
 * sure it is (mapping_methods), what waits for a person to confirm, lines nobody has mapped yet, and each line's history.
 */
@Controller('account-mappings')
export class AccountMappingsController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('ledger.read')
  async list(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(ListQuery, query);
    await loadEntity(this.db, actor, q.entityId);
    const [summary] = await this.db.query(
      `SELECT COUNT(*) AS total, SUM(m.review_status = 'PENDING_REVIEW') AS pending, SUM(m.review_status = 'APPROVED') AS approved,
         SUM(m.treatment = 'ACCOUNT') AS to_accounts, SUM(m.treatment <> 'ACCOUNT') AS not_posted
       FROM statement_line_maps m WHERE m.entity_id = ?`, [q.entityId],
    );
    const unmappedSql = `FROM statement_import_lines l JOIN statement_imports i ON i.id = l.import_id
      LEFT JOIN statement_line_maps m ON m.entity_id = i.entity_id AND m.kind_code = l.kind_code AND m.line_key = l.line_key
      WHERE i.entity_id = ? AND m.line_key IS NULL`;
    const [unmapped] = await this.db.query(`SELECT COUNT(DISTINCT l.kind_code, l.line_key) AS n ${unmappedSql}`, [q.entityId]);
    const methods = await this.db.query('SELECT code, label, description, confidence, needs_review FROM mapping_methods ORDER BY sort_order');
    const kinds = await this.db.query('SELECT code, label FROM statement_kinds ORDER BY code');
    const counts = {
      total: Number(summary.total), pending: Number(summary.pending ?? 0), approved: Number(summary.approved ?? 0),
      to_accounts: Number(summary.to_accounts ?? 0), not_posted: Number(summary.not_posted ?? 0), unmapped: Number(unmapped.n),
    };

    if (q.status === 'UNMAPPED') {
      const like = q.q ? `%${q.q}%` : null;
      const where = `${q.kindCode ? ' AND l.kind_code = ?' : ''}${like ? ' AND l.label LIKE ?' : ''}`;
      const args = [q.entityId, ...(q.kindCode ? [q.kindCode] : []), ...(like ? [like] : [])];
      const [total] = await this.db.query(`SELECT COUNT(DISTINCT l.kind_code, l.line_key) AS n ${unmappedSql}${where}`, args);
      const rows = await this.db.query(
        `SELECT l.kind_code, l.line_key, MAX(l.label) AS label, COUNT(DISTINCT i.id) AS uploads ${unmappedSql}${where}
         GROUP BY l.kind_code, l.line_key ORDER BY l.kind_code, l.line_key LIMIT ? OFFSET ?`, [...args, q.limit, q.offset],
      );
      return { counts, methods, kinds, total: Number(total.n), rows: rows.map((r) => ({ ...r, uploads: Number(r.uploads), treatment: null, review_status: null })) };
    }

    const filters: string[] = ['m.entity_id = ?'];
    const args: unknown[] = [q.entityId];
    if (q.status !== 'ALL') { filters.push('m.review_status = ?'); args.push(q.status); }
    if (q.kindCode) { filters.push('m.kind_code = ?'); args.push(q.kindCode); }
    if (q.q) { filters.push(`(m.line_key LIKE ? OR a.code LIKE ? OR a.name LIKE ?)`); args.push(`%${q.q.toLowerCase()}%`, `%${q.q}%`, `%${q.q}%`); }
    const from = `FROM statement_line_maps m JOIN mapping_methods mm ON mm.code = m.method_code LEFT JOIN accounts a ON a.id = m.account_id
      LEFT JOIN users u ON u.id = m.updated_by LEFT JOIN users r ON r.id = m.reviewed_by WHERE ${filters.join(' AND ')}`;
    const [total] = await this.db.query(`SELECT COUNT(*) AS n ${from}`, args);
    const rows = await this.db.query(
      `SELECT m.kind_code, m.line_key, ${LABEL} AS label, m.treatment, m.account_id, a.code AS account_code, a.name AS account_name,
         m.method_code, mm.label AS method_label, mm.confidence, m.review_status, m.updated_at, u.name AS updated_by_name,
         m.reviewed_at, r.name AS reviewed_by_name
       ${from} ORDER BY m.review_status = 'PENDING_REVIEW' DESC, m.kind_code, m.line_key LIMIT ? OFFSET ?`, [...args, q.limit, q.offset],
    );
    return { counts, methods, kinds, total: Number(total.n), rows };
  }

  @Get('history')
  @RequirePermission('ledger.read')
  async history(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(HistoryQuery, query);
    await loadEntity(this.db, actor, q.entityId);
    return this.db.query(
      `SELECT h.action, h.treatment, h.account_id, a.code AS account_code, a.name AS account_name, h.method_code, mm.label AS method_label,
         h.review_status, h.import_id, h.changed_at, u.name AS changed_by_name
       FROM statement_line_map_history h LEFT JOIN accounts a ON a.id = h.account_id LEFT JOIN mapping_methods mm ON mm.code = h.method_code
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.tenant_id = ? AND h.entity_id = ? AND h.kind_code = ? AND h.line_key = ? ORDER BY h.changed_at DESC, h.id DESC LIMIT 200`,
      [actor.tenantId, q.entityId, q.kindCode, q.lineKey],
    );
  }

  @Post('confirm')
  @HttpCode(200)
  @RequirePermission('statements.import')
  async confirm(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = parse(ConfirmBody, body);
    await loadEntity(this.db, actor, b.entityId);
    const confirmed = await this.db.tx((tx) => confirmMappings(tx, actor, b.entityId, b.lines, null));
    await audit(this.db, actor, 'mappings.confirmed', 'entity', b.entityId, { confirmed });
    return { confirmed };
  }

  @Put()
  @RequirePermission('statements.import')
  async change(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = parse(ChangeBody, body);
    await loadEntity(this.db, actor, b.entityId);
    if ((b.treatment === 'ACCOUNT') !== Boolean(b.accountId)) throw new UnprocessableEntityException('Choose an account for a line posted to an account, and none otherwise.');
    if (b.accountId && !(await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ?', [b.accountId, actor.tenantId])).length) {
      throw new UnprocessableEntityException('That account is not available.');
    }
    const review = await methodsNeedingReview(this.db);
    await this.db.tx(async (tx) => {
      await saveMapping(tx, actor, { entityId: b.entityId, kindCode: b.kindCode, lineKey: b.lineKey, treatment: b.treatment, accountId: b.accountId, method: 'MANUAL' }, review);
      await audit(tx, actor, 'mappings.changed', 'entity', b.entityId, { kind: b.kindCode, line: b.lineKey, treatment: b.treatment, account: b.accountId });
    });
    return { ok: true };
  }
}
