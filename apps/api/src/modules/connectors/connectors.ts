import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Req, Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, loadActor, Public, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { AutomationService } from '../intelligence/automation.js';
import { featureProblem } from '../platform/billing-rules.js';
import { randomToken, seal, sha256, unseal } from '../platform/crypto.js';
import { ImportsService, type Row } from '../platform/imports.js';
import { appUrl } from '../platform/security.js';
import { ADAPTERS, type AdapterContext, oauthClientFor, pick, type SourceRecord } from './adapters.js';
import { request, SyncError } from './http.js';

const MAX_FILE_CHARS = 14_000_000;
const settingsValue = z.record(z.string(), z.string().max(500));
const CreateBody = z.object({ connectorCode: z.string().min(1).max(24), name: z.string().trim().min(1).max(96), entityId: z.string().optional().nullable(), settings: settingsValue.default({}) });
const UpdateBody = z.object({ name: z.string().trim().min(1).max(96).optional(), entityId: z.string().optional().nullable(), settings: settingsValue.optional() });
const CredentialsBody = z.object({ values: z.record(z.string(), z.string().max(4000)) });
const DatasetBody = z.object({
  isEnabled: z.boolean(), frequencyCode: z.string().min(1).max(16), autoCommit: z.boolean().default(true),
  // Left out, the stored source and mapping stay as they are.
  sourceConfig: z.record(z.string(), z.string().max(500)).optional(), fieldMap: z.record(z.string(), z.string().max(190)).optional(),
});
const SyncBody = z.object({ mode: z.enum(['FULL', 'INCREMENTAL']).optional() });
const UploadBody = z.object({
  fileName: z.string().trim().min(1).max(190), content: z.string().min(1).max(MAX_FILE_CHARS), encoding: z.enum(['text', 'base64']).default('text'),
  entityId: z.string().optional().nullable(), preview: z.boolean().default(false),
});
const ValueMapBody = z.object({ column: z.string().min(1).max(32), source: z.string().min(1).max(190), target: z.string().trim().min(1).max(64) });
const FeedQuery = z.object({
  entityId: z.string().min(1), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

const AMOUNT_COLUMNS = new Set(['debit', 'credit', 'close']);
type Trigger = 'MANUAL' | 'SCHEDULE' | 'RETRY' | 'INITIAL' | 'UPLOAD' | 'TEST' | 'FEED' | 'WEBHOOK';

/** Formats a value for its column without changing what it is: dates to YYYY-MM-DD, amounts without separators. */
function normalise(column: string, value: string) {
  const v = value.trim();
  if (column === 'date') {
    if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    if (/^\d{4}-\d{2}-\d{2}[T ]/.test(v)) return v.slice(0, 10);
    return v;
  }
  if (AMOUNT_COLUMNS.has(column)) {
    const t = v.replace(/[\s,]/g, '');
    return /^\d+\.\d*?0+$/.test(t) ? t.replace(/\.?0+$/, '') : t;
  }
  return v;
}

const parseJson = (s: string | null, fallback: any) => {
  if (!s) return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
};

@Injectable()
export class ConnectorsService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(ImportsService) private imports: ImportsService,
    @Inject(AutomationService) automation: AutomationService,
  ) {
    automation.registerJob('SYNC_CONNECTORS', () => this.runDue());
  }

  // ---------------------------------------------------------------- catalogue and connections

  async catalog(actor: Actor) {
    const [types, datasets, priorities, frequencies, targets, counts] = await Promise.all([
      this.db.query('SELECT * FROM connector_types WHERE is_enabled = 1 ORDER BY sort_order'),
      this.db.query('SELECT d.*, t.label AS target_label, t.columns_spec, t.needs_entity FROM connector_datasets d JOIN sync_targets t ON t.code = d.target_code ORDER BY d.connector_code, d.sort_order'),
      this.db.query('SELECT * FROM connector_priorities ORDER BY sort_order'),
      this.db.query('SELECT * FROM sync_frequencies ORDER BY sort_order'),
      this.db.query('SELECT * FROM sync_targets ORDER BY sort_order'),
      this.db.query(`SELECT connector_code, COUNT(*) AS n, MAX(last_success_at) AS last_success_at FROM connections WHERE tenant_id = ? AND status <> 'DISCONNECTED' GROUP BY connector_code`, [actor.tenantId]),
    ]);
    const enabled = await Promise.all(types.map((t) => featureProblem(this.db, actor.tenantId, t.module_code)));
    return {
      priorities, frequencies, targets,
      connectors: types.map((t, i) => ({
        code: t.code, slug: t.slug, label: t.label, category: t.category, acquisition_method: t.acquisition_method, priority_code: t.priority_code,
        auth_kind: t.auth_kind, direction: t.direction, supports_incremental: Boolean(t.supports_incremental), supports_schedule: Boolean(t.supports_schedule),
        settings_spec: JSON.parse(t.settings_spec), credential_spec: JSON.parse(t.credential_spec), availability_note: t.availability_note, adapter: t.adapter,
        oauth: Boolean(t.oauth_spec), in_plan: !enabled[i], connections: Number(counts.find((c) => c.connector_code === t.code)?.n ?? 0),
        last_success_at: counts.find((c) => c.connector_code === t.code)?.last_success_at ?? null,
        datasets: datasets.filter((d) => d.connector_code === t.code).map((d) => ({
          code: d.code, label: d.label, target_code: d.target_code, target_label: d.target_label, columns: String(d.columns_spec).split(',').filter(Boolean),
          needs_entity: Boolean(d.needs_entity), source_spec: JSON.parse(d.source_spec), default_map: JSON.parse(d.default_map),
        })),
      })),
    };
  }

  private async connectorType(code: string) {
    const [type] = await this.db.query('SELECT * FROM connector_types WHERE code = ? AND is_enabled = 1', [code]);
    if (!type) throw new NotFoundException('This connector is not available.');
    return type;
  }

  private async planCheck(tenantId: string, type: any) {
    const problem = await featureProblem(this.db, tenantId, type.module_code);
    if (problem) throw new HttpException(problem, 403);
  }

  private async load(actor: Actor, id: string, db: Queryable = this.db) {
    const [row] = await db.query('SELECT * FROM connections WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || (row.entity_id && !canAccessEntity(actor, row.entity_id))) throw new NotFoundException('Connection not found.');
    return row;
  }

  private validateSettings(type: any, settings: Record<string, string>) {
    const spec: any[] = JSON.parse(type.settings_spec);
    const unknown = Object.keys(settings).filter((k) => !spec.some((s) => s.key === k));
    if (unknown.length) throw new UnprocessableEntityException(`Unknown settings: ${unknown.join(', ')}.`);
    for (const s of spec) {
      const v = (settings[s.key] ?? '').trim();
      if (s.type === 'select' && v && !s.choices.some((c: any) => c.value === v)) throw new UnprocessableEntityException(`${s.label}: choose one of the listed options.`);
      if (s.type === 'url' && v && !/^https?:\/\/\S+$/.test(v)) throw new UnprocessableEntityException(`${s.label} must start with http:// or https://.`);
      if (s.type === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new UnprocessableEntityException(`${s.label} must be a date.`);
    }
  }

  private missingSettings(type: any, settings: Record<string, string>) {
    return (JSON.parse(type.settings_spec) as any[]).filter((s) => s.required && !(settings[s.key] ?? '').trim()).map((s) => s.label as string);
  }

  async list(actor: Actor, connectorCode?: string) {
    const rows = await this.db.query(
      `SELECT c.id, c.connector_code, c.name, c.status, c.entity_id, e.name AS entity_name, c.last_test_at, c.last_test_ok, c.last_success_at, c.created_at,
         (SELECT r.status FROM sync_runs r WHERE r.connection_id = c.id AND r.trigger_code <> 'TEST' ORDER BY r.started_at DESC LIMIT 1) AS last_run_status
       FROM connections c LEFT JOIN legal_entities e ON e.id = c.entity_id WHERE c.tenant_id = ? ${connectorCode ? 'AND c.connector_code = ?' : ''} ORDER BY c.created_at`,
      [actor.tenantId, ...(connectorCode ? [connectorCode] : [])],
    );
    return rows.filter((r) => !r.entity_id || canAccessEntity(actor, r.entity_id));
  }

  async create(actor: Actor, input: z.infer<typeof CreateBody>) {
    const type = await this.connectorType(input.connectorCode);
    await this.planCheck(actor.tenantId, type);
    if (input.entityId) await loadEntity(this.db, actor, input.entityId);
    this.validateSettings(type, input.settings);
    if ((await this.db.query('SELECT id FROM connections WHERE tenant_id = ? AND name = ?', [actor.tenantId, input.name])).length) throw new ConflictException('A connection with this name exists.');
    const id = crypto.randomUUID();
    const defs = await this.db.query('SELECT code, default_map FROM connector_datasets WHERE connector_code = ? ORDER BY sort_order', [type.code]);
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO connections (id, tenant_id, entity_id, connector_code, name, settings, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId ?? null, type.code, input.name, JSON.stringify(input.settings), actor.id, timestamp(), timestamp()],
      );
      for (const d of defs) {
        await tx.run('INSERT INTO connection_datasets (connection_id, dataset_code, is_enabled, source_config, field_map) VALUES (?, ?, 0, ?, ?)', [id, d.code, '{}', d.default_map]);
      }
      await audit(tx, actor, 'connection.created', 'connection', id, { connector: type.code, name: input.name });
    });
    return this.get(actor, id);
  }

  async get(actor: Actor, id: string) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    const [datasets, maps, runs] = await Promise.all([
      this.db.query(
        `SELECT cd.*, d.label, d.target_code, d.source_spec, d.default_map, t.label AS target_label, t.columns_spec, t.needs_entity, f.label AS frequency_label
         FROM connection_datasets cd JOIN connector_datasets d ON d.connector_code = ? AND d.code = cd.dataset_code JOIN sync_targets t ON t.code = d.target_code
         JOIN sync_frequencies f ON f.code = cd.frequency_code WHERE cd.connection_id = ? ORDER BY d.sort_order`, [c.connector_code, id],
      ),
      this.db.query('SELECT column_name, source_value, target_value FROM connection_value_maps WHERE connection_id = ? ORDER BY column_name, source_value', [id]),
      this.runs(actor, id, 15),
    ]);
    const credentials = c.credentials_enc ? JSON.parse(unseal(c.credentials_enc)) : {};
    return {
      id: c.id, connector_code: c.connector_code, connector_label: type.label, name: c.name, status: c.status, entity_id: c.entity_id,
      settings: JSON.parse(c.settings), missing_settings: this.missingSettings(type, JSON.parse(c.settings)),
      // Secrets never leave the server; the screen only learns which are set.
      credentials_set: Object.fromEntries((JSON.parse(type.credential_spec) as any[]).map((s) => [s.key, Boolean(credentials[s.key])])),
      credentials_updated_at: c.credentials_updated_at, has_feed_token: Boolean(c.feed_token_hash),
      feed_url: type.adapter === 'feed' ? `${appUrl()}/api/feeds/powerbi` : null,
      oauth_ready: Boolean(type.oauth_spec) && Boolean(oauthClientFor({ credentials, oauthClient: () => this.platformClient(type) })),
      last_test_at: c.last_test_at, last_test_ok: c.last_test_ok === null ? null : Boolean(c.last_test_ok), last_test_message: c.last_test_message,
      last_success_at: c.last_success_at, created_at: c.created_at, disconnected_at: c.disconnected_at,
      datasets: datasets.map((d) => ({
        code: d.dataset_code, label: d.label, target_code: d.target_code, target_label: d.target_label, columns: String(d.columns_spec).split(',').filter(Boolean),
        needs_entity: Boolean(d.needs_entity), is_enabled: Boolean(d.is_enabled), frequency_code: d.frequency_code, frequency_label: d.frequency_label,
        auto_commit: Boolean(d.auto_commit), source_spec: JSON.parse(d.source_spec), source_config: parseJson(d.source_config, {}), field_map: parseJson(d.field_map, {}),
        default_map: JSON.parse(d.default_map), next_run_at: d.next_run_at, cursor_value: d.cursor_value, initial_done: Boolean(d.initial_done), last_success_at: d.last_success_at,
      })),
      value_maps: maps, runs,
    };
  }

  private requireLive(c: any) {
    if (c.status === 'DISCONNECTED') throw new ConflictException('This connection is disconnected. Enter its credentials again to reconnect.');
  }

  async update(actor: Actor, id: string, input: z.infer<typeof UpdateBody>) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    if (input.entityId) await loadEntity(this.db, actor, input.entityId);
    if (input.settings) this.validateSettings(type, input.settings);
    if (input.name && input.name !== c.name && (await this.db.query('SELECT id FROM connections WHERE tenant_id = ? AND name = ?', [actor.tenantId, input.name])).length) {
      throw new ConflictException('A connection with this name exists.');
    }
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE connections SET name = ?, entity_id = ?, settings = ?, updated_at = ? WHERE id = ?', [
        input.name ?? c.name, input.entityId === undefined ? c.entity_id : input.entityId, input.settings ? JSON.stringify(input.settings) : c.settings, timestamp(), id,
      ]);
      await audit(tx, actor, 'connection.updated', 'connection', id, { name: input.name, settings: input.settings ? Object.keys(input.settings) : undefined });
    });
    return this.get(actor, id);
  }

  /** Replaces the named secrets and keeps the rest. An empty value removes that secret. The values are never shown again. */
  async setCredentials(actor: Actor, id: string, input: z.infer<typeof CredentialsBody>) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    const keys = (JSON.parse(type.credential_spec) as any[]).map((s) => s.key);
    const unknown = Object.keys(input.values).filter((k) => !keys.includes(k));
    if (unknown.length) throw new UnprocessableEntityException(`Unknown credentials: ${unknown.join(', ')}.`);
    await this.saveCredentials(actor, c, input.values, 'connection.credentials_rotated');
    return this.get(actor, id);
  }

  private async saveCredentials(actor: Pick<Actor, 'id' | 'tenantId' | 'name'>, c: any, values: Record<string, string>, action: string) {
    const current = c.credentials_enc ? JSON.parse(unseal(c.credentials_enc)) : {};
    for (const [k, v] of Object.entries(values)) {
      if (v.trim()) current[k] = v.trim();
      else delete current[k];
    }
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE connections SET credentials_enc = ?, credentials_updated_at = ?, status = IF(status = 'DISCONNECTED', 'NEW', status), disconnected_at = NULL, updated_at = ? WHERE id = ?`,
        [Object.keys(current).length ? seal(JSON.stringify(current)) : null, timestamp(), timestamp(), c.id],
      );
      await audit(tx, actor, action, 'connection', c.id, { keys: Object.keys(values) });
    });
  }

  /** Stops every sync, forgets the credentials and the feed token. History and imported data stay. */
  async disconnect(actor: Actor, id: string) {
    const c = await this.load(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE connections SET status = 'DISCONNECTED', credentials_enc = NULL, feed_token_hash = NULL, oauth_state = NULL, disconnected_at = ?, updated_at = ? WHERE id = ?`,
        [timestamp(), timestamp(), id],
      );
      await tx.run('UPDATE connection_datasets SET is_enabled = 0, next_run_at = NULL WHERE connection_id = ?', [id]);
      await tx.run(`UPDATE sync_runs SET next_retry_at = NULL WHERE connection_id = ? AND status = 'FAILED'`, [id]);
      await audit(tx, actor, 'connection.disconnected', 'connection', id, { name: c.name });
    });
    return this.get(actor, id);
  }

  // ---------------------------------------------------------------- OAuth sign-in

  private platformClient(type: any) {
    const env = parseJson(type.oauth_spec, {})?.client_env;
    const id = env ? process.env[`${env}_CLIENT_ID`] : undefined;
    const secret = env ? process.env[`${env}_CLIENT_SECRET`] : undefined;
    return id && secret ? { id, secret } : null;
  }

  private oauthUrls(type: any, settings: Record<string, string>) {
    const spec = JSON.parse(type.oauth_spec);
    const dc = (JSON.parse(type.settings_spec) as any[]).find((s) => s.key === 'data_center')?.choices?.find((c: any) => c.value === settings.data_center);
    const fill = (u: string) => u.replace('{accounts}', dc?.accounts ?? '');
    if (spec.authorize.includes('{accounts}') && !dc) throw new UnprocessableEntityException('Choose the data centre first.');
    return { spec, authorize: fill(spec.authorize), token: fill(spec.token) };
  }

  private redirectUri = () => `${appUrl()}/api/connections/oauth/callback`;

  async oauthStart(actor: Actor, id: string) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    if (!type.oauth_spec) throw new UnprocessableEntityException('This connector does not sign in with OAuth.');
    const credentials = c.credentials_enc ? JSON.parse(unseal(c.credentials_enc)) : {};
    const client = oauthClientFor({ credentials, oauthClient: () => this.platformClient(type) });
    if (!client) throw new UnprocessableEntityException(`Sign-in with ${type.label} is not set up: enter a client ID and secret for this connection, or ask the platform operator to configure one.`);
    const { spec, authorize } = this.oauthUrls(type, JSON.parse(c.settings));
    const state = randomToken(32).slice(0, 43);
    await this.db.run('UPDATE connections SET oauth_state = ?, updated_at = ? WHERE id = ?', [state, timestamp(), id]);
    const query = new URLSearchParams({ response_type: 'code', client_id: client.id, redirect_uri: this.redirectUri(), scope: spec.scope, state, ...(spec.extra ?? {}) });
    return { url: `${authorize}?${query}` };
  }

  /** The provider sends the browser back here. The one-time state finds the connection, so no session is needed. */
  async oauthCallback(res: any, query: any) {
    const state = typeof query.state === 'string' ? query.state : '';
    const [c] = state.length === 43 ? await this.db.query('SELECT * FROM connections WHERE oauth_state = ?', [state]) : [];
    if (!c) return res.status(400).send('This sign-in link has expired. Start again from FinanceAI.');
    await this.db.run('UPDATE connections SET oauth_state = NULL WHERE id = ?', [c.id]);
    const type = await this.connectorType(c.connector_code);
    const back = `${appUrl()}/integrations/${type.slug}?connection=${c.id}`;
    if (query.error || typeof query.code !== 'string') return res.redirect(`${back}&oauth=${encodeURIComponent(String(query.error ?? 'cancelled'))}`);
    const credentials = c.credentials_enc ? JSON.parse(unseal(c.credentials_enc)) : {};
    const client = oauthClientFor({ credentials, oauthClient: () => this.platformClient(type) })!;
    const { token } = this.oauthUrls(type, JSON.parse(c.settings));
    const creator = await loadActor(this.db, c.created_by);
    try {
      const body = new URLSearchParams({ grant_type: 'authorization_code', code: query.code, redirect_uri: this.redirectUri(), client_id: client.id, client_secret: client.secret });
      const result = JSON.parse((await request(token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, await this.httpOptions())).text);
      if (!result.refresh_token) throw new Error(result.error ?? 'no refresh token was issued');
      await this.saveCredentials(creator ?? { id: c.created_by, tenantId: c.tenant_id, name: 'OAuth sign-in' }, c, { refresh_token: result.refresh_token }, 'connection.signed_in');
      return res.redirect(`${back}&oauth=ok`);
    } catch (error) {
      return res.redirect(`${back}&oauth=${encodeURIComponent((error as Error).message.slice(0, 200))}`);
    }
  }

  // ---------------------------------------------------------------- datasets and mapping

  async setDataset(actor: Actor, id: string, code: string, input: z.infer<typeof DatasetBody>) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    const [dataset] = await this.db.query(
      'SELECT d.*, t.columns_spec, t.direction FROM connector_datasets d JOIN sync_targets t ON t.code = d.target_code WHERE d.connector_code = ? AND d.code = ?', [c.connector_code, code],
    );
    if (!dataset) throw new NotFoundException('Dataset not found.');
    const [frequency] = await this.db.query('SELECT * FROM sync_frequencies WHERE code = ?', [input.frequencyCode]);
    if (!frequency) throw new UnprocessableEntityException('Unknown frequency.');
    if (frequency.minutes && !type.supports_schedule) throw new UnprocessableEntityException(`${type.label} runs when you upload or refresh, not on a schedule.`);
    const [current] = await this.db.query('SELECT source_config, field_map FROM connection_datasets WHERE connection_id = ? AND dataset_code = ?', [id, code]);
    const fieldMap = input.fieldMap ?? parseJson(current.field_map, {});
    const sourceConfig = input.sourceConfig ?? parseJson(current.source_config, {});
    const columns = String(dataset.columns_spec).split(',').filter(Boolean);
    const extra = Object.keys(fieldMap).filter((k) => !columns.includes(k));
    if (extra.length) throw new UnprocessableEntityException(`Not a column of ${code}: ${extra.join(', ')}.`);
    const next = frequency.minutes && input.isEnabled ? new Date(Date.now() + 60_000).toISOString().slice(0, 23).replace('T', ' ') : null;
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE connection_datasets SET is_enabled = ?, frequency_code = ?, auto_commit = ?, source_config = ?, field_map = ?, next_run_at = ? WHERE connection_id = ? AND dataset_code = ?`,
        [input.isEnabled, input.frequencyCode, input.autoCommit, JSON.stringify(sourceConfig), JSON.stringify(fieldMap), next, id, code],
      );
      await audit(tx, actor, 'connection.dataset_updated', 'connection', id, { dataset: code, enabled: input.isEnabled, frequency: input.frequencyCode });
    });
    return this.get(actor, id);
  }

  async setValueMap(actor: Actor, id: string, input: z.infer<typeof ValueMapBody>) {
    await this.load(actor, id);
    await this.db.run(
      'INSERT INTO connection_value_maps (connection_id, column_name, source_value, target_value) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE target_value = VALUES(target_value)',
      [id, input.column, input.source, input.target],
    );
    await audit(this.db, actor, 'connection.value_mapped', 'connection', id, input);
    return this.get(actor, id);
  }

  async removeValueMap(actor: Actor, id: string, column: string, source: string) {
    await this.load(actor, id);
    await this.db.run('DELETE FROM connection_value_maps WHERE connection_id = ? AND column_name = ? AND source_value = ?', [id, column, source]);
    return this.get(actor, id);
  }

  // ---------------------------------------------------------------- runs

  async runs(actor: Actor, id: string, limit = 50) {
    await this.load(actor, id);
    return this.db.query(
      `SELECT r.id, r.dataset_code, r.trigger_code, r.mode, r.status, r.attempt, r.next_retry_at, r.started_at, r.finished_at, r.records_read, r.records_new,
         r.records_skipped, r.records_changed, r.records_failed, r.reconciliation_status, r.import_batch_id, b.status AS batch_status, r.error, u.name AS started_by
       FROM sync_runs r LEFT JOIN import_batches b ON b.id = r.import_batch_id LEFT JOIN users u ON u.id = r.created_by
       WHERE r.connection_id = ? ORDER BY r.started_at DESC LIMIT ?`, [id, limit],
    );
  }

  async run(actor: Actor, runId: string) {
    const [r] = await this.db.query('SELECT * FROM sync_runs WHERE id = ? AND tenant_id = ?', [runId, actor.tenantId]);
    if (!r) throw new NotFoundException('Run not found.');
    await this.load(actor, r.connection_id);
    return { ...r, logs: await this.db.query('SELECT seq, level, message, created_at FROM sync_run_logs WHERE run_id = ? ORDER BY seq', [runId]) };
  }

  private async httpOptions() {
    return { timeoutSeconds: await getSetting(this.db, 'connector_timeout_seconds'), allowPrivate: (await getSetting(this.db, 'connector_allow_private_hosts')) === 1 };
  }

  private async startRun(c: any, dataset: string | null, trigger: Trigger, mode: string, by: string | null, attempt = 1, retryOf: string | null = null, cursor: string | null = null) {
    const id = crypto.randomUUID();
    await this.db.run(
      `INSERT INTO sync_runs (id, tenant_id, connection_id, dataset_code, trigger_code, mode, attempt, retry_of, started_at, cursor_before, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, c.tenant_id, c.id, dataset, trigger, mode, attempt, retryOf, timestamp(), cursor, by],
    );
    let seq = 0;
    const pending: Promise<unknown>[] = [];
    const log = (level: 'INFO' | 'WARN' | 'ERROR', message: string) => {
      pending.push(this.db.run('INSERT INTO sync_run_logs (run_id, seq, level, message, created_at) VALUES (?, ?, ?, ?, ?)', [id, ++seq, level, message.slice(0, 1000), timestamp()]));
    };
    return { id, log, flush: () => Promise.all(pending) };
  }

  private async context(c: any, type: any, dataset: any, cursor: string | null, log: AdapterContext['log'], file?: AdapterContext['file']): Promise<AdapterContext> {
    const options = await this.httpOptions();
    return {
      connectorType: type, settings: JSON.parse(c.settings), credentials: c.credentials_enc ? JSON.parse(unseal(c.credentials_enc)) : {},
      spec: dataset ? JSON.parse(dataset.source_spec) : {}, config: dataset ? parseJson(dataset.source_config, {}) : {}, cursor,
      maxRecords: await getSetting(this.db, 'sync_max_records'), file,
      http: (url, init = {}) => request(url, init, options), log, oauthClient: () => this.platformClient(type),
    };
  }

  async test(actor: Actor, id: string) {
    const c = await this.load(actor, id);
    this.requireLive(c);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    const missing = this.missingSettings(type, JSON.parse(c.settings));
    if (missing.length) throw new UnprocessableEntityException(`Fill in: ${missing.join(', ')}.`);
    const run = await this.startRun(c, null, 'TEST', 'TEST', actor.id);
    let ok = false;
    let message: string;
    try {
      message = await ADAPTERS[type.adapter].test(await this.context(c, type, null, null, run.log));
      ok = true;
      run.log('INFO', message);
    } catch (error) {
      message = error instanceof SyncError ? error.message : `Unexpected error: ${(error as Error).message}`;
      run.log('ERROR', message);
    }
    await run.flush();
    await this.db.run(`UPDATE sync_runs SET status = ?, finished_at = ?, error = ? WHERE id = ?`, [ok ? 'SUCCEEDED' : 'FAILED', timestamp(), ok ? null : message.slice(0, 1000), run.id]);
    await this.db.run('UPDATE connections SET status = ?, last_test_at = ?, last_test_ok = ?, last_test_message = ?, updated_at = ? WHERE id = ?', [
      ok ? 'CONNECTED' : 'ERROR', timestamp(), ok, message.slice(0, 500), timestamp(), id,
    ]);
    await audit(this.db, actor, 'connection.tested', 'connection', id, { ok });
    return { ok, message };
  }

  /** Manual refresh. The first run of a dataset is the full initial import; later ones bring only changes where the source can tell. */
  async syncNow(actor: Actor, id: string, code: string, input: z.infer<typeof SyncBody>) {
    const c = await this.load(actor, id);
    this.requireLive(c);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    if (['files', 'pdf'].includes(type.adapter) || (type.adapter === 'tally' && JSON.parse(c.settings).mode === 'file')) {
      throw new UnprocessableEntityException('This connection reads uploaded files. Upload one instead.');
    }
    return this.execute(actor, c, type, code, 'MANUAL', input.mode ?? null);
  }

  async upload(actor: Actor, id: string, code: string, input: z.infer<typeof UploadBody>) {
    const c = await this.load(actor, id);
    this.requireLive(c);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    if (!(type.adapter === 'files' || (type.adapter === 'tally' && JSON.parse(c.settings).mode === 'file'))) throw new UnprocessableEntityException('This connection does not take uploads.');
    const file = { name: input.fileName, content: input.content, encoding: input.encoding };
    if (input.preview) return this.preview(c, type, code, file);
    return this.execute(actor, c, type, code, 'UPLOAD', 'FULL', file, input.entityId ?? null);
  }

  /** Column names and a few rows, so the mapping can be set before anything is imported. */
  private async preview(c: any, type: any, code: string, file: AdapterContext['file']) {
    const dataset = await this.dataset(c, code);
    const result = await ADAPTERS[type.adapter].fetch(await this.context(c, type, dataset, null, () => undefined, file)).catch((e) => {
      throw new UnprocessableEntityException(e.message);
    });
    const fields = [...new Set(result.records.flatMap((r) => [...Object.keys(r.fields), ...(r.lines?.[0] ? Object.keys(r.lines[0]).map((k) => `line.${k}`) : [])]))];
    return { fields, rows: result.records.slice(0, 5).map((r) => r.fields), count: result.records.length };
  }

  private async dataset(c: any, code: string) {
    const [d] = await this.db.query(
      `SELECT cd.*, d.source_spec, d.target_code, t.import_kind, t.columns_spec, t.needs_entity, t.direction
       FROM connection_datasets cd JOIN connector_datasets d ON d.connector_code = ? AND d.code = cd.dataset_code JOIN sync_targets t ON t.code = d.target_code
       WHERE cd.connection_id = ? AND cd.dataset_code = ?`, [c.connector_code, c.id, code],
    );
    if (!d) throw new NotFoundException('Dataset not found.');
    if (d.direction !== 'IN') throw new UnprocessableEntityException('This dataset is delivered, not imported.');
    return d;
  }

  /** Runs one dataset end to end and records everything that happened. Never throws for a sync failure; the run says why. */
  private async execute(
    actor: Actor, c: any, type: any, code: string, trigger: Trigger, requestedMode: 'FULL' | 'INCREMENTAL' | null,
    file?: AdapterContext['file'], entityOverride: string | null = null, attempt = 1, retryOf: string | null = null,
  ) {
    const dataset = await this.dataset(c, code);
    const incremental = requestedMode !== 'FULL' && Boolean(type.supports_incremental) && Boolean(dataset.initial_done) && trigger !== 'UPLOAD';
    const mode = incremental ? 'INCREMENTAL' : 'FULL';
    const cursor = incremental ? dataset.cursor_value : null;
    const realTrigger: Trigger = !dataset.initial_done && trigger === 'MANUAL' ? 'INITIAL' : trigger;
    const run = await this.startRun(c, code, realTrigger, mode, trigger === 'SCHEDULE' || trigger === 'RETRY' || trigger === 'WEBHOOK' ? null : actor.id, attempt, retryOf, cursor);
    const counts = { read: 0, created: 0, skipped: 0, changed: 0, failed: 0 };
    let batchId: string | null = null;
    let status: 'SUCCEEDED' | 'FAILED' | 'PARTIAL' = 'SUCCEEDED';
    let error: string | null = null;
    let nextRetry: string | null = null;
    let newCursor: string | null = cursor;
    try {
      const missing = this.missingSettings(type, JSON.parse(c.settings));
      if (missing.length) throw new SyncError(`Fill in: ${missing.join(', ')}.`, false);
      run.log('INFO', `${mode === 'FULL' ? (realTrigger === 'INITIAL' ? 'Initial import' : 'Full read') : `Changes since ${cursor}`} of ${code} started.`);
      const result = await ADAPTERS[type.adapter].fetch(await this.context(c, type, dataset, cursor, run.log, file));
      counts.read = result.records.length;
      newCursor = result.cursor ?? cursor;
      run.log('INFO', `${counts.read} records read.`);
      if (dataset.target_code === 'MARKET_PRICES') {
        Object.assign(counts, await this.storePrices(c, run, result.records, parseJson(dataset.field_map, {})));
      } else {
        const outcome = await this.importRecords(actor, c, dataset, run, result.records, entityOverride);
        Object.assign(counts, outcome.counts);
        batchId = outcome.batchId;
        if (outcome.failed) {
          status = 'FAILED';
          error = outcome.failed;
        }
      }
      if (status === 'SUCCEEDED' && counts.failed) status = 'PARTIAL';
    } catch (e) {
      status = 'FAILED';
      const transient = e instanceof SyncError ? e.transient : !(e instanceof HttpException);
      error = e instanceof HttpException ? String((e.getResponse() as any)?.message ?? e.message) : (e as Error).message;
      run.log('ERROR', error);
      const max = await getSetting(this.db, 'sync_max_attempts');
      if (transient && attempt < max) {
        const minutes = (await getSetting(this.db, 'sync_retry_minutes')) * 2 ** (attempt - 1);
        nextRetry = new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 23).replace('T', ' ');
        run.log('WARN', `Will retry in ${minutes} minutes (attempt ${attempt + 1} of ${max}).`);
      } else if (transient) run.log('WARN', `Stopped after ${attempt} attempts.`);
    }
    run.log(status === 'FAILED' ? 'ERROR' : 'INFO', `Finished: ${counts.created} new, ${counts.skipped} unchanged or already present, ${counts.changed} changed in the source, ${counts.failed} not imported.`);
    // Reconciled: every record read is here once, identical to the source. Records changed in the source, or not imported,
    // leave the run unreconciled until a person acts. Master data and prices have nothing to reconcile against the ledger.
    const reconciliation = status === 'FAILED' ? 'UNRECONCILED'
      : dataset.target_code === 'MARKET_PRICES' || !dataset.needs_entity ? 'NOT_APPLICABLE'
        : counts.failed ? 'UNRECONCILED' : counts.changed ? 'CHANGES_PENDING' : 'RECONCILED';
    await run.flush();
    const succeeded = status !== 'FAILED';
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE sync_runs SET status = ?, finished_at = ?, records_read = ?, records_new = ?, records_skipped = ?, records_changed = ?, records_failed = ?, reconciliation_status = ?, import_batch_id = ?, cursor_after = ?, error = ?, next_retry_at = ? WHERE id = ?`,
        [status, timestamp(), counts.read, counts.created, counts.skipped, counts.changed, counts.failed, reconciliation, batchId, succeeded ? newCursor : cursor, error?.slice(0, 1000) ?? null, nextRetry, run.id],
      );
      if (retryOf) await tx.run('UPDATE sync_runs SET next_retry_at = NULL WHERE id = ?', [retryOf]);
      if (succeeded) {
        await tx.run('UPDATE connection_datasets SET cursor_value = ?, initial_done = 1, last_success_at = ? WHERE connection_id = ? AND dataset_code = ?', [newCursor, timestamp(), c.id, code]);
        await tx.run(`UPDATE connections SET last_success_at = ?, status = IF(status = 'ERROR', 'CONNECTED', status), updated_at = ? WHERE id = ?`, [timestamp(), timestamp(), c.id]);
      }
      await audit(tx, { id: actor.id, tenantId: c.tenant_id, name: actor.name }, 'connection.synced', 'connection', c.id, { dataset: code, status, run: run.id, ...counts });
    });
    return this.run(actor, run.id);
  }

  /** Field mapping, value mapping and formatting for one record; a journal record becomes one row per line. */
  private mapRecord(record: SourceRecord, columns: string[], fieldMap: Record<string, string>, valueMaps: Map<string, string>): Row[] {
    const value = (path: string, line?: Record<string, string>) => {
      if (!path) return '';
      if (path.startsWith('=')) return path.slice(1);
      if (path.startsWith('line.')) return line ? String(pick(line, path.slice(5)) ?? '') : '';
      // A line's own field wins over the header's, as when every source row is a journal line.
      return String((line ? pick(line, path) : undefined) ?? pick(record.fields, path) ?? '');
    };
    const one = (line?: Record<string, string>) => Object.fromEntries(columns.map((col) => {
      const raw = normalise(col, value(fieldMap[col] ?? '', line));
      return [col, valueMaps.get(`${col}\u0000${raw}`) ?? raw];
    })) as Row;
    return record.lines?.length ? record.lines.map((l) => one(l)) : [one()];
  }

  private async importRecords(actor: Actor, c: any, dataset: any, run: { id: string; log: AdapterContext['log'] }, records: SourceRecord[], entityOverride: string | null) {
    const counts = { created: 0, skipped: 0, changed: 0, failed: 0 };
    const columns = String(dataset.columns_spec).split(',');
    const fieldMap = parseJson(dataset.field_map, {});
    const maps = await this.db.query('SELECT column_name, source_value, target_value FROM connection_value_maps WHERE connection_id = ?', [c.id]);
    const valueMaps = new Map(maps.map((m) => [`${m.column_name}\u0000${m.source_value}`, m.target_value]));
    const known = new Map((await this.db.query('SELECT external_id, fingerprint FROM connection_records WHERE connection_id = ? AND dataset_code = ?', [c.id, dataset.dataset_code])).map((r) => [r.external_id, r.fingerprint]));
    const isMaster = !dataset.needs_entity;
    const existingCodes = isMaster ? new Set((dataset.import_kind === 'ACCOUNTS'
      ? await this.db.query('SELECT code FROM accounts WHERE tenant_id = ?', [c.tenant_id])
      : await this.db.query('SELECT code FROM parties WHERE tenant_id = ? AND ledger_code = ?', [c.tenant_id, dataset.import_kind === 'CUSTOMERS' ? 'AR' : 'AP'])).map((r) => r.code)) : new Set<string>();

    const fresh: { record: SourceRecord; rows: Row[]; fingerprint: string }[] = [];
    const matched: { record: SourceRecord; fingerprint: string }[] = [];
    let changedWarnings = 0;
    for (const record of records) {
      const rows = this.mapRecord(record, columns, fieldMap, valueMaps);
      const fingerprint = sha256(JSON.stringify(rows));
      const before = known.get(record.id);
      if (before === fingerprint) {
        counts.skipped++;
        continue;
      }
      if (before) {
        // Changed in the source after import: never overwritten, counted on its own so the run shows it needs action.
        counts.changed++;
        if (changedWarnings++ < 20) {
          run.log('WARN', isMaster
            ? `${record.id} changed in the source after it was imported. Imported records are not overwritten; change it here if needed.`
            : `${record.id} changed in the source after it was imported. A posted journal is not changed by a sync; reverse it here and import the corrected one.`);
        }
        continue;
      }
      if (isMaster && existingCodes.has(rows[0].code)) {
        // Already here, perhaps entered by hand: link it rather than refuse the whole batch.
        counts.skipped++;
        matched.push({ record, fingerprint });
        continue;
      }
      fresh.push({ record, rows, fingerprint });
    }
    if (changedWarnings > 20) run.log('WARN', `${changedWarnings - 20} more records changed in the source.`);
    await this.remember(c, dataset.dataset_code, run.id, matched);
    if (!fresh.length) return { counts, batchId: null, failed: null as string | null };

    const entityId = dataset.needs_entity ? entityOverride ?? c.entity_id : null;
    if (dataset.needs_entity && !entityId) return { counts: { ...counts, failed: fresh.length }, batchId: null, failed: 'Choose the company this connection imports journals into.' };
    const batch = await this.imports.createFromRows(actor, dataset.import_kind, entityId, `${c.name}: ${dataset.dataset_code}`, fresh.flatMap((f) => f.rows));
    if (batch.status === 'FAILED') {
      for (const e of batch.errors.slice(0, 20)) run.log('ERROR', `Row ${e.row - 1}: ${e.messages.join('; ')}`);
      if (batch.errors.length > 20) run.log('ERROR', `${batch.error_count - 20} more rows have problems.`);
      run.log('INFO', 'Nothing was imported. Fix the mapping or add value mappings, then refresh.');
      return { counts: { ...counts, failed: fresh.length }, batchId: batch.id, failed: `${batch.error_count} of ${batch.row_count} rows failed validation.` };
    }
    if (dataset.auto_commit) {
      await this.imports.commit(actor, batch.id);
      run.log('INFO', dataset.needs_entity ? `Imported and sent for approval as import ${batch.id.slice(0, 8)}.` : `Imported ${fresh.length} records.`);
    } else run.log('INFO', `Validated as import ${batch.id.slice(0, 8)}; commit it under Excel / CSV when ready.`);
    counts.created = fresh.length;
    await this.remember(c, dataset.dataset_code, run.id, fresh);
    return { counts, batchId: batch.id, failed: null };
  }

  private async remember(c: any, dataset: string, runId: string, items: { record: SourceRecord; fingerprint: string }[]) {
    for (const { record, fingerprint } of items) {
      await this.db.run(
        `INSERT INTO connection_records (connection_id, dataset_code, external_id, fingerprint, run_id, imported_at) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE fingerprint = VALUES(fingerprint), run_id = VALUES(run_id), imported_at = VALUES(imported_at)`,
        [c.id, dataset, record.id.slice(0, 190), fingerprint, runId, timestamp()],
      );
    }
  }

  /** Prices are reference data, so a corrected price from the provider replaces the earlier one for that day. */
  private async storePrices(c: any, run: { log: AdapterContext['log'] }, records: SourceRecord[], fieldMap: Record<string, string>) {
    const counts = { created: 0, skipped: 0, failed: 0 };
    const settings = JSON.parse(c.settings);
    const currencies = new Set((await this.db.query('SELECT code FROM currencies')).map((r) => r.code));
    for (const record of records) {
      const [row] = this.mapRecord(record, ['symbol', 'date', 'close', 'currency'], fieldMap, new Map());
      const currency = row.currency || null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !/^\d{1,13}(\.\d{1,6})?$/.test(row.close) || !row.symbol || (currency && !currencies.has(currency))) {
        if (counts.failed++ < 10) run.log('WARN', `Skipped ${record.id}: date "${row.date}", price "${row.close}"${currency && !currencies.has(currency) ? `, unknown currency ${currency}` : ''}.`);
        continue;
      }
      const changed = await this.db.run(
        `INSERT INTO market_prices (id, tenant_id, connection_id, symbol, price_date, close, currency, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE close = VALUES(close), currency = VALUES(currency)`,
        [crypto.randomUUID(), c.tenant_id, c.id, row.symbol.slice(0, 32), row.date, row.close, currency, String(settings.provider ?? c.name).slice(0, 96), timestamp()],
      );
      if (changed) counts.created++;
      else counts.skipped++;
    }
    return counts;
  }

  /** Scheduled job: datasets that are due, then failed runs whose retry time has come. */
  async runDue() {
    const now = timestamp();
    const due = await this.db.query(
      `SELECT cd.connection_id, cd.dataset_code, f.minutes FROM connection_datasets cd JOIN sync_frequencies f ON f.code = cd.frequency_code JOIN connections c ON c.id = cd.connection_id
       WHERE cd.is_enabled = 1 AND f.minutes IS NOT NULL AND cd.next_run_at <= ? AND c.status IN ('CONNECTED','NEW','ERROR') ORDER BY cd.next_run_at LIMIT 50`, [now],
    );
    for (const d of due) {
      const next = new Date(Date.now() + Number(d.minutes) * 60_000).toISOString().slice(0, 23).replace('T', ' ');
      // Claim the slot first, so a slow run is not started twice.
      if (!(await this.db.run('UPDATE connection_datasets SET next_run_at = ? WHERE connection_id = ? AND dataset_code = ? AND next_run_at <= ?', [next, d.connection_id, d.dataset_code, now]))) continue;
      await this.background(d.connection_id, d.dataset_code, 'SCHEDULE', 1, null);
    }
    const retries = await this.db.query(
      `SELECT r.id, r.connection_id, r.dataset_code, r.attempt FROM sync_runs r JOIN connections c ON c.id = r.connection_id
       WHERE r.status = 'FAILED' AND r.next_retry_at <= ? AND c.status <> 'DISCONNECTED' ORDER BY r.next_retry_at LIMIT 50`, [now],
    );
    for (const r of retries) {
      if (!(await this.db.run('UPDATE sync_runs SET next_retry_at = NULL WHERE id = ? AND next_retry_at IS NOT NULL', [r.id]))) continue;
      await this.background(r.connection_id, r.dataset_code, 'RETRY', Number(r.attempt) + 1, r.id);
    }
  }

  /** Scheduled work runs as the person who set the connection up, with their current access, and stops if they lost it. */
  private async background(connectionId: string, code: string, trigger: Trigger, attempt: number, retryOf: string | null) {
    const [c] = await this.db.query('SELECT * FROM connections WHERE id = ?', [connectionId]);
    const type = await this.connectorType(c.connector_code).catch(() => null);
    const actor = await loadActor(this.db, c.created_by);
    const problem = !type ? 'The connector has been switched off by the platform.'
      : !actor ? 'The person who set up this connection can no longer sign in. Someone else should set it up again.'
        : !actor.permissions.includes('integrations.manage') ? `${actor.name} no longer has permission to run connectors.`
          : await featureProblem(this.db, c.tenant_id, type.module_code);
    if (problem) {
      const run = await this.startRun(c, code, trigger, 'FULL', null, attempt, retryOf);
      run.log('ERROR', typeof problem === 'string' ? problem : 'The plan no longer includes this connector.');
      await run.flush();
      await this.db.run(`UPDATE sync_runs SET status = 'FAILED', finished_at = ?, error = ? WHERE id = ?`, [timestamp(), typeof problem === 'string' ? problem : 'Not in plan', run.id]);
      return;
    }
    await this.execute(actor!, c, type, code, trigger, null, undefined, null, attempt, retryOf);
  }

  /** The webhook queue's way in: one sync of a dataset, run as scheduled work is (same checks, same engine). */
  async syncFromWebhook(connectionId: string, code: string) {
    const since = timestamp();
    await this.background(connectionId, code, 'WEBHOOK', 1, null);
    const [run] = await this.db.query(
      `SELECT id, status, error FROM sync_runs WHERE connection_id = ? AND dataset_code = ? AND trigger_code = 'WEBHOOK' AND started_at >= ? ORDER BY started_at DESC LIMIT 1`,
      [connectionId, code, since],
    );
    return run as { id: string; status: string; error: string | null } | undefined;
  }

  async assertVisible(actor: Actor, id: string) {
    await this.load(actor, id);
  }

  // ---------------------------------------------------------------- outbound feed

  /** Shown once. Only its hash is kept, so a lost token is replaced, never recovered. */
  async feedToken(actor: Actor, id: string) {
    const c = await this.load(actor, id);
    const type = await this.connectorType(c.connector_code);
    await this.planCheck(actor.tenantId, type);
    if (type.adapter !== 'feed') throw new UnprocessableEntityException('Only a reporting feed has a token.');
    const token = `fai_${randomToken(32)}`;
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE connections SET feed_token_hash = ?, status = 'CONNECTED', disconnected_at = NULL, credentials_updated_at = ?, updated_at = ? WHERE id = ?`, [sha256(token), timestamp(), timestamp(), id]);
      await tx.run('UPDATE connection_datasets SET is_enabled = 1 WHERE connection_id = ?', [id]);
      await audit(tx, actor, c.feed_token_hash ? 'connection.feed_token_rotated' : 'connection.feed_token_created', 'connection', id);
    });
    return { token, url: `${appUrl()}/api/feeds/powerbi` };
  }

  async feed(authorization: string | undefined, dataset: string, query: z.infer<typeof FeedQuery>) {
    const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const [c] = token ? await this.db.query(`SELECT * FROM connections WHERE feed_token_hash = ? AND status <> 'DISCONNECTED'`, [sha256(token)]) : [];
    if (!c) throw new HttpException('The token is missing, wrong or has been replaced.', 401);
    const type = await this.connectorType(c.connector_code);
    const problem = await featureProblem(this.db, c.tenant_id, type.module_code);
    if (problem) throw new HttpException(problem, 403);
    const [def] = await this.db.query(
      `SELECT d.source_spec, cd.is_enabled FROM connector_datasets d JOIN connection_datasets cd ON cd.connection_id = ? AND cd.dataset_code = d.code WHERE d.connector_code = ? AND LOWER(d.code) = LOWER(?)`,
      [c.id, c.connector_code, dataset],
    );
    if (!def || !def.is_enabled) throw new NotFoundException('This dataset is not delivered by this feed.');
    const actor = await loadActor(this.db, c.created_by);
    if (!actor) throw new ForbiddenException('The person who created this feed can no longer sign in.');
    await loadEntity(this.db, actor, query.entityId);
    const kind = JSON.parse(def.source_spec).feed;
    const run = await this.startRun(c, dataset.toUpperCase(), 'FEED', 'FEED', null);
    const limit = await getSetting(this.db, 'sync_max_records');
    let rows: any[];
    if (kind === 'accounts') {
      rows = await this.db.query(
        `SELECT a.code, a.name, a.subtype, s.account_type, s.statement, s.section, a.is_active FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? ORDER BY a.code`, [c.tenant_id],
      );
    } else if (kind === 'trial_balance') {
      rows = await this.db.query(
        `SELECT p.name AS period, p.start_date, p.end_date, a.code AS account_code, a.name AS account_name, s.account_type,
           SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounting_periods p ON p.id = j.period_id JOIN accounts a ON a.id = l.account_id
         JOIN account_subtypes s ON s.code = a.subtype
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED') ${query.from ? 'AND p.end_date >= ?' : ''} ${query.to ? 'AND p.start_date <= ?' : ''}
         GROUP BY p.id, p.name, p.start_date, p.end_date, a.code, a.name, s.account_type ORDER BY p.start_date, a.code LIMIT ?`,
        [c.tenant_id, query.entityId, ...(query.from ? [query.from] : []), ...(query.to ? [query.to] : []), limit],
      );
    } else {
      rows = await this.db.query(
        `SELECT j.number AS journal_number, j.journal_date, j.source, j.narration, a.code AS account_code, a.name AS account_name, l.description, l.base_debit AS debit, l.base_credit AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED') ${query.from ? 'AND j.journal_date >= ?' : ''} ${query.to ? 'AND j.journal_date <= ?' : ''}
         ORDER BY j.journal_date, j.number LIMIT ?`,
        [c.tenant_id, query.entityId, ...(query.from ? [query.from] : []), ...(query.to ? [query.to] : []), limit],
      );
    }
    run.log('INFO', `${rows.length} rows delivered for entity ${query.entityId}${query.from ? ` from ${query.from}` : ''}${query.to ? ` to ${query.to}` : ''}.`);
    if (rows.length === limit) run.log('WARN', `Stopped at the limit of ${limit} rows. Narrow the dates.`);
    await run.flush();
    await this.db.run(`UPDATE sync_runs SET status = 'SUCCEEDED', finished_at = ?, records_read = ? WHERE id = ?`, [timestamp(), rows.length, run.id]);
    await this.db.run('UPDATE connections SET last_success_at = ? WHERE id = ?', [timestamp(), c.id]);
    return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v])));
  }
}

@Controller('connections')
export class ConnectorsController {
  constructor(@Inject(ConnectorsService) private s: ConnectorsService) {}

  @Get('catalog') @RequirePermission('integrations.read') catalog(@CurrentActor() a: Actor) { return this.s.catalog(a); }
  @Get() @RequirePermission('integrations.read') list(@CurrentActor() a: Actor, @Query('connector') code?: string) { return this.s.list(a, code); }
  @Post() @RequirePermission('integrations.manage') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.create(a, parse(CreateBody, b)); }
  @Public() @Get('oauth/callback') callback(@Res() res: any, @Query() q: any) { return this.s.oauthCallback(res, q); }
  @Get('runs/:runId') @RequirePermission('integrations.read') run(@CurrentActor() a: Actor, @Param('runId') id: string) { return this.s.run(a, id); }
  @Get(':id') @RequirePermission('integrations.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.get(a, id); }
  @Patch(':id') @RequirePermission('integrations.manage') update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.update(a, id, parse(UpdateBody, b)); }
  @Put(':id/credentials') @RequirePermission('integrations.manage') credentials(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.setCredentials(a, id, parse(CredentialsBody, b)); }
  @Post(':id/test') @HttpCode(200) @RequirePermission('integrations.manage') test(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.test(a, id); }
  @Post(':id/oauth/start') @HttpCode(200) @RequirePermission('integrations.manage') oauth(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.oauthStart(a, id); }
  @Post(':id/disconnect') @HttpCode(200) @RequirePermission('integrations.manage') disconnect(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.disconnect(a, id); }
  @Post(':id/feed-token') @HttpCode(200) @RequirePermission('integrations.manage') token(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.feedToken(a, id); }
  @Get(':id/runs') @RequirePermission('integrations.read') runs(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.runs(a, id); }
  @Put(':id/datasets/:code') @RequirePermission('integrations.manage') dataset(@CurrentActor() a: Actor, @Param('id') id: string, @Param('code') code: string, @Body() b: unknown) {
    return this.s.setDataset(a, id, code, parse(DatasetBody, b));
  }
  @Post(':id/datasets/:code/sync') @HttpCode(200) @RequirePermission('integrations.manage') sync(@CurrentActor() a: Actor, @Param('id') id: string, @Param('code') code: string, @Body() b: unknown) {
    return this.s.syncNow(a, id, code, parse(SyncBody, b ?? {}));
  }
  @Post(':id/datasets/:code/upload') @HttpCode(200) @RequirePermission('integrations.manage') upload(@CurrentActor() a: Actor, @Param('id') id: string, @Param('code') code: string, @Body() b: unknown) {
    return this.s.upload(a, id, code, parse(UploadBody, b));
  }
  @Put(':id/value-maps') @RequirePermission('integrations.manage') valueMap(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.setValueMap(a, id, parse(ValueMapBody, b)); }
  @Delete(':id/value-maps') @RequirePermission('integrations.manage') removeValueMap(@CurrentActor() a: Actor, @Param('id') id: string, @Query('column') column: string, @Query('source') source: string) {
    return this.s.removeValueMap(a, id, column, source);
  }
}

/** Read by Power BI and similar tools with the connection's token, not a user session. */
@Controller('feeds')
export class FeedsController {
  constructor(@Inject(ConnectorsService) private s: ConnectorsService) {}

  @Public() @Get('powerbi/:dataset')
  async feed(@Req() req: any, @Res() res: any, @Param('dataset') dataset: string, @Query() q: unknown) {
    const query = parse(FeedQuery, q);
    const rows = await this.s.feed(req.headers.authorization, dataset, query);
    if (query.format === 'json') return res.json(rows);
    const columns = rows.length ? Object.keys(rows[0]) : [];
    const cell = (v: unknown) => {
      const t = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    res.type('text/csv').send([columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n'));
  }
}
