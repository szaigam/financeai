import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, type OnModuleDestroy, type OnModuleInit, Param, Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission, verifyPassword } from '../../auth/auth.js';
import { DB, type Db, type Queryable, type Row, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';

/**
 * Permanent company deletion.
 *
 * The dependency map is read from the database itself: every foreign key that leads, directly or through other tables,
 * to the company, plus the links company_deletion_rules adds where the schema has no foreign key. Shared data
 * (organisation, users, chart of accounts, parties, items, reference data) never refers to a company, so it is never
 * reached. A row of shared data that points at a company record through an optional link keeps the row and loses the link.
 *
 * The deletion is one transaction. Inside it the company row is locked, the map is rebuilt from current data, every
 * row is removed, and every link into a deleted row is checked for orphans. Any surprise rolls the whole deletion back,
 * so a failed job leaves the company exactly as it was and can be retried.
 */

const CHUNK = 500;
const ENTITY_TABLE = 'legal_entities';

interface Edge { table: string; column: string; refTable: string; refColumn: string; nullable: boolean; virtual: boolean }
interface Rule { table_name: string; column_name: string; rule_code: 'LINK' | 'BLOCK' | 'CSV_LIST' | 'JSON_LIST'; ref_table: string; ref_column: string; message: string }
interface Schema { pk: Map<string, string[]>; columns: Map<string, Set<string>>; edges: Edge[]; rules: Rule[] }

export interface Blocker { code: string; message: string; count?: number; table?: string }

interface Plan {
  entity: Row;
  /** Rows to delete by table, keyed by primary key, holding the key, id and company columns. */
  rows: Map<string, Map<string, Row>>;
  /** Tables without a primary key, deleted by column value. */
  byValue: Map<string, { column: string; values: string[]; count: number }[]>;
  /** Optional links from kept rows into deleted rows, cleared to NULL. */
  nullify: Map<string, { table: string; column: string; keys: Row[] }>;
  /** Text columns listing company ids, rewritten without the company. */
  lists: { table: string; column: string; rule: string; key: Row; value: string | null }[];
  blockers: Blocker[];
}

const chunks = <T>(items: T[], size = CHUNK) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const ident = (name: string) => {
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`Unexpected identifier ${name}`);
  return `\`${name}\``;
};
const keyOf = (pk: string[], row: Row) => JSON.stringify(pk.map((c) => row[c]));
const humanize = (table: string) => table.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

async function loadSchema(db: Queryable): Promise<Schema> {
  const [pkRows, colRows, fkRows, rules] = await Promise.all([
    db.query(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.KEY_COLUMN_USAGE
              WHERE TABLE_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY TABLE_NAME, ORDINAL_POSITION`),
    db.query(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`),
    db.query(`SELECT k.TABLE_NAME AS t, k.COLUMN_NAME AS c, k.REFERENCED_TABLE_NAME AS rt, k.REFERENCED_COLUMN_NAME AS rc, col.IS_NULLABLE AS n
              FROM information_schema.KEY_COLUMN_USAGE k
              JOIN information_schema.COLUMNS col ON col.TABLE_SCHEMA = k.TABLE_SCHEMA AND col.TABLE_NAME = k.TABLE_NAME AND col.COLUMN_NAME = k.COLUMN_NAME
              WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL`),
    db.query<Rule & Row>('SELECT table_name, column_name, rule_code, ref_table, ref_column, message FROM company_deletion_rules ORDER BY sort_order'),
  ]);
  const pk = new Map<string, string[]>();
  for (const r of pkRows) pk.set(r.t, [...(pk.get(r.t) ?? []), r.c]);
  const columns = new Map<string, Set<string>>();
  for (const r of colRows) (columns.get(r.t) ?? columns.set(r.t, new Set()).get(r.t)!).add(r.c);
  const edges: Edge[] = fkRows.map((r) => ({ table: r.t, column: r.c, refTable: r.rt, refColumn: r.rc, nullable: r.n === 'YES', virtual: false }));
  // A rule naming a table or column the schema does not have is skipped rather than trusted.
  const known = (t: string, c: string) => columns.get(t)?.has(c) ?? false;
  for (const rule of rules) {
    if (rule.rule_code === 'LINK' && known(rule.table_name, rule.column_name) && known(rule.ref_table, rule.ref_column)) {
      edges.push({ table: rule.table_name, column: rule.column_name, refTable: rule.ref_table, refColumn: rule.ref_column, nullable: false, virtual: true });
    }
  }
  return { pk, columns, edges, rules: rules.filter((r) => known(r.table_name, r.column_name)) as Rule[] };
}

/** Builds the full deletion plan for one company from current data. Reads only. */
async function buildPlan(db: Queryable, schema: Schema, entity: Row): Promise<Plan> {
  const entityId: string = entity.id;
  const blockRules = new Map(schema.rules.filter((r) => r.rule_code === 'BLOCK').map((r) => [`${r.table_name}.${r.column_name}`, r]));
  // Columns that name a company. Cross-company checks look at these, except where a BLOCK rule already decides.
  const companyColumns = new Map<string, string[]>();
  for (const e of schema.edges) {
    if (e.refTable !== ENTITY_TABLE || blockRules.has(`${e.table}.${e.column}`)) continue;
    companyColumns.set(e.table, [...new Set([...(companyColumns.get(e.table) ?? []), e.column])]);
  }
  const plan: Plan = { entity, rows: new Map(), byValue: new Map(), nullify: new Map(), lists: [], blockers: [] };
  const ids = new Map<string, Set<string>>([[ENTITY_TABLE, new Set([entityId])]]);
  plan.rows.set(ENTITY_TABLE, new Map([[JSON.stringify([entityId]), { id: entityId }]]));
  const frontier: [string, string[]][] = [[ENTITY_TABLE, [entityId]]];
  const nullCandidates = new Map<string, { table: string; column: string; rows: Map<string, Row> }>();

  const selectList = (table: string, extra: string[]) => {
    const pk = schema.pk.get(table) ?? [];
    const cols = new Set([...pk, ...extra, ...(companyColumns.get(table) ?? [])]);
    if (schema.columns.get(table)?.has('id')) cols.add('id');
    return [...cols].map(ident).join(', ');
  };

  while (frontier.length) {
    const [parent, parentIds] = frontier.shift()!;
    for (const edge of schema.edges.filter((e) => e.refTable === parent && e.refColumn === 'id')) {
      if (blockRules.has(`${edge.table}.${edge.column}`)) continue;
      const pk = schema.pk.get(edge.table) ?? [];
      const owning = edge.refTable === ENTITY_TABLE || !edge.nullable;
      for (const part of chunks(parentIds)) {
        if (!pk.length) {
          // No primary key: the rows can only be removed by this column, and nothing can refer to them.
          if (!owning) continue;
          const [{ n }] = await db.query(`SELECT COUNT(*) AS n FROM ${ident(edge.table)} WHERE ${ident(edge.column)} IN (?)`, [part]);
          if (Number(n)) {
            const list = plan.byValue.get(edge.table) ?? [];
            list.push({ column: edge.column, values: part, count: Number(n) });
            plan.byValue.set(edge.table, list);
          }
          continue;
        }
        const found = await db.query(`SELECT ${selectList(edge.table, [edge.column])} FROM ${ident(edge.table)} WHERE ${ident(edge.column)} IN (?)`, [part]);
        if (!found.length) continue;
        if (owning) {
          const table = plan.rows.get(edge.table) ?? plan.rows.set(edge.table, new Map()).get(edge.table)!;
          const fresh: string[] = [];
          for (const row of found) {
            const key = keyOf(pk, row);
            if (table.has(key)) continue;
            table.set(key, row);
            if (row.id !== undefined) {
              const set = ids.get(edge.table) ?? ids.set(edge.table, new Set()).get(edge.table)!;
              if (!set.has(row.id)) { set.add(row.id); fresh.push(row.id); }
            }
          }
          if (fresh.length) frontier.push([edge.table, fresh]);
        } else {
          const slot = `${edge.table}.${edge.column}`;
          const entry = nullCandidates.get(slot) ?? nullCandidates.set(slot, { table: edge.table, column: edge.column, rows: new Map() }).get(slot)!;
          for (const row of found) entry.rows.set(keyOf(pk, row), row);
        }
      }
    }
  }

  // Rows of another company are never deleted or changed here; finding one means the company cannot be removed alone.
  const otherCompany = (table: string, row: Row) => (companyColumns.get(table) ?? []).some((c) => row[c] !== null && row[c] !== undefined && row[c] !== entityId);
  for (const [table, rows] of plan.rows) {
    const crossing = [...rows.values()].filter((r) => otherCompany(table, r)).length;
    if (crossing) plan.blockers.push({ code: 'CROSS_COMPANY', table, count: crossing, message: `${crossing} ${humanize(table).toLowerCase()} record(s) also belong to another company.` });
  }
  for (const [slot, entry] of nullCandidates) {
    const owned = plan.rows.get(entry.table);
    const keep = [...entry.rows.entries()].filter(([key]) => !owned?.has(key)).map(([, row]) => row);
    if (!keep.length) continue;
    const crossing = keep.filter((r) => otherCompany(entry.table, r)).length;
    if (crossing) {
      plan.blockers.push({ code: 'CROSS_COMPANY', table: entry.table, count: crossing, message: `${crossing} ${humanize(entry.table).toLowerCase()} record(s) of another company refer to this company's records.` });
      continue;
    }
    plan.nullify.set(slot, { table: entry.table, column: entry.column, keys: keep.map((r) => Object.fromEntries((schema.pk.get(entry.table) ?? []).map((c) => [c, r[c]]))) });
  }

  // BLOCK rules: rows that refer to the company's records and would have to stay.
  for (const rule of blockRules.values()) {
    const refIds = [...(ids.get(rule.ref_table) ?? [])];
    if (!refIds.length) continue;
    const pk = schema.pk.get(rule.table_name) ?? [];
    let count = 0;
    for (const part of chunks(refIds)) {
      const found = await db.query(`SELECT ${pk.length ? pk.map(ident).join(', ') : ident(rule.column_name)} FROM ${ident(rule.table_name)} WHERE ${ident(rule.column_name)} IN (?)`, [part]);
      count += pk.length ? found.filter((r) => !plan.rows.get(rule.table_name)?.has(keyOf(pk, r))).length : found.length;
    }
    if (count) plan.blockers.push({ code: 'RULE', table: rule.table_name, count, message: rule.message });
  }

  // Lists of company ids kept in text columns.
  for (const rule of schema.rules.filter((r) => r.rule_code === 'CSV_LIST' || r.rule_code === 'JSON_LIST')) {
    const pk = schema.pk.get(rule.table_name) ?? [];
    if (!pk.length) continue;
    const found = await db.query(
      `SELECT ${[...new Set([...pk, rule.column_name])].map(ident).join(', ')} FROM ${ident(rule.table_name)} WHERE ${ident(rule.column_name)} LIKE ?`,
      [`%${entityId}%`],
    );
    for (const row of found) {
      const raw = String(row[rule.column_name] ?? '');
      let value: string | null;
      if (rule.rule_code === 'CSV_LIST') {
        const kept = raw.split(',').filter((v) => v && v !== entityId);
        value = kept.join(',');
      } else {
        let parsed: unknown;
        try { parsed = JSON.parse(raw); } catch { parsed = null; }
        if (!Array.isArray(parsed)) continue;
        const kept = parsed.filter((v: any) => v?.entityId !== entityId);
        value = kept.length ? JSON.stringify(kept) : null;
      }
      plan.lists.push({ table: rule.table_name, column: rule.column_name, rule: rule.rule_code, key: Object.fromEntries(pk.map((c) => [c, row[c]])), value });
    }
  }

  // Legal hold and statutory retention.
  if (entity.legal_hold) {
    plan.blockers.push({ code: 'LEGAL_HOLD', message: `The company is under a legal hold${entity.legal_hold_reason ? `: ${entity.legal_hold_reason}` : ''}. Lift the hold before deleting.` });
  }
  const [retention] = await db.query(
    `SELECT j.name, j.record_retention_years AS years,
       (SELECT MAX(x.journal_date) FROM journals x WHERE x.entity_id = ? AND x.status IN ('POSTED','REVERSED')) AS latest
     FROM jurisdictions j WHERE j.code = ?`, [entityId, entity.jurisdiction_code],
  );
  if (retention?.years && retention.latest) {
    const latest = String(retention.latest).slice(0, 10);
    const until = `${Number(latest.slice(0, 4)) + Number(retention.years)}${latest.slice(4)}`;
    if (until > new Date().toISOString().slice(0, 10)) {
      plan.blockers.push({
        code: 'RETENTION',
        message: `${retention.name} requires accounting records to be kept for ${retention.years} years. The latest posted journal is dated ${latest}, so the records must be kept until ${until}.`,
      });
    }
  }

  // Integrations still syncing would write into rows being removed.
  const connectionIds = [...(ids.get('connections') ?? [])];
  if (connectionIds.length) {
    const since = new Date(Date.now() - 2 * 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
    const [{ n }] = await db.query(`SELECT COUNT(*) AS n FROM sync_runs WHERE connection_id IN (?) AND status = 'RUNNING' AND started_at > ?`, [connectionIds, since]);
    if (Number(n)) plan.blockers.push({ code: 'SYNC_RUNNING', count: Number(n), message: 'An integration sync is running for the company. Wait for it to finish.' });
  }
  return plan;
}

/** Record counts by category and table, for the impact preview and the completion report. */
async function summarise(db: Queryable, schema: Schema, plan: Plan) {
  const [categories, tables] = await Promise.all([
    db.query('SELECT code, label, sort_order FROM company_data_categories ORDER BY sort_order'),
    db.query('SELECT table_name, category_code FROM company_data_tables'),
  ]);
  const categoryOf = new Map(tables.map((t) => [t.table_name, t.category_code]));
  const counts = new Map<string, number>();
  for (const [table, rows] of plan.rows) counts.set(table, rows.size);
  for (const [table, list] of plan.byValue) counts.set(table, (counts.get(table) ?? 0) + list.reduce((n, l) => n + l.count, 0));
  const byCategory = categories.map((c) => {
    const rows = [...counts.entries()].filter(([t, n]) => n && (categoryOf.get(t) ?? 'OTHER') === c.code)
      .map(([t, n]) => ({ table: t, label: humanize(t), count: n })).sort((a, b) => b.count - a.count);
    return { code: c.code, label: c.label, count: rows.reduce((n, r) => n + r.count, 0), tables: rows };
  }).filter((c) => c.count);
  const cleared = [...plan.nullify.values()].map((n) => ({ table: n.table, column: n.column, label: humanize(n.table), count: n.keys.length }));
  // Audit entries about the deleted records stay: the audit log is append-only and is the security record of who did what.
  let auditEntries = 0;
  const allIds = [...plan.rows.entries()].filter(([t]) => schema.columns.get(t)?.has('id')).flatMap(([, rows]) => [...rows.values()].map((r) => r.id).filter(Boolean));
  for (const part of chunks(allIds, 1000)) {
    const [{ n }] = await db.query('SELECT COUNT(*) AS n FROM audit_log WHERE tenant_id = ? AND subject_id IN (?)', [plan.entity.tenant_id, part]);
    auditEntries += Number(n);
  }
  return {
    total: [...counts.values()].reduce((n, v) => n + v, 0),
    tables: counts.size,
    categories: byCategory,
    references_cleared: cleared,
    lists_updated: plan.lists.length,
    retained: [
      { label: 'Audit log entries about the company and its records', count: auditEntries, reason: 'The audit log is append-only and is kept as the security record of who did what. It holds descriptions of actions, not the deleted records.' },
      { label: 'Deletion record', count: 1, reason: 'Who deleted the company, when, and how many records were removed. No financial records are kept in it.' },
    ],
  };
}

const StartBody = z.object({
  confirmName: z.string().min(1).max(200),
  acknowledged: z.literal(true),
  password: z.string().min(1).max(200),
});
const RetryBody = z.object({ password: z.string().min(1).max(200) });

@Injectable()
export class CompanyDeletionService implements OnModuleInit, OnModuleDestroy {
  private resume: NodeJS.Timeout | null = null;

  constructor(@Inject(DB) private db: Db) {}

  /** A job left queued or running when the API stopped is picked up again; its transaction never committed. */
  onModuleInit() {
    if (process.env.SCHEDULER_DISABLED) return;
    // Jobs a restart interrupted resume shortly after start-up; cancelled if the app stops first.
    this.resume = setTimeout(() => {
      this.db.query(`SELECT id FROM company_deletion_jobs WHERE status_code IN ('QUEUED','RUNNING')`)
        .then((jobs) => { for (const j of jobs) void this.run(j.id); })
        .catch((e) => console.error('Company deletion resume', e));
    }, 2000).unref();
  }

  onModuleDestroy() {
    if (this.resume) clearTimeout(this.resume);
  }

  private async assertDeleter(actor: Actor, entityId: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    if (!actor.permissions.includes('entities.delete')) throw new ForbiddenException('Deleting a company needs the organisation permission to delete companies.');
    return entity;
  }

  private async reauthenticate(actor: Actor, password: string, entityId: string) {
    const [user] = await this.db.query('SELECT password_hash FROM users WHERE id = ? AND is_active = 1', [actor.id]);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      await audit(this.db, actor, 'entity.delete_reauth_failed', 'entity', entityId);
      throw new ForbiddenException('The password is not correct.');
    }
  }

  async impact(actor: Actor, entityId: string) {
    const entity = await this.assertDeleter(actor, entityId);
    const schema = await loadSchema(this.db);
    const plan = await buildPlan(this.db, schema, entity);
    const summary = await summarise(this.db, schema, plan);
    const [users, active] = await Promise.all([
      this.db.query(
        `SELECT COUNT(*) AS n FROM users u WHERE u.tenant_id = ? AND u.is_active = 1
           AND (u.all_entities = 1 OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = ?))`, [actor.tenantId, entityId],
      ),
      this.db.query(`SELECT id, status_code FROM company_deletion_jobs WHERE deleted_company_id = ? AND status_code IN ('QUEUED','RUNNING')`, [entityId]),
    ]);
    return {
      company: { id: entity.id, name: entity.name, legal_name: entity.legal_name, registration_number: entity.registration_number, jurisdiction_code: entity.jurisdiction_code, functional_currency: entity.functional_currency, status_code: entity.status_code },
      ...summary,
      blockers: plan.blockers,
      can_delete: !plan.blockers.length && !active.length,
      active_job: active[0] ?? null,
      kept: [
        { label: 'Users with access', count: Number(users[0].n), reason: 'People are kept; they only lose access to this company.' },
        { label: 'Organisation chart of accounts, parties, items and settings', count: null, reason: 'Shared by every company in the organisation.' },
      ],
      file_storage: 'Uploaded statement files are held in the database with their import and are removed with it. No separate file store is configured.',
    };
  }

  async start(actor: Actor, entityId: string, body: unknown) {
    const input = parse(StartBody, body);
    const entity = await this.assertDeleter(actor, entityId);
    if (input.confirmName.trim() !== entity.name) throw new UnprocessableEntityException('The name typed does not match the company name.');
    await this.reauthenticate(actor, input.password, entityId);
    const [active] = await this.db.query(`SELECT id FROM company_deletion_jobs WHERE deleted_company_id = ? AND status_code IN ('QUEUED','RUNNING')`, [entityId]);
    if (active) throw new ConflictException('A deletion of this company is already in progress.');
    const schema = await loadSchema(this.db);
    const plan = await buildPlan(this.db, schema, entity);
    if (plan.blockers.length) throw new ConflictException({ message: 'The company cannot be deleted yet.', blockers: plan.blockers });
    const summary = await summarise(this.db, schema, plan);
    const id = crypto.randomUUID();
    await this.db.run(
      `INSERT INTO company_deletion_jobs (id, tenant_id, deleted_company_id, company_name, status_code, stage, impact_json, requested_by, requested_by_name, created_at)
       VALUES (?, ?, ?, ?, 'QUEUED', 'Queued', ?, ?, ?, ?)`,
      [id, actor.tenantId, entityId, entity.name, JSON.stringify(summary), actor.id, actor.name, timestamp()],
    );
    await audit(this.db, actor, 'entity.delete_requested', 'entity', entityId, { job: id, name: entity.name, records: summary.total });
    void this.run(id);
    return this.job(actor, id);
  }

  async retry(actor: Actor, jobId: string, body: unknown) {
    const { password } = parse(RetryBody, body);
    const job = await this.loadJob(actor, jobId);
    if (job.status_code !== 'FAILED') throw new ConflictException('Only a failed deletion can be retried.');
    if (!actor.permissions.includes('entities.delete')) throw new ForbiddenException('Deleting a company needs the organisation permission to delete companies.');
    await this.reauthenticate(actor, password, job.deleted_company_id);
    await this.db.run(`UPDATE company_deletion_jobs SET status_code = 'QUEUED', stage = 'Queued for retry', error_text = NULL, progress_percent = 0 WHERE id = ?`, [jobId]);
    await audit(this.db, actor, 'entity.delete_retried', 'entity', job.deleted_company_id, { job: jobId });
    void this.run(jobId);
    return this.job(actor, jobId);
  }

  private async loadJob(actor: Actor, jobId: string) {
    const [job] = await this.db.query('SELECT * FROM company_deletion_jobs WHERE id = ? AND tenant_id = ?', [jobId, actor.tenantId]);
    // Restricted administrators see only jobs for companies they could reach, or that they started.
    if (!job || (actor.entityIds && !actor.entityIds.includes(job.deleted_company_id) && job.requested_by !== actor.id)) throw new NotFoundException('Deletion job not found.');
    return job;
  }

  async job(actor: Actor, jobId: string) {
    const job = await this.loadJob(actor, jobId);
    const [status] = await this.db.query('SELECT label, is_final FROM company_deletion_job_statuses WHERE code = ?', [job.status_code]);
    return {
      id: job.id, company_id: job.deleted_company_id, company_name: job.company_name, status_code: job.status_code, status_label: status?.label ?? job.status_code,
      is_final: Boolean(status?.is_final), stage: job.stage, progress_percent: Number(job.progress_percent), attempts: Number(job.attempts),
      impact: job.impact_json ? JSON.parse(job.impact_json) : null, report: job.report_json ? JSON.parse(job.report_json) : null, error: job.error_text,
      requested_by_name: job.requested_by_name, created_at: job.created_at, started_at: job.started_at, finished_at: job.finished_at,
    };
  }

  async jobs(actor: Actor) {
    const rows = await this.db.query(
      `SELECT j.id, j.deleted_company_id, j.company_name, j.status_code, s.label AS status_label, j.progress_percent, j.requested_by, j.requested_by_name, j.created_at, j.finished_at
       FROM company_deletion_jobs j JOIN company_deletion_job_statuses s ON s.code = j.status_code WHERE j.tenant_id = ? ORDER BY j.created_at DESC LIMIT 50`, [actor.tenantId],
    );
    return rows.filter((j) => !actor.entityIds || actor.entityIds.includes(j.deleted_company_id) || j.requested_by === actor.id);
  }

  private stage(jobId: string, stage: string, progress: number) {
    return this.db.run('UPDATE company_deletion_jobs SET stage = ?, progress_percent = ? WHERE id = ?', [stage, progress, jobId]);
  }

  /** Runs one job to a final state. Safe to call again for the same job: a second run finds it final or redoes it whole. */
  async run(jobId: string) {
    const [job] = await this.db.query('SELECT * FROM company_deletion_jobs WHERE id = ?', [jobId]);
    if (!job || !['QUEUED', 'RUNNING'].includes(job.status_code)) return;
    const claimed = await this.db.run(
      `UPDATE company_deletion_jobs SET status_code = 'RUNNING', attempts = attempts + 1, started_at = COALESCE(started_at, ?), stage = 'Starting', progress_percent = 1
       WHERE id = ? AND status_code = ?`, [timestamp(), jobId, job.status_code],
    );
    if (!claimed) return;
    const actor = { id: job.requested_by, tenantId: job.tenant_id, name: job.requested_by_name };
    const started = Date.now();
    try {
      const report = await this.db.tx(async (tx) => {
        await this.stage(jobId, 'Locking the company', 5);
        const [entity] = await tx.query('SELECT * FROM legal_entities WHERE id = ? AND tenant_id = ? FOR UPDATE', [job.deleted_company_id, job.tenant_id]);
        if (!entity) return { already_deleted: true };
        await this.stage(jobId, 'Mapping dependent records', 10);
        const schema = await loadSchema(tx);
        const plan = await buildPlan(tx, schema, entity);
        if (plan.blockers.length) {
          const error: any = new Error(plan.blockers.map((b) => b.message).join(' '));
          error.blocked = true;
          throw error;
        }
        const summary = await summarise(tx, schema, plan);
        await this.execute(tx, schema, plan, (stage, progress) => this.stage(jobId, stage, progress));
        await audit(tx, actor, 'entity.deleted', 'entity', entity.id, { job: jobId, name: entity.name, records: summary.total, tables: summary.tables });
        return { ...summary, verified: true };
      });
      await this.stage(jobId, 'Clearing caches', 97);
      const ai = await this.purgeAiIndex(job.tenant_id, job.deleted_company_id);
      const final = { ...report, ai_index: ai, duration_ms: Date.now() - started };
      await this.db.run(
        `UPDATE company_deletion_jobs SET status_code = 'COMPLETED', stage = 'verified, no record refers to the company', progress_percent = 100, report_json = ?, finished_at = ? WHERE id = ?`,
        [JSON.stringify(final), timestamp(), jobId],
      );
    } catch (error: any) {
      const message = String(error?.sqlMessage ?? error?.message ?? error).slice(0, 2000);
      await this.db.run(
        `UPDATE company_deletion_jobs SET status_code = ?, stage = ?, error_text = ?, finished_at = ? WHERE id = ?`,
        [error?.blocked ? 'BLOCKED' : 'FAILED', error?.blocked ? 'Blocked; nothing was deleted' : 'Rolled back; nothing was deleted', message, timestamp(), jobId],
      ).catch(() => {});
      await audit(this.db, actor, error?.blocked ? 'entity.delete_blocked' : 'entity.delete_failed', 'entity', job.deleted_company_id, { job: jobId, error: message }).catch(() => {});
    }
  }

  /** Inside the caller's transaction: clear links, rewrite id lists, delete, then prove nothing points at a deleted row. */
  private async execute(tx: Queryable, schema: Schema, plan: Plan, progress: (stage: string, percent: number) => Promise<unknown>) {
    // Session settings stay with the pooled connection, so they are always put back, whatever happens.
    await tx.run('SET @finai_company_purge = ?', [plan.entity.id]);
    await tx.run('SET FOREIGN_KEY_CHECKS = 0');
    try {
      await progress('Clearing links from shared records', 15);
      for (const n of plan.nullify.values()) {
        const pk = schema.pk.get(n.table)!;
        for (const part of chunks(n.keys)) {
          await tx.run(`UPDATE ${ident(n.table)} SET ${ident(n.column)} = NULL WHERE (${pk.map(ident).join(', ')}) IN (?)`, [part.map((k) => pk.map((c) => k[c]))]);
        }
      }
      for (const l of plan.lists) {
        const pk = Object.keys(l.key);
        await tx.run(`UPDATE ${ident(l.table)} SET ${ident(l.column)} = ? WHERE ${pk.map((c) => `${ident(c)} = ?`).join(' AND ')}`, [l.value, ...pk.map((c) => l.key[c])]);
      }
      const tables = [...plan.rows.keys()].filter((t) => t !== ENTITY_TABLE);
      let done = 0;
      for (const table of tables) {
        const pk = schema.pk.get(table)!;
        const keys = [...plan.rows.get(table)!.values()].map((r) => pk.map((c) => r[c]));
        for (const part of chunks(keys)) {
          const where = pk.length === 1 ? `${ident(pk[0])} IN (?)` : `(${pk.map(ident).join(', ')}) IN (?)`;
          await tx.run(`DELETE FROM ${ident(table)} WHERE ${where}`, [pk.length === 1 ? part.map((k) => k[0]) : part]);
        }
        done += 1;
        await progress(`Deleting ${humanize(table).toLowerCase()}`, 20 + Math.round((done / Math.max(1, tables.length)) * 65));
      }
      for (const [table, list] of plan.byValue) {
        for (const l of list) await tx.run(`DELETE FROM ${ident(table)} WHERE ${ident(l.column)} IN (?)`, [l.values]);
      }
      await tx.run(`DELETE FROM ${ident(ENTITY_TABLE)} WHERE id = ?`, [plan.entity.id]);

      await progress('Verifying', 90);
      const problems: string[] = [];
      for (const [table, rows] of plan.rows) {
        if (!schema.columns.get(table)?.has('id')) continue;
        const deleted = [...rows.values()].map((r) => r.id);
        for (const edge of schema.edges.filter((e) => e.refTable === table && e.refColumn === 'id')) {
          for (const part of chunks(deleted)) {
            const [{ n }] = await tx.query(`SELECT COUNT(*) AS n FROM ${ident(edge.table)} WHERE ${ident(edge.column)} IN (?)`, [part]);
            if (Number(n)) problems.push(`${n} row(s) of ${edge.table}.${edge.column} still refer to deleted ${table}`);
          }
        }
      }
      // Any column holding company ids, with or without a foreign key, must no longer name this company.
      for (const [table, cols] of schema.columns) {
        if (table === 'company_deletion_jobs') continue;
        for (const col of cols) {
          if (!/(^|_)entity_id$/.test(col)) continue;
          const [{ n }] = await tx.query(`SELECT COUNT(*) AS n FROM ${ident(table)} WHERE ${ident(col)} = ?`, [plan.entity.id]);
          if (Number(n)) problems.push(`${n} row(s) of ${table}.${col} still name the company`);
        }
      }
      if (problems.length) throw new Error(`Verification failed, so nothing was deleted: ${problems.slice(0, 10).join('; ')}`);
    } finally {
      await tx.run('SET FOREIGN_KEY_CHECKS = 1');
      await tx.run('SET @finai_company_purge = NULL');
    }
  }

  /** The AI service keeps an in-memory index; it is told to drop the company's passages. */
  private async purgeAiIndex(tenantId: string, entityId: string) {
    const url = process.env.AI_URL || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8002';
    try {
      const res = await fetch(`${url}/rag/purge`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant_id: tenantId, entity_id: entityId }), signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { status: 'failed', detail: `AI service answered ${res.status}` };
      const body = await res.json();
      return { status: 'cleared', removed: Number(body.removed ?? 0) };
    } catch {
      return { status: 'unreachable', detail: 'The AI service did not answer. Its index is held in memory, so the company\'s passages are gone once it restarts.' };
    }
  }
}

@Controller()
export class CompanyDeletionController {
  constructor(@Inject(CompanyDeletionService) private s: CompanyDeletionService) {}

  @Get('companies/:id/deletion-impact') @RequirePermission('entities.delete')
  impact(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.impact(a, id); }

  @Post('companies/:id/deletion-jobs') @HttpCode(202) @RequirePermission('entities.delete')
  start(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.start(a, id, b); }

  @Get('company-deletion-jobs') @RequirePermission('entities.delete')
  jobs(@CurrentActor() a: Actor) { return this.s.jobs(a); }

  @Get('company-deletion-jobs/:jobId') @RequirePermission('entities.delete')
  job(@CurrentActor() a: Actor, @Param('jobId') id: string) { return this.s.job(a, id); }

  @Post('company-deletion-jobs/:jobId/retry') @HttpCode(202) @RequirePermission('entities.delete')
  retry(@CurrentActor() a: Actor, @Param('jobId') id: string, @Body() b: unknown) { return this.s.retry(a, id, b); }
}
