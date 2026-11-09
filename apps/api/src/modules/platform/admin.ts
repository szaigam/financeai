import { Body, ConflictException, Controller, Get, Inject, Injectable, Patch, Put, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { gatewayState } from './gateways.js';

const OrgBody = z.object({
  name: z.string().min(1).max(160).optional(),
  legalName: z.string().max(160).nullable().optional(),
  registrationNumber: z.string().max(64).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  contactEmail: z.string().email().max(190).nullable().optional(),
  defaultLocale: z.string().min(2).max(16).optional(),
  defaultTimeZone: z.string().min(1).max(64).optional(),
  mfaRequired: z.boolean().optional(),
  uploadApprovalRequired: z.boolean().optional(),
  billingCountry: z.string().length(2).nullable().optional(),
});
const ChoiceBody = z.object({ standards: z.array(z.string()).max(100), jurisdictions: z.array(z.string().length(2)).max(300) });

@Injectable()
export class OrganisationService {
  constructor(@Inject(DB) private db: Db) {}

  async settings(actor: Actor): Promise<any> {
    const [row] = await this.db.query(
      `SELECT t.name, o.legal_name, o.registration_number, o.address, o.contact_email, o.default_locale, o.default_time_zone, o.mfa_required, o.upload_approval_required, o.billing_country, o.updated_at
       FROM tenants t LEFT JOIN organisation_settings o ON o.tenant_id = t.id WHERE t.id = ?`, [actor.tenantId],
    );
    return { ...row, mfa_required: Boolean(row.mfa_required), upload_approval_required: Boolean(row.upload_approval_required) };
  }

  async update(actor: Actor, input: z.infer<typeof OrgBody>) {
    const current = await this.settings(actor);
    if (input.billingCountry && !(await this.db.query('SELECT code FROM jurisdictions WHERE code = ?', [input.billingCountry])).length) {
      throw new UnprocessableEntityException('Unknown country.');
    }
    const pick = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value);
    await this.db.tx(async (tx) => {
      if (input.name) await tx.run('UPDATE tenants SET name = ? WHERE id = ?', [input.name, actor.tenantId]);
      await tx.run(
        `INSERT INTO organisation_settings (tenant_id, legal_name, registration_number, address, contact_email, default_locale, default_time_zone, mfa_required, upload_approval_required, billing_country, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE legal_name = VALUES(legal_name), registration_number = VALUES(registration_number), address = VALUES(address), contact_email = VALUES(contact_email),
           default_locale = VALUES(default_locale), default_time_zone = VALUES(default_time_zone), mfa_required = VALUES(mfa_required), upload_approval_required = VALUES(upload_approval_required), billing_country = VALUES(billing_country), updated_at = VALUES(updated_at)`,
        [actor.tenantId, pick(input.legalName, current.legal_name), pick(input.registrationNumber, current.registration_number), pick(input.address, current.address), pick(input.contactEmail, current.contact_email),
          input.defaultLocale ?? current.default_locale ?? 'en', input.defaultTimeZone ?? current.default_time_zone ?? 'UTC', input.mfaRequired ?? current.mfa_required, input.uploadApprovalRequired ?? current.upload_approval_required, pick(input.billingCountry, current.billing_country), timestamp()],
      );
      await audit(tx, actor, 'organisation.updated', 'tenant', actor.tenantId, input);
    });
    return { ok: true };
  }

  async standards(actor: Actor) {
    const [standards, jurisdictions, chosenStandards, chosenJurisdictions, used] = await Promise.all([
      this.db.query('SELECT code, name FROM accounting_standards ORDER BY name'),
      this.db.query('SELECT code, name FROM jurisdictions ORDER BY name'),
      this.db.query('SELECT standard_code FROM tenant_standards WHERE tenant_id = ?', [actor.tenantId]),
      this.db.query('SELECT jurisdiction_code FROM tenant_jurisdictions WHERE tenant_id = ?', [actor.tenantId]),
      this.db.query('SELECT DISTINCT jurisdiction_code, standard_code FROM legal_entities WHERE tenant_id = ?', [actor.tenantId]),
    ]);
    const usedStandards = new Set(used.map((u) => u.standard_code));
    const usedJurisdictions = new Set(used.map((u) => u.jurisdiction_code));
    const standardSet = new Set(chosenStandards.map((s) => s.standard_code));
    const jurisdictionSet = new Set(chosenJurisdictions.map((s) => s.jurisdiction_code));
    return {
      standards: standards.map((s): any => ({ ...s, selected: standardSet.has(s.code) || usedStandards.has(s.code), in_use: usedStandards.has(s.code) })),
      jurisdictions: jurisdictions.map((j): any => ({ ...j, selected: jurisdictionSet.has(j.code) || usedJurisdictions.has(j.code), in_use: usedJurisdictions.has(j.code) })),
    };
  }

  async setStandards(actor: Actor, input: z.infer<typeof ChoiceBody>) {
    const current = await this.standards(actor);
    const missing = [
      ...current.standards.filter((s) => s.in_use && !input.standards.includes(s.code)).map((s) => s.name),
      ...current.jurisdictions.filter((j) => j.in_use && !input.jurisdictions.includes(j.code)).map((j) => j.name),
    ];
    if (missing.length) throw new ConflictException(`In use by an entity, so it cannot be removed: ${missing.join(', ')}.`);
    if (input.standards.some((c) => !current.standards.find((s) => s.code === c)) || input.jurisdictions.some((c) => !current.jurisdictions.find((j) => j.code === c))) {
      throw new UnprocessableEntityException('Unknown standard or jurisdiction.');
    }
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM tenant_standards WHERE tenant_id = ?', [actor.tenantId]);
      await tx.run('DELETE FROM tenant_jurisdictions WHERE tenant_id = ?', [actor.tenantId]);
      for (const code of new Set(input.standards)) await tx.run('INSERT INTO tenant_standards (tenant_id, standard_code) VALUES (?, ?)', [actor.tenantId, code]);
      for (const code of new Set(input.jurisdictions)) await tx.run('INSERT INTO tenant_jurisdictions (tenant_id, jurisdiction_code) VALUES (?, ?)', [actor.tenantId, code]);
      await audit(tx, actor, 'standards.updated', 'tenant', actor.tenantId, input);
    });
    return { ok: true };
  }

  async formulas() {
    const rows = await this.db.query('SELECT * FROM formula_versions ORDER BY formula_key, version DESC');
    const grouped = new Map<string, any>();
    for (const row of rows) {
      const version = { version: row.version, label: row.label, formula: row.formula, kind: row.kind, lower_is_better: Boolean(row.lower_is_better), effective_from: row.effective_from };
      const entry = grouped.get(row.formula_key);
      if (entry) entry.history.push(version);
      else grouped.set(row.formula_key, { key: row.formula_key, ...version, history: [version] });
    }
    return [...grouped.values()];
  }

  private async detect(actor: Actor, detector: string | null) {
    if (detector === 'calc') {
      try {
        const res = await fetch(`${config.calcUrl}/health`, { signal: AbortSignal.timeout(3_000) });
        return res.ok ? { status: 'CONNECTED', detail: 'Answering health checks.' } : { status: 'ERROR', detail: `Health check returned ${res.status}.` };
      } catch {
        return { status: 'ERROR', detail: 'Not reachable.' };
      }
    }
    if (detector === 'oidc') {
      const [row] = await this.db.query('SELECT COUNT(*) AS n FROM oidc_providers WHERE tenant_id = ? AND is_active = 1', [actor.tenantId]);
      return Number(row.n) ? { status: 'CONNECTED', detail: `${row.n} identity provider(s) set up.` } : { status: 'NOT_CONNECTED', detail: 'No identity provider set up.' };
    }
    if (detector === 'payments') {
      const gateways = await this.db.query('SELECT * FROM payment_gateways WHERE is_enabled = 1 ORDER BY sort_order');
      const ready = gateways.filter((g) => gatewayState(g).configured);
      if (!ready.length) return { status: 'NOT_CONNECTED', detail: 'No gateway has its keys configured, so no payment can be taken.' };
      return { status: 'CONNECTED', detail: ready.map((g) => `${g.display_name} (${g.mode === 'LIVE' ? 'live' : 'test'} mode)`).join(', ') };
    }
    return { status: 'NOT_CONNECTED', detail: null };
  }

  async integrations(actor: Actor) {
    const rows = await this.db.query('SELECT * FROM integration_catalog ORDER BY sort_order');
    return Promise.all(rows.map(async (r) => {
      const { status, detail } = await this.detect(actor, r.detector);
      return { code: r.code, label: r.label, category: r.category, description: r.description, status, detail };
    }));
  }
}

@Controller('org')
export class OrganisationController {
  constructor(@Inject(OrganisationService) private org: OrganisationService) {}

  @Get('settings') @RequirePermission('org.manage')
  settings(@CurrentActor() actor: Actor) { return this.org.settings(actor); }

  @Patch('settings') @RequirePermission('org.manage')
  update(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.org.update(actor, parse(OrgBody, body)); }

  @Get('standards') @RequirePermission('standards.manage')
  standards(@CurrentActor() actor: Actor) { return this.org.standards(actor); }

  @Put('standards') @RequirePermission('standards.manage')
  setStandards(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.org.setStandards(actor, parse(ChoiceBody, body)); }

  @Get('formulas') @RequirePermission('formulas.read')
  formulas() { return this.org.formulas(); }

  @Get('integrations') @RequirePermission('integrations.read')
  integrations(@CurrentActor() actor: Actor) { return this.org.integrations(actor); }
}

