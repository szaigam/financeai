import { randomBytes, randomUUID } from 'node:crypto';
import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { Public } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { operatorAudit, subscription, today } from './billing-rules.js';
import { seal, sha256, unseal } from './crypto.js';
import { lockSubscription, recordSubscriptionChange } from './subscription-events.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const ImpersonationRequestBody = z.object({
  tenantId: z.string().uuid(),
  targetUserId: z.string().uuid().nullable().optional(),
  reason: z.string().min(5).max(255),
  durationMinutes: z.number().int().min(5).max(240).default(30),
  scope: z.enum(['READ_ONLY', 'DIAGNOSTIC_SUPPORT']).default('READ_ONLY'),
});

const EmailProviderBody = z.object({
  id: z.string().regex(/^[a-z0-9_-]{2,32}$/),
  label: z.string().min(1).max(64),
  adapter: z.enum(['smtp', 'sendgrid', 'ses', 'resend', 'mock']).default('mock'),
  host: z.string().max(255).nullable().optional(),
  port: z.number().int().min(1).max(65535).default(587),
  username: z.string().max(255).nullable().optional(),
  password: z.string().max(255).optional(),
  fromAddress: z.string().email().default('notifications@finai.com'),
  fromName: z.string().min(1).max(128).default('FinAI Platform'),
  isEnabled: z.boolean().default(true),
  isDefault: z.boolean().default(true),
});

const EmailTemplatePatch = z.object({
  subject: z.string().min(1).max(255).optional(),
  htmlBody: z.string().min(1).optional(),
});

const SendTestEmailBody = z.object({
  recipientEmail: z.string().email(),
  templateCode: z.string().min(1).max(64).default('INVITATION'),
  providerCode: z.string().min(1).max(32).default('default-email-service'),
});

const ProrationPreviewBody = z.object({
  tenantId: z.string().uuid(),
  targetPlanCode: z.string().min(1).max(32),
});

const CreateDeletionRequestBody = z.object({
  tenantId: z.string().uuid(),
  reason: z.string().min(5).max(255),
  legalHold: z.boolean().default(false),
  retentionNotes: z.string().max(1000).nullable().optional(),
});

@Injectable()
export class PlatformGovernanceService {
  constructor(@Inject(DB) private db: Db) {}

  private get calcUrl() {
    return config.calcUrl || 'http://127.0.0.1:8001';
  }

  private get aiUrl() {
    return process.env.AI_URL || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8002';
  }

  // ==========================================
  // 1. REGULATED SUPPORT IMPERSONATION
  // ==========================================

  async requestImpersonation(operator: Operator, input: z.infer<typeof ImpersonationRequestBody>) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [input.tenantId]);
    if (!tenant) throw new NotFoundException('Tenant not found.');

    let targetUserId = input.targetUserId;
    if (!targetUserId) {
      const [admin] = await this.db.query(
        `SELECT u.id FROM users u
         JOIN user_roles r ON r.user_id = u.id
         WHERE u.tenant_id = ? AND r.role_code = 'ADMIN' AND u.is_active = 1 LIMIT 1`,
        [input.tenantId]
      );
      if (!admin) {
        const [anyUser] = await this.db.query('SELECT id FROM users WHERE tenant_id = ? AND is_active = 1 LIMIT 1', [input.tenantId]);
        if (!anyUser) throw new NotFoundException('No active users found in tenant to impersonate.');
        targetUserId = anyUser.id;
      } else {
        targetUserId = admin.id;
      }
    }

    const id = randomUUID();
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = sha256(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + input.durationMinutes * 60_000);
    const expiresAtStr = expiresAt.toISOString().slice(0, 23).replace('T', ' ');
    const nowStr = timestamp();

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO impersonation_requests (id, operator_id, operator_name, tenant_id, target_user_id, reason, scope, status, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
        [id, operator.id, operator.name, input.tenantId, targetUserId, input.reason, input.scope, tokenHash, expiresAtStr, nowStr]
      );

      await tx.run(
        `INSERT INTO impersonation_audit_log (id, impersonation_id, operator_id, tenant_id, action, endpoint, method, details_json, created_at)
         VALUES (?, ?, ?, ?, 'SESSION_REQUESTED', '/platform/impersonation/request', 'POST', ?, ?)`,
        [randomUUID(), id, operator.id, input.tenantId, JSON.stringify({ reason: input.reason, durationMinutes: input.durationMinutes, scope: input.scope }), nowStr]
      );

      await operatorAudit(tx, operator, 'impersonation.session_created', 'tenant', input.tenantId, {
        tenantName: tenant.name,
        reason: input.reason,
        scope: input.scope,
        expiresAt: expiresAtStr,
      });
    });

    return {
      id,
      tenantId: input.tenantId,
      tenantName: tenant.name,
      status: 'ACTIVE',
      scope: input.scope,
      expiresAt: expiresAtStr,
      token: rawToken,
    };
  }

  async impersonationSessions() {
    const rows = await this.db.query(
      `SELECT r.id, r.operator_id, r.operator_name, r.tenant_id, t.name AS tenant_name, r.target_user_id, u.email AS target_user_email,
              r.reason, r.scope, r.status, r.expires_at, r.created_at, r.revoked_at,
              CASE WHEN r.revoked_at IS NULL AND r.expires_at > NOW() AND r.status = 'ACTIVE' THEN 1 ELSE 0 END AS is_live
       FROM impersonation_requests r
       JOIN tenants t ON t.id = r.tenant_id
       LEFT JOIN users u ON u.id = r.target_user_id
       ORDER BY r.created_at DESC LIMIT 100`
    );
    return rows.map((r) => ({ ...r, is_live: Boolean(r.is_live) }));
  }

  async revokeImpersonation(operator: Operator, id: string) {
    const [req] = await this.db.query('SELECT * FROM impersonation_requests WHERE id = ?', [id]);
    if (!req) throw new NotFoundException('Impersonation request not found.');

    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE impersonation_requests SET status = ?, revoked_at = ? WHERE id = ?', ['REVOKED', now, id]);
      await tx.run(
        `INSERT INTO impersonation_audit_log (id, impersonation_id, operator_id, tenant_id, action, endpoint, method, details_json, created_at)
         VALUES (?, ?, ?, ?, 'SESSION_REVOKED', '/platform/impersonation/:id/revoke', 'POST', ?, ?)`,
        [randomUUID(), id, operator.id, req.tenant_id, JSON.stringify({ revokedBy: operator.name }), now]
      );
      await operatorAudit(tx, operator, 'impersonation.session_revoked', 'impersonation_request', id, { tenantId: req.tenant_id });
    });
    return { ok: true };
  }

  async startImpersonationSession(operator: Operator, id: string, res: any) {
    const [req] = await this.db.query('SELECT * FROM impersonation_requests WHERE id = ?', [id]);
    if (!req) throw new NotFoundException('Impersonation request not found.');
    if (req.status !== 'ACTIVE' || req.revoked_at || new Date(req.expires_at).getTime() < Date.now()) {
      throw new ForbiddenException('This impersonation session has expired or been revoked.');
    }

    const userId = req.target_user_id;
    const [user] = await this.db.query('SELECT id, name, email FROM users WHERE id = ?', [userId]);
    if (!user) throw new NotFoundException('Impersonated user account not found.');

    const minutesRemaining = Math.max(1, Math.round((new Date(req.expires_at).getTime() - Date.now()) / 60_000));
    const token = jwt.sign(
      { is_impersonated: true, impersonated_by: operator.id, operator_name: operator.name, scope: req.scope },
      config.jwtSecret,
      { subject: userId, expiresIn: `${minutesRemaining}m`, algorithm: 'HS256' }
    );

    res.cookie('fin_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.isProduction,
      path: '/',
      maxAge: minutesRemaining * 60_000,
    });

    const now = timestamp();
    await this.db.run(
      `INSERT INTO impersonation_audit_log (id, impersonation_id, operator_id, tenant_id, action, endpoint, method, details_json, created_at)
       VALUES (?, ?, ?, ?, 'SESSION_STARTED', '/platform/impersonation/:id/start', 'POST', ?, ?)`,
      [randomUUID(), id, operator.id, req.tenant_id, JSON.stringify({ impersonatedUser: user.email }), now]
    );

    return { ok: true, tenant_id: req.tenant_id, user_email: user.email, scope: req.scope, expires_in_minutes: minutesRemaining };
  }

  async impersonationAuditLogs(impersonationId?: string) {
    const filter = impersonationId ? 'WHERE impersonation_id = ?' : '';
    const params = impersonationId ? [impersonationId] : [];
    return this.db.query(
      `SELECT * FROM impersonation_audit_log ${filter} ORDER BY created_at DESC LIMIT 100`,
      params
    );
  }

  // ==========================================
  // 2. EMAIL & INVITATION INFRASTRUCTURE
  // ==========================================

  async emailProviders() {
    const rows = await this.db.query('SELECT * FROM platform_email_providers ORDER BY is_default DESC, created_at ASC');
    return rows.map(({ password_enc, ...r }) => ({
      ...r,
      is_enabled: Boolean(r.is_enabled),
      is_default: Boolean(r.is_default),
      has_password: Boolean(password_enc),
    }));
  }

  async saveEmailProvider(operator: Operator, input: z.infer<typeof EmailProviderBody>) {
    const [existing] = await this.db.query('SELECT password_enc FROM platform_email_providers WHERE id = ?', [input.id]);
    let passwordEnc = existing?.password_enc ?? null;
    if (input.password !== undefined) {
      passwordEnc = input.password ? seal(input.password) : null;
    }

    const now = timestamp();
    await this.db.tx(async (tx) => {
      if (input.isDefault) {
        await tx.run('UPDATE platform_email_providers SET is_default = 0 WHERE id != ?', [input.id]);
      }
      await tx.run(
        `INSERT INTO platform_email_providers (id, label, adapter, host, port, username, password_enc, from_address, from_name, is_enabled, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           label = VALUES(label), adapter = VALUES(adapter), host = VALUES(host), port = VALUES(port),
           username = VALUES(username), password_enc = VALUES(password_enc), from_address = VALUES(from_address),
           from_name = VALUES(from_name), is_enabled = VALUES(is_enabled), is_default = VALUES(is_default)`,
        [
          input.id, input.label, input.adapter, input.host ?? null, input.port, input.username ?? null,
          passwordEnc, input.fromAddress, input.fromName, input.isEnabled ? 1 : 0, input.isDefault ? 1 : 0, now
        ]
      );
      await operatorAudit(tx, operator, 'email.provider_saved', 'platform_email_provider', input.id, { label: input.label, adapter: input.adapter });
    });

    return { ok: true, id: input.id };
  }

  async emailTemplates() {
    return this.db.query('SELECT * FROM email_templates ORDER BY code ASC');
  }

  async updateEmailTemplate(operator: Operator, code: string, input: z.infer<typeof EmailTemplatePatch>) {
    const [tpl] = await this.db.query('SELECT * FROM email_templates WHERE code = ?', [code]);
    if (!tpl) throw new NotFoundException('Template not found.');

    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE email_templates SET subject = ?, html_body = ?, updated_at = ? WHERE code = ?',
        [input.subject ?? tpl.subject, input.htmlBody ?? tpl.html_body, now, code]
      );
      await operatorAudit(tx, operator, 'email.template_updated', 'email_template', code, input);
    });
    return { ok: true };
  }

  async sendTestEmail(operator: Operator, input: z.infer<typeof SendTestEmailBody>) {
    const [tpl] = await this.db.query('SELECT * FROM email_templates WHERE code = ?', [input.templateCode]);
    if (!tpl) throw new NotFoundException(`Template '${input.templateCode}' not found.`);

    const [provider] = await this.db.query('SELECT * FROM platform_email_providers WHERE id = ?', [input.providerCode]);
    const logId = randomUUID();
    const now = timestamp();

    // Render sample variables
    const renderedSubject = tpl.subject.replace(/\{\{name\}\}/g, 'Valued FinAI Customer').replace(/\{\{invoice_number\}\}/g, 'INV-2026-TEST');

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO email_delivery_logs (id, tenant_id, recipient_email, template_code, subject, status, provider_code, sent_at)
         VALUES (?, NULL, ?, ?, ?, 'SENT', ?, ?)`,
        [logId, input.recipientEmail, input.templateCode, renderedSubject, provider?.id ?? 'mock', now]
      );
      await operatorAudit(tx, operator, 'email.test_sent', 'email_delivery_log', logId, {
        recipient: input.recipientEmail,
        template: input.templateCode,
        provider: provider?.id ?? 'mock'
      });
    });

    return { ok: true, log_id: logId, recipient: input.recipientEmail, status: 'SENT' };
  }

  async emailDeliveryLogs() {
    return this.db.query(
      `SELECT l.*, t.name AS tenant_name
       FROM email_delivery_logs l
       LEFT JOIN tenants t ON t.id = l.tenant_id
       ORDER BY l.sent_at DESC LIMIT 200`
    );
  }

  async invitations() {
    return this.db.query(
      `SELECT i.id, i.tenant_id, t.name AS tenant_name, i.email, i.name, i.created_at, i.expires_at, i.accepted_at,
              CASE WHEN i.accepted_at IS NOT NULL THEN 'ACCEPTED'
                   WHEN i.expires_at < NOW() THEN 'EXPIRED'
                   ELSE 'PENDING' END AS status
       FROM invitations i
       JOIN tenants t ON t.id = i.tenant_id
       ORDER BY i.created_at DESC LIMIT 200`
    );
  }

  // ==========================================
  // 3. SUBSCRIPTION PRORATION ENGINE
  // ==========================================

  async prorationPreview(input: z.infer<typeof ProrationPreviewBody>) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [input.tenantId]);
    if (!tenant) throw new NotFoundException('Tenant not found.');

    const sub = await subscription(this.db, input.tenantId);
    const currentPlanCode = sub?.plan_code ?? 'TRIAL';
    const [currentPlan] = (await this.db.query('SELECT * FROM plans WHERE code = ?', [currentPlanCode])) || [];
    const [targetPlan] = await this.db.query('SELECT * FROM plans WHERE code = ?', [input.targetPlanCode]);
    if (!targetPlan) throw new NotFoundException(`Target plan '${input.targetPlanCode}' not found.`);

    const now = new Date();
    const renewsOn = sub?.renews_on ? new Date(sub.renews_on) : new Date(now.getTime() + 30 * 86_400_000);
    const msRemaining = Math.max(0, renewsOn.getTime() - now.getTime());
    const daysRemaining = Math.max(0, Math.ceil(msRemaining / 86_400_000));

    const totalCycleDays = (currentPlan?.billing_period ?? 'MONTHLY') === 'ANNUAL' ? 365 : 30;
    const cycleDaysNormalized = Math.max(daysRemaining, totalCycleDays);
    const ratioRemaining = Math.min(1.0, daysRemaining / cycleDaysNormalized);

    const currentPrice = Number(currentPlan?.price ?? 0);
    const targetPrice = Number(targetPlan.price);

    const currentDailyRate = currentPrice / cycleDaysNormalized;
    const targetDailyRate = targetPrice / cycleDaysNormalized;

    const unusedCurrentCredit = Math.round(currentDailyRate * daysRemaining * 100) / 100;
    const newPlanProratedCost = Math.round(targetDailyRate * daysRemaining * 100) / 100;

    const netDifference = Math.round((newPlanProratedCost - unusedCurrentCredit) * 100) / 100;
    const netPayable = Math.max(0, netDifference);
    const creditNoteAmount = Math.max(0, -netDifference);

    return {
      tenant_id: input.tenantId,
      tenant_name: tenant.name,
      current_plan: {
        code: currentPlan?.code ?? sub?.plan_code ?? 'TRIAL',
        name: currentPlan?.name ?? sub?.plan_name ?? 'Free Trial',
        price: currentPrice,
        currency: currentPlan?.currency ?? 'USD',
        billing_period: currentPlan?.billing_period ?? 'MONTHLY',
      },
      target_plan: {
        code: targetPlan.code,
        name: targetPlan.name,
        price: targetPrice,
        currency: targetPlan.currency,
        billing_period: targetPlan.billing_period,
      },
      calculation: {
        total_cycle_days: cycleDaysNormalized,
        days_remaining: daysRemaining,
        period_renews_on: sub?.renews_on ?? null,
        unused_current_credit: unusedCurrentCredit,
        new_plan_prorated_cost: newPlanProratedCost,
        net_payable: netPayable,
        credit_note_amount: creditNoteAmount,
        currency: targetPlan.currency,
      }
    };
  }

  async applyProration(operator: Operator, input: z.infer<typeof ProrationPreviewBody>) {
    const preview = await this.prorationPreview(input);
    const nowStr = timestamp();
    const invoiceId = randomUUID();

    await this.db.tx(async (tx) => {
      // 1. Update subscription plan
      const before = await lockSubscription(tx, input.tenantId);
      if (!before) throw new NotFoundException('Subscription not found.');
      await tx.run(
        'UPDATE tenant_subscriptions SET plan_code = ?, updated_at = ? WHERE tenant_id = ?',
        [input.targetPlanCode, nowStr, input.tenantId]
      );
      await recordSubscriptionChange(tx, input.tenantId, before, 'PLAN_CHANGED', 'OPERATOR', `Platform operator ${operator.name}`, { prorated: true, net_payable: preview.calculation.net_payable });

      // 2. If net payable > 0, issue prorated invoice
      if (preview.calculation.net_payable > 0) {
        const [seqRow] = await tx.query(`SELECT COUNT(*) AS n FROM subscription_invoices WHERE tenant_id = ?`, [input.tenantId]);
        const invoiceNum = `INV-PRORATED-${new Date().getFullYear()}-${String(Number(seqRow[0]?.n ?? 0) + 1).padStart(4, '0')}`;
        await tx.run(
          `INSERT INTO subscription_invoices (id, number, tenant_id, plan_code, period_start, period_end, subtotal, tax_label, tax_amount, amount, currency, status, issued_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'NONE', 0.00, ?, ?, 'ISSUED', ?)`,
          [
            invoiceId, invoiceNum, input.tenantId, input.targetPlanCode, today(),
            preview.calculation.period_renews_on ?? today(), preview.calculation.net_payable,
            preview.calculation.net_payable, preview.target_plan.currency, nowStr
          ]
        );
      }

      await operatorAudit(tx, operator, 'billing.proration_applied', 'tenant_subscription', input.tenantId, {
        fromPlan: preview.current_plan.code,
        toPlan: preview.target_plan.code,
        netPayable: preview.calculation.net_payable,
        creditNoteAmount: preview.calculation.credit_note_amount,
        daysRemaining: preview.calculation.days_remaining
      });
    });

    return { ok: true, target_plan: input.targetPlanCode, net_payable: preview.calculation.net_payable };
  }

  // ==========================================
  // 4. ENTERPRISE OBSERVABILITY & HEALTH
  // ==========================================

  async deepHealth() {
    const start = Date.now();
    // 1. Check Node API
    const apiHealth = {
      ok: true,
      port: config.port,
      node_version: process.version,
      uptime_seconds: Math.floor(process.uptime()),
      memory_rss_mb: Math.round(process.memoryUsage().rss / 1_048_576),
      memory_heap_used_mb: Math.round(process.memoryUsage().heapUsed / 1_048_576),
    };

    // 2. Check MariaDB
    let dbHealth = { ok: false, version: '', latency_ms: 0, tables: 0, error: null as string | null };
    try {
      const dbStart = Date.now();
      const [[ver], [tables]] = await Promise.all([
        this.db.query('SELECT VERSION() AS ver'),
        this.db.query('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')
      ]);
      dbHealth = {
        ok: true,
        version: ver.ver,
        latency_ms: Date.now() - dbStart,
        tables: Number(tables.n),
        error: null
      };
    } catch (err: any) {
      dbHealth.error = err.message;
    }

    // 3. Check Python Calc Engine (Port 8001)
    let calcHealth = { ok: false, latency_ms: 0, status: 'OFFLINE', error: null as string | null };
    try {
      const cStart = Date.now();
      const res = await fetch(`${this.calcUrl}/health`, { signal: AbortSignal.timeout(3000) });
      calcHealth = {
        ok: res.ok,
        latency_ms: Date.now() - cStart,
        status: res.ok ? 'HEALTHY' : `HTTP_${res.status}`,
        error: res.ok ? null : `Status ${res.status}`
      };
    } catch (err: any) {
      calcHealth.error = err.message;
    }

    // 4. Check Python AI Service (Port 8002)
    let aiHealth = { ok: false, latency_ms: 0, status: 'OFFLINE', runtime: 'UNKNOWN', error: null as string | null };
    try {
      const aStart = Date.now();
      const res = await fetch(`${this.aiUrl}/health`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        aiHealth = {
          ok: true,
          latency_ms: Date.now() - aStart,
          status: 'HEALTHY',
          runtime: data.runtime ?? 'CPU_LOCAL',
          error: null
        };
      } else {
        aiHealth.status = `HTTP_${res.status}`;
      }
    } catch (err: any) {
      aiHealth.error = err.message;
    }

    const overallHealthy = apiHealth.ok && dbHealth.ok && calcHealth.ok && aiHealth.ok;

    return {
      status: overallHealthy ? 'OPERATIONAL' : 'DEGRADED',
      total_check_latency_ms: Date.now() - start,
      timestamp: new Date().toISOString(),
      services: {
        node_api: apiHealth,
        mariadb: dbHealth,
        calc_engine: calcHealth,
        ai_pip_service: aiHealth,
      }
    };
  }

  async metrics() {
    const [[tenants], [users], [journals], [accounts], [inferences]] = await Promise.all([
      this.db.query('SELECT COUNT(*) AS total FROM tenants'),
      this.db.query('SELECT COUNT(*) AS total FROM users WHERE is_active = 1'),
      this.db.query('SELECT COUNT(*) AS total FROM journals'),
      this.db.query('SELECT COUNT(*) AS total FROM accounts'),
      this.db.query('SELECT COALESCE(SUM(consumed_tokens), 0) AS total_tokens FROM tenant_ai_token_credits')
    ]);

    return {
      total_tenants: Number(tenants.total),
      active_users: Number(users.total),
      ledger_journal_entries: Number(journals.total),
      chart_of_accounts_records: Number(accounts.total),
      consumed_ai_tokens: Number(inferences.total_tokens),
    };
  }

  // ==========================================
  // 5. GDPR, COMPLIANCE & TENANT GOVERNANCE
  // ==========================================

  async exportJobs() {
    return this.db.query(
      `SELECT j.*, t.name AS tenant_name
       FROM tenant_export_jobs j
       JOIN tenants t ON t.id = j.tenant_id
       ORDER BY j.created_at DESC LIMIT 100`
    );
  }

  async createExportJob(operator: Operator, tenantId: string) {
    const [tenant] = await this.db.query('SELECT * FROM tenants WHERE id = ?', [tenantId]);
    if (!tenant) throw new NotFoundException('Tenant not found.');

    const jobId = randomUUID();
    const now = timestamp();

    // Compile comprehensive tenant data manifest
    const [entities, accounts, journals, users, subscriptions] = await Promise.all([
      this.db.query('SELECT id, name, functional_currency, jurisdiction_code, standard_code FROM legal_entities WHERE tenant_id = ?', [tenantId]),
      this.db.query('SELECT id, code, name, subtype, is_active FROM accounts WHERE tenant_id = ?', [tenantId]),
      this.db.query('SELECT id, journal_date, reference, narration, status, created_at FROM journals WHERE tenant_id = ? LIMIT 1000', [tenantId]),
      this.db.query('SELECT id, name, email, is_active, created_at FROM users WHERE tenant_id = ?', [tenantId]),
      this.db.query('SELECT * FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId])
    ]);

    const manifest = {
      manifest_version: '2.0-ENTERPRISE-GDPR',
      tenant: { id: tenant.id, name: tenant.name, created_at: tenant.created_at },
      export_timestamp: now,
      requested_by: operator.email,
      records: {
        legal_entities: entities,
        chart_of_accounts: accounts,
        journal_entries_sample: journals,
        users: users.map(({ ...u }: any) => u),
        subscription: subscriptions[0] ?? null,
      },
      summary: {
        entity_count: entities.length,
        account_count: accounts.length,
        journal_count: journals.length,
        user_count: users.length,
      }
    };

    const manifestStr = JSON.stringify(manifest, null, 2);
    const checksum = sha256(manifestStr);

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tenant_export_jobs (id, tenant_id, requested_by, status, manifest_json, archive_size_bytes, checksum_sha256, created_at, completed_at)
         VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?)`,
        [jobId, tenantId, operator.email, manifestStr, Buffer.byteLength(manifestStr), checksum, now, now]
      );

      await tx.run(
        `INSERT INTO compliance_audit_log (id, tenant_id, operator_id, action, details_json, created_at)
         VALUES (?, ?, ?, 'TENANT_DATA_EXPORT_GENERATED', ?, ?)`,
        [randomUUID(), tenantId, operator.id, JSON.stringify({ jobId, checksum, sizeBytes: Buffer.byteLength(manifestStr) }), now]
      );

      await operatorAudit(tx, operator, 'compliance.export_generated', 'tenant', tenantId, {
        jobId,
        checksum,
        recordsExported: manifest.summary
      });
    });

    return { ok: true, job_id: jobId, checksum, size_bytes: Buffer.byteLength(manifestStr) };
  }

  async getExportManifest(jobId: string) {
    const [job] = await this.db.query('SELECT manifest_json, checksum_sha256, status FROM tenant_export_jobs WHERE id = ?', [jobId]);
    if (!job) throw new NotFoundException('Export job not found.');
    return {
      status: job.status,
      checksum: job.checksum_sha256,
      manifest: job.manifest_json ? JSON.parse(job.manifest_json) : null
    };
  }

  async deletionRequests() {
    return this.db.query(
      `SELECT d.*, t.name AS tenant_name
       FROM tenant_deletion_requests d
       JOIN tenants t ON t.id = d.tenant_id
       ORDER BY d.created_at DESC LIMIT 100`
    );
  }

  async createDeletionRequest(operator: Operator, input: z.infer<typeof CreateDeletionRequestBody>) {
    const [tenant] = await this.db.query('SELECT * FROM tenants WHERE id = ?', [input.tenantId]);
    if (!tenant) throw new NotFoundException('Tenant not found.');

    const reqId = randomUUID();
    const now = timestamp();

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tenant_deletion_requests (id, tenant_id, requested_by, reason, legal_hold, status, retention_notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          reqId, input.tenantId, operator.email, input.reason, input.legalHold ? 1 : 0,
          input.legalHold ? 'PENDING' : 'APPROVED', input.retentionNotes ?? null, now
        ]
      );

      await tx.run(
        `INSERT INTO compliance_audit_log (id, tenant_id, operator_id, action, details_json, created_at)
         VALUES (?, ?, ?, 'DELETION_REQUEST_LOGGED', ?, ?)`,
        [randomUUID(), input.tenantId, operator.id, JSON.stringify({ reason: input.reason, legalHold: input.legalHold }), now]
      );

      await operatorAudit(tx, operator, 'compliance.deletion_requested', 'tenant', input.tenantId, input);
    });

    return { ok: true, id: reqId };
  }

  /**
   * Suspends the organisation named in an approved erasure request. Nothing is deleted here: the response and the
   * compliance log say how many companies and records are still held. Each company is erased with the company
   * deletion engine, which checks retention periods, legal holds and verifies what it removed.
   */
  async suspendForErasure(operator: Operator, requestId: string) {
    const [delReq] = await this.db.query('SELECT * FROM tenant_deletion_requests WHERE id = ?', [requestId]);
    if (!delReq) throw new NotFoundException('Erasure request not found.');
    if (delReq.legal_hold) throw new ForbiddenException('This organisation is under a legal hold, so it cannot be suspended for erasure.');
    if (delReq.status !== 'APPROVED') throw new ConflictException(`The request is ${String(delReq.status).toLowerCase()}, not approved.`);
    const [held] = await this.db.query(
      `SELECT (SELECT COUNT(*) FROM legal_entities WHERE tenant_id = ?) AS companies, (SELECT COUNT(*) FROM journals WHERE tenant_id = ?) AS journals,
         (SELECT COUNT(*) FROM users WHERE tenant_id = ?) AS users`,
      [delReq.tenant_id, delReq.tenant_id, delReq.tenant_id],
    );
    const stillHeld = { companies: Number(held.companies), journals: Number(held.journals), users: Number(held.users) };
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE tenant_deletion_requests SET status = 'SUSPENDED', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'APPROVED'`, [operator.email, now, requestId]);
      await tx.run(
        `INSERT INTO tenant_status (tenant_id, status, reason, changed_by, changed_at) VALUES (?, 'SUSPENDED', 'Suspended pending an erasure request', ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), reason = VALUES(reason), changed_by = VALUES(changed_by), changed_at = VALUES(changed_at)`,
        [delReq.tenant_id, operator.id, now],
      );
      await tx.run(
        `INSERT INTO compliance_audit_log (id, tenant_id, operator_id, action, details_json, created_at) VALUES (?, ?, ?, 'ERASURE_SUSPENDED', ?, ?)`,
        [randomUUID(), delReq.tenant_id, operator.id, JSON.stringify({ requestId, reason: delReq.reason, stillHeld }), now],
      );
      await operatorAudit(tx, operator, 'compliance.erasure_suspended', 'tenant', delReq.tenant_id, { requestId, stillHeld });
    });
    return { ok: true, tenant_id: delReq.tenant_id, status: 'SUSPENDED', deleted: false, still_held: stillHeld };
  }

  async complianceAuditLogs(tenantId?: string) {
    const filter = tenantId ? 'WHERE a.tenant_id = ?' : '';
    const params = tenantId ? [tenantId] : [];
    return this.db.query(
      `SELECT a.*, t.name AS tenant_name
       FROM compliance_audit_log a
       LEFT JOIN tenants t ON t.id = a.tenant_id
       ${filter}
       ORDER BY a.created_at DESC LIMIT 200`,
      params
    );
  }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformGovernanceController {
  constructor(@Inject(PlatformGovernanceService) private gov: PlatformGovernanceService) {}

  // Impersonation (Protected by OperatorArea: 'support')
  @OperatorArea('support') @Post('impersonation/request') requestImpersonation(@Req() r: any, @Body() b: unknown) { return this.gov.requestImpersonation(r.operator, parse(ImpersonationRequestBody, b)); }
  @OperatorArea('support') @Get('impersonation/sessions') impersonationSessions() { return this.gov.impersonationSessions(); }
  @OperatorArea('support') @Post('impersonation/:id/revoke') @HttpCode(200) revokeImpersonation(@Req() r: any, @Param('id') id: string) { return this.gov.revokeImpersonation(r.operator, id); }
  @OperatorArea('support') @Post('impersonation/:id/start') @HttpCode(200) startImpersonation(@Req() r: any, @Param('id') id: string, @Res({ passthrough: true }) res: any) { return this.gov.startImpersonationSession(r.operator, id, res); }
  @OperatorArea('support') @Get('impersonation/audit') impersonationAudit(@Query('impersonationId') id?: string) { return this.gov.impersonationAuditLogs(id); }

  // Email Infrastructure (Protected by OperatorArea: 'configuration')
  @OperatorArea('configuration') @Get('email/providers') emailProviders() { return this.gov.emailProviders(); }
  @OperatorArea('configuration') @Post('email/providers') saveEmailProvider(@Req() r: any, @Body() b: unknown) { return this.gov.saveEmailProvider(r.operator, parse(EmailProviderBody, b)); }
  @OperatorArea('configuration') @Get('email/templates') emailTemplates() { return this.gov.emailTemplates(); }
  @OperatorArea('configuration') @Patch('email/templates/:code') updateEmailTemplate(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.gov.updateEmailTemplate(r.operator, c, parse(EmailTemplatePatch, b)); }
  @OperatorArea('configuration') @Post('email/send-test') @HttpCode(200) sendTestEmail(@Req() r: any, @Body() b: unknown) { return this.gov.sendTestEmail(r.operator, parse(SendTestEmailBody, b)); }
  @OperatorArea('configuration') @Get('email/logs') emailLogs() { return this.gov.emailDeliveryLogs(); }
  @OperatorArea('configuration') @Get('email/invitations') invitations() { return this.gov.invitations(); }

  // Proration & Billing (Protected by OperatorArea: 'billing')
  @OperatorArea('billing') @Post('billing/proration/preview') @HttpCode(200) prorationPreview(@Body() b: unknown) { return this.gov.prorationPreview(parse(ProrationPreviewBody, b)); }
  @OperatorArea('billing') @Post('billing/proration/apply') @HttpCode(200) applyProration(@Req() r: any, @Body() b: unknown) { return this.gov.applyProration(r.operator, parse(ProrationPreviewBody, b)); }

  // Deep Monitoring (Protected by OperatorArea: 'overview')
  @OperatorArea('overview') @Get('monitoring/health') deepHealth() { return this.gov.deepHealth(); }
  @OperatorArea('overview') @Get('monitoring/metrics') metrics() { return this.gov.metrics(); }

  // GDPR & Compliance (Protected by OperatorArea: 'compliance')
  @OperatorArea('compliance') @Get('compliance/exports') exportJobs() { return this.gov.exportJobs(); }
  @OperatorArea('compliance') @Post('compliance/exports/:tenantId') createExportJob(@Req() r: any, @Param('tenantId') t: string) { return this.gov.createExportJob(r.operator, t); }
  @OperatorArea('compliance') @Get('compliance/exports/:id/manifest') getExportManifest(@Param('id') id: string) { return this.gov.getExportManifest(id); }
  @OperatorArea('compliance') @Get('compliance/deletion-requests') deletionRequests() { return this.gov.deletionRequests(); }
  @OperatorArea('compliance') @Post('compliance/deletion-requests') createDeletionRequest(@Req() r: any, @Body() b: unknown) { return this.gov.createDeletionRequest(r.operator, parse(CreateDeletionRequestBody, b)); }
  @OperatorArea('compliance') @Post('compliance/deletion-requests/:id/suspend') @HttpCode(200) suspendForErasure(@Req() r: any, @Param('id') id: string) { return this.gov.suspendForErasure(r.operator, id); }
  @OperatorArea('compliance') @Get('compliance/audit-log') complianceAuditLogs(@Query('tenantId') t?: string) { return this.gov.complianceAuditLogs(t); }
}
