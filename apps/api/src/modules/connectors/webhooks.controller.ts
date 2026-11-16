import { createHash, createHmac, randomUUID } from 'node:crypto';
import {
  BadRequestException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query, Req,
  ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { type Actor, CurrentActor, Public, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { AutomationService } from '../intelligence/automation.js';
import { safeEqual, unseal } from '../platform/crypto.js';
import { ConnectorsService } from './connectors.js';

type Headers = Record<string, string | string[] | undefined>;
interface ProviderEvent { account: string | null; entity: string; externalId: string | null; operation: string | null }

const header = (headers: Headers, name: string) => {
  const v = headers[name];
  return Array.isArray(v) ? v[0] : v;
};
const hmacBase64 = (secret: string, raw: Buffer) => createHmac('sha256', secret).update(raw).digest('base64');

/**
 * Signature schemes, by connector_types.webhook_scheme. Both providers sign the exact raw bytes with HMAC-SHA256 and send
 * it base64-encoded; neither signs a timestamp, so replay protection is the stored payload hash: a repeat is a no-op.
 * - Intuit: https://developer.intuit.com/app/developer/qbo/docs/develop/webhooks (header intuit-signature)
 * - Xero:   https://developer.xero.com/documentation/guides/webhooks/overview (header x-xero-signature; a bad
 *           signature must get 401, which is also how Xero's intent-to-receive check is answered)
 */
const SCHEMES: Record<string, { header: string; parse(body: any): ProviderEvent[] }> = {
  INTUIT_HMAC: {
    header: 'intuit-signature',
    parse(body) {
      // CloudEvents format (an array) and the earlier eventNotifications format are both delivered.
      if (Array.isArray(body)) {
        return body.map((e) => ({
          account: e?.intuitaccountid ? String(e.intuitaccountid) : null,
          entity: String(e?.type ?? '').split('.')[1] ?? '',
          externalId: e?.intuitentityid ? String(e.intuitentityid) : null,
          operation: String(e?.type ?? '').split('.')[2] ?? null,
        }));
      }
      return (body?.eventNotifications ?? []).flatMap((n: any) => (n?.dataChangeEvent?.entities ?? []).map((e: any) => ({
        account: n?.realmId ? String(n.realmId) : null, entity: String(e?.name ?? ''), externalId: e?.id ? String(e.id) : null,
        operation: e?.operation ? String(e.operation) : null,
      })));
    },
  },
  XERO_HMAC: {
    header: 'x-xero-signature',
    parse(body) {
      return (body?.events ?? []).map((e: any) => ({
        account: e?.tenantId ? String(e.tenantId) : null, entity: String(e?.eventCategory ?? ''),
        externalId: e?.resourceId ? String(e.resourceId) : null, operation: e?.eventType ? String(e.eventType) : null,
      }));
    },
  },
};

@Injectable()
export class ConnectorWebhooksService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(ConnectorsService) private connectors: ConnectorsService,
    @Inject(AutomationService) automation: AutomationService,
  ) {
    automation.registerJob('PROCESS_WEBHOOKS', () => this.processQueue());
  }

  /** Verifies, stores and queues. Never syncs inline, so the provider gets its answer within its time limit. */
  async receive(slug: string, raw: Buffer | undefined, headers: Headers) {
    const [type] = await this.db.query('SELECT * FROM connector_types WHERE slug = ? AND is_enabled = 1', [slug]);
    if (!type?.webhook_scheme) throw new NotFoundException('This connector does not receive webhooks.');
    const scheme = SCHEMES[type.webhook_scheme];
    const secret = type.webhook_secret_env ? process.env[type.webhook_secret_env] : undefined;
    // Fail closed: without the provider's key nothing can be authenticated, so nothing is accepted.
    if (!scheme || !secret) throw new ServiceUnavailableException(`${type.label} webhooks are not configured on this server.`);
    const signature = header(headers, scheme.header);
    if (!raw?.length || !signature || !safeEqual(signature, hmacBase64(secret, raw))) {
      throw new UnauthorizedException('The webhook signature is not valid.');
    }
    let body: any;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('The webhook body is not JSON.');
    }
    const events = scheme.parse(body);
    const hash = createHash('sha256').update(raw).digest('hex');
    const deliveryId = randomUUID();
    const fresh = await this.db.run(
      'INSERT IGNORE INTO connector_webhook_deliveries (id, connector_code, payload_sha256, event_count, received_at) VALUES (?, ?, ?, ?, ?)',
      [deliveryId, type.code, hash, events.length, timestamp()],
    );
    if (!fresh) return { received: true, duplicate: true };
    const [datasets, connections] = await Promise.all([
      this.db.query(
        `SELECT cd.connection_id, d.code, d.webhook_entities FROM connection_datasets cd
         JOIN connector_datasets d ON d.connector_code = ? AND d.code = cd.dataset_code
         WHERE cd.is_enabled = 1 AND d.webhook_entities IS NOT NULL`, [type.code]),
      this.db.query(`SELECT id, tenant_id, settings, credentials_enc FROM connections WHERE connector_code = ? AND status <> 'DISCONNECTED'`, [type.code]),
    ]);
    const accountOf = (c: any) => {
      const settings = JSON.parse(c.settings || '{}');
      if (settings[type.webhook_match_key]) return String(settings[type.webhook_match_key]);
      try {
        return c.credentials_enc ? String(JSON.parse(unseal(c.credentials_enc))[type.webhook_match_key] ?? '') : '';
      } catch {
        return '';
      }
    };
    const byAccount = new Map<string, any[]>();
    for (const c of connections) {
      const account = accountOf(c);
      if (account) byAccount.set(account, [...(byAccount.get(account) ?? []), c]);
    }
    let queued = 0;
    await this.db.tx(async (tx) => {
      for (const e of events) {
        const refreshes = (c: any) => datasets.find((d: any) => d.connection_id === c.id
          && d.webhook_entities.split(',').some((n: string) => n.trim().toLowerCase() === e.entity.toLowerCase()));
        const targets = e.account ? byAccount.get(e.account) ?? [] : [];
        const base = [deliveryId, e.account?.slice(0, 96) ?? null, e.entity.slice(0, 64) || '?', e.externalId?.slice(0, 190) ?? null, e.operation?.slice(0, 32) ?? null, timestamp()];
        const insert = (tenantId: string | null, connectionId: string | null, code: string | null, status: string, note: string | null) => tx.run(
          `INSERT INTO connector_webhook_events (id, delivery_id, provider_account, entity_name, external_id, operation, created_at, tenant_id, connection_id, dataset_code, status, last_error)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), ...base, tenantId, connectionId, code, status, note],
        );
        if (!targets.length) await insert(null, null, null, 'UNMATCHED', 'No connection here uses this provider account.');
        for (const c of targets) {
          const dataset = refreshes(c);
          if (!dataset) await insert(c.tenant_id, c.id, null, 'IGNORED', `No enabled dataset on this connection is refreshed by ${e.entity} events.`);
          else {
            await insert(c.tenant_id, c.id, dataset.code, 'QUEUED', null);
            queued++;
          }
        }
      }
    });
    return { received: true, events: events.length, queued };
  }

  /**
   * Scheduled job. Events for the same connection and dataset are folded into one incremental sync through the
   * existing engine, which skips records it has already imported. A dataset with a sync still running waits for the
   * next tick. A failure is retried on later ticks until webhook_max_attempts, then the event is FAILED (dead letter).
   */
  async processQueue() {
    const maxAttempts = await getSetting(this.db, 'webhook_max_attempts');
    // A process that stopped mid-claim leaves rows PROCESSING; after an hour, with no sync running, they go back to the queue.
    await this.db.run(
      `UPDATE connector_webhook_events e SET e.status = 'QUEUED', e.claim_token = NULL
       WHERE e.status = 'PROCESSING' AND e.created_at < ? AND NOT EXISTS (
         SELECT 1 FROM sync_runs r WHERE r.connection_id = e.connection_id AND r.dataset_code = e.dataset_code AND r.status = 'RUNNING')`,
      [new Date(Date.now() - 60 * 60_000).toISOString().slice(0, 23).replace('T', ' ')],
    );
    const groups = await this.db.query(
      `SELECT connection_id, dataset_code, MIN(attempts) AS attempts FROM connector_webhook_events
       WHERE status = 'QUEUED' GROUP BY connection_id, dataset_code ORDER BY MIN(created_at) LIMIT 20`,
    );
    for (const g of groups) {
      const [running] = await this.db.query(
        `SELECT id FROM sync_runs WHERE connection_id = ? AND dataset_code = ? AND status = 'RUNNING' AND started_at > ? LIMIT 1`,
        [g.connection_id, g.dataset_code, new Date(Date.now() - 30 * 60_000).toISOString().slice(0, 23).replace('T', ' ')],
      );
      if (running) continue;
      // Claim: only the rows this tick moved to PROCESSING are settled by it.
      const claim = randomUUID();
      const claimed = await this.db.run(
        `UPDATE connector_webhook_events SET status = 'PROCESSING', attempts = attempts + 1, claim_token = ? WHERE connection_id = ? AND dataset_code = ? AND status = 'QUEUED'`,
        [claim, g.connection_id, g.dataset_code],
      );
      if (!claimed) continue;
      let runId: string | null = null;
      let error: string | null = null;
      try {
        const run = await this.connectors.syncFromWebhook(g.connection_id, g.dataset_code);
        runId = run?.id ?? null;
        if (!run || run.status === 'FAILED') error = run?.error ?? 'The sync did not start.';
      } catch (e: any) {
        error = String(e?.message ?? e).slice(0, 480);
      }
      if (!error) {
        await this.db.run(`UPDATE connector_webhook_events SET status = 'PROCESSED', last_error = NULL, claim_token = NULL, sync_run_id = ?, processed_at = ? WHERE claim_token = ?`,
          [runId, timestamp(), claim]);
      } else {
        await this.db.run(
          `UPDATE connector_webhook_events SET status = IF(attempts >= ?, 'FAILED', 'QUEUED'), last_error = ?, claim_token = NULL, sync_run_id = ?, processed_at = IF(attempts >= ?, ?, NULL) WHERE claim_token = ?`,
          [maxAttempts, error.slice(0, 500), runId, maxAttempts, timestamp(), claim],
        );
      }
    }
  }

  /** Integration history for one connection: what the provider pushed and what became of it. */
  async history(actor: Actor, connectionId: string, limit: number) {
    await this.connectors.assertVisible(actor, connectionId);
    return this.db.query(
      `SELECT id, entity_name, external_id, operation, dataset_code, status, attempts, last_error, sync_run_id, created_at, processed_at
       FROM connector_webhook_events WHERE connection_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT ?`,
      [connectionId, actor.tenantId, limit],
    );
  }
}

@Controller()
export class WebhooksController {
  constructor(@Inject(ConnectorWebhooksService) private webhooks: ConnectorWebhooksService) {}

  /** Public because the provider calls it. The signature over the raw bytes is the authentication. */
  @Public() @Post('webhooks/:connector') @HttpCode(200)
  receive(@Param('connector') slug: string, @Req() req: any) { return this.webhooks.receive(slug, req.rawBody, req.headers); }

  @Get('connections/:id/webhook-events') @RequirePermission('integrations.read')
  history(@CurrentActor() a: Actor, @Param('id') id: string, @Query('limit') limit?: string) {
    return this.webhooks.history(a, id, Math.min(200, Math.max(1, Number(limit) || 50)));
  }
}
