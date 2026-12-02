import { Delete,
  Body, ConflictException, Controller, ForbiddenException, Get, HttpException, Inject, NotFoundException, Param, Patch, Post, Query, Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, hashPassword, holdsAnywhere, Public, RequirePermission, startSession } from '../auth/auth.js';
import { DB, type Db, getSetting, timestamp } from '../db/db.js';
import { parse, patchOf, removeRecord } from '../http.js';
import { audit, canAccessEntity, loadEntity } from '../ledger/entities.js';
import { isoDate } from '../ledger/journals.service.js';
import { sendVerification } from '../modules/platform/public-site.js';
import {
  applyAccountTemplate, assertCompanyRoles, assertRoleCodes, type CompanyRole, createEntity, createTenant, createUser, fiscalYearStartFor, generatePeriods,
  addCompanyRole, ENTITY_PROFILE_COLUMNS, setCompanyRoles, setUserAccess,
} from './provision.js';

const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
/** Company profile fields beyond its accounting settings; each is optional and an empty value clears it. */
const EntityProfile = z.object({
  legalName: optionalText(200),
  registrationNumber: optionalText(64),
  companyTypeCode: optionalText(24),
  industryCode: optionalText(24),
  addressLine: optionalText(255),
  city: optionalText(96),
  postalCode: optionalText(24),
  contactEmail: z.union([z.literal(''), z.string().trim().email().max(190)]).nullish().transform((v) => (v ? v : null)),
  contactPhone: optionalText(40),
  timeZone: optionalText(64),
});
const EntityBody = z.object({
  name: z.string().trim().min(1).max(160),
  jurisdictionCode: z.string().length(2),
  functionalCurrency: z.string().length(3),
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
  standardCode: z.string().min(1),
}).merge(EntityProfile.partial());
const CompanyAccess = z.object({
  /** People with access to chosen companies only, who are given access to this one. */
  userIds: z.array(z.string().min(1)).max(500).default([]),
  /** Roles held in this company only. */
  companyRoles: z.array(z.object({ userId: z.string().min(1), roleCode: z.string().min(1) })).max(500).default([]),
});
const EntityCreate = EntityBody.merge(CompanyAccess);
const EntityPatch = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  jurisdictionCode: z.string().length(2).optional(),
  standardCode: z.string().min(1).optional(),
  /** Allowed only while the company has no journals, so no recorded amount changes meaning. */
  functionalCurrency: z.string().length(3).optional(),
  /**
   * Allowed while no period is closed. Periods are calendar months and stay as they are; only where the financial
   * year starts moves, which changes year-to-date ranges and the year boundaries reports use.
   */
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
}).merge(EntityProfile.partial());

/** Master references and the one-registration-number-per-country rule, checked before any write. */
async function assertEntityProfile(db: Db, tenantId: string, input: Partial<z.infer<typeof EntityProfile>>, jurisdictionCode: string, exceptId?: string) {
  if (input.companyTypeCode && !(await db.query('SELECT code FROM company_types WHERE code = ? AND is_active = 1', [input.companyTypeCode])).length) {
    throw new UnprocessableEntityException('Unknown company type.');
  }
  if (input.industryCode && !(await db.query('SELECT code FROM industries WHERE code = ? AND is_active = 1', [input.industryCode])).length) {
    throw new UnprocessableEntityException('Unknown industry.');
  }
  if (input.timeZone) {
    try { new Intl.DateTimeFormat('en', { timeZone: input.timeZone }); } catch { throw new UnprocessableEntityException('Unknown time zone.'); }
  }
  if (input.registrationNumber) {
    const [taken] = await db.query(
      'SELECT name FROM legal_entities WHERE tenant_id = ? AND jurisdiction_code = ? AND registration_number = ? AND id <> ?',
      [tenantId, jurisdictionCode, input.registrationNumber, exceptId ?? ''],
    );
    if (taken) throw new ConflictException(`${taken.name} already has registration number ${input.registrationNumber} in this country.`);
  }
}

async function assertPassword(db: Db, password: string) {
  const min = await getSetting(db, 'password_min_length');
  if (password.length < min) throw new UnprocessableEntityException(`Use a password of at least ${min} characters.`);
}

async function assertEntityReferences(db: Db, input: { jurisdictionCode?: string; functionalCurrency?: string; standardCode?: string }) {
  const checks: [string | undefined, string, string][] = [
    [input.jurisdictionCode, 'SELECT code FROM jurisdictions WHERE code = ?', 'Unknown jurisdiction.'],
    [input.functionalCurrency, 'SELECT code FROM currencies WHERE code = ?', 'Unknown currency.'],
    [input.standardCode, 'SELECT code FROM accounting_standards WHERE code = ?', 'Unknown accounting standard.'],
  ];
  for (const [value, sql, message] of checks) {
    if (value && !(await db.query(sql, [value])).length) throw new UnprocessableEntityException(message);
  }
}

const SignupBody = EntityBody.extend({
  organisation: z.string().min(1).max(160),
  adminName: z.string().min(1).max(160),
  email: z.string().email().max(190),
  password: z.string().min(1).max(200),
});

@Controller('onboarding')
export class OnboardingController {
  constructor(@Inject(DB) private db: Db) {}

  @Public()
  @Get('options')
  async options() {
    const [currencies, jurisdictions, standards] = await Promise.all([
      this.db.query('SELECT code, name FROM currencies WHERE is_active = 1 ORDER BY code'),
      this.db.query('SELECT code, name FROM jurisdictions WHERE is_active = 1 ORDER BY name'),
      this.db.query('SELECT code, name FROM accounting_standards WHERE is_active = 1 ORDER BY name'),
    ]);
    return { currencies, jurisdictions, standards, enabled: (await getSetting(this.db, 'signup_enabled')) === 1 };
  }

  @Public()
  @Post()
  async signup(@Body() body: unknown, @Res({ passthrough: true }) res: any) {
    if ((await getSetting(this.db, 'signup_enabled')) !== 1) throw new HttpException('Sign-up is disabled.', 403);
    const input = parse(SignupBody, body);
    await assertPassword(this.db, input.password);
    await assertEntityReferences(this.db, input);
    const [taken] = await this.db.query('SELECT id FROM users WHERE email = ?', [input.email.toLowerCase()]);
    if (taken) throw new ConflictException('An account with this email already exists.');

    const userId = await this.db.tx(async (tx) => {
      const tenantId = await createTenant(tx, input.organisation);
      const id = await createUser(tx, tenantId, {
        email: input.email, name: input.adminName, password: input.password, roles: ['ADMIN'],
      });
      const entityId = await createEntity(tx, tenantId, input);
      await applyAccountTemplate(tx, tenantId);
      await generatePeriods(tx, tenantId, entityId, fiscalYearStartFor(new Date(), input.fiscalYearStartMonth), input.fiscalYearStartMonth);
      await audit(tx, { id, tenantId, name: input.adminName }, 'organisation.created', 'tenant', tenantId, { name: input.organisation });
      return id;
    });
    await startSession(this.db, res, userId);
    // A link to confirm the address; the answer is the provider's, so the screen can say whether it was sent.
    const [user]: any[] = await this.db.query('SELECT id, email, name FROM users WHERE id = ?', [userId]);
    const verification = await sendVerification(this.db, user);
    return { ok: true, verification_email: verification.status };
  }
}

@Controller('entities')
export class EntitiesController {
  constructor(@Inject(DB) private db: Db) {}

  @Post()
  @RequirePermission('entities.manage')
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const { userIds, companyRoles, ...input } = parse(EntityCreate, body);
    await assertEntityReferences(this.db, input);
    await assertEntityProfile(this.db, actor.tenantId, input, input.jurisdictionCode);
    const people = [...new Set([...userIds, ...companyRoles.map((r) => r.userId)])];
    if (people.length) {
      const found = await this.db.query('SELECT id FROM users WHERE tenant_id = ? AND id IN (?)', [actor.tenantId, people]);
      if (found.length !== people.length) throw new UnprocessableEntityException('Unknown user.');
    }
    await assertRoleCodes(this.db, actor.tenantId, companyRoles.map((r) => r.roleCode));
    const id = await this.db.tx(async (tx) => {
      const entityId = await createEntity(tx, actor.tenantId, input);
      await generatePeriods(tx, actor.tenantId, entityId, fiscalYearStartFor(new Date(), input.fiscalYearStartMonth), input.fiscalYearStartMonth);
      // A restricted administrator keeps access to what they just created.
      if (actor.entityIds) await tx.run('INSERT INTO user_entities (user_id, entity_id) VALUES (?, ?)', [actor.id, entityId]);
      for (const userId of userIds) await tx.run('INSERT IGNORE INTO user_entities (user_id, entity_id) VALUES (?, ?)', [userId, entityId]);
      // The same rule as Users & Permissions: a role is refused for a company where it would grant nothing.
      await assertCompanyRoles(tx, actor.tenantId, companyRoles.map((r) => ({ entityId, roleCode: r.roleCode })));
      for (const r of companyRoles) await addCompanyRole(tx, r.userId, entityId, r.roleCode);
      await audit(tx, actor, 'entity.created', 'entity', entityId, { ...input, userIds, companyRoles });
      return entityId;
    });
    return { id };
  }

  @Patch(':id')
  @RequirePermission('entities.manage')
  async update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(EntityPatch, body);
    await assertEntityReferences(this.db, input);
    const entity = await loadEntity(this.db, actor, id);
    const jurisdictionCode = input.jurisdictionCode ?? entity.jurisdiction_code;
    const registrationNumber = input.registrationNumber === undefined ? entity.registration_number : input.registrationNumber;
    await assertEntityProfile(this.db, actor.tenantId, { ...input, registrationNumber }, jurisdictionCode, id);
    if (input.functionalCurrency && input.functionalCurrency !== entity.functional_currency) {
      const [{ n }] = await this.db.query('SELECT COUNT(*) AS n FROM journals WHERE entity_id = ?', [id]);
      if (Number(n)) throw new UnprocessableEntityException('The functional currency cannot change once the company has journals, because every recorded amount is in it.');
    }
    const fyChanges = input.fiscalYearStartMonth !== undefined && input.fiscalYearStartMonth !== Number(entity.fiscal_year_start_month);
    if (fyChanges) {
      const [{ n }] = await this.db.query(`SELECT COUNT(*) AS n FROM accounting_periods WHERE entity_id = ? AND status = 'CLOSED'`, [id]);
      if (Number(n)) throw new UnprocessableEntityException('The financial year cannot change once a period is closed. Reopen the closed periods first.');
    }
    const changes = ([
      ['name', input.name], ['jurisdiction_code', input.jurisdictionCode], ['standard_code', input.standardCode], ['functional_currency', input.functionalCurrency],
      ['fiscal_year_start_month', fyChanges ? input.fiscalYearStartMonth : undefined],
      ...Object.entries(ENTITY_PROFILE_COLUMNS).map(([key, column]) => [column, (input as Record<string, unknown>)[key]]),
    ] as [string, unknown][]).filter(([, v]) => v !== undefined);
    await this.db.tx(async (tx) => {
      if (changes.length) {
        await tx.run(`UPDATE legal_entities SET ${changes.map(([c]) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...changes.map(([, v]) => v), timestamp(), id]);
      }
      if (fyChanges) {
        // Every financial year that the existing periods touch, under the new start, gets all twelve months.
        const [range] = await tx.query('SELECT MIN(start_date) AS first, MAX(end_date) AS last FROM accounting_periods WHERE entity_id = ?', [id]);
        if (range?.first) {
          const startMonth = input.fiscalYearStartMonth!;
          const from = fiscalYearStartFor(new Date(`${String(range.first).slice(0, 10)}T00:00:00Z`), startMonth);
          const to = fiscalYearStartFor(new Date(`${String(range.last).slice(0, 10)}T00:00:00Z`), startMonth);
          for (let year = from; year <= to; year++) await generatePeriods(tx, actor.tenantId, id, year, startMonth);
        }
      }
      const before = Object.fromEntries(changes.map(([c]) => [c, entity[c] ?? null]));
      await audit(tx, actor, 'entity.updated', 'entity', id, { before, after: Object.fromEntries(changes) });
    });
    return { ok: true };
  }
}

const UserBody = z.object({
  email: z.string().email().max(190),
  name: z.string().min(1).max(160),
  password: z.string().min(1).max(200),
  /** Organisation roles, which apply in every company the user can open. */
  roles: z.array(z.string()).default([]),
  locale: z.string().min(2).max(16).default('en'),
  timeZone: z.string().min(1).max(64).default('UTC'),
  allEntities: z.boolean().default(true),
  entityIds: z.array(z.string()).default([]),
  /** Roles held for one company only. */
  companyRoles: z.array(z.object({ entityId: z.string().min(1), roleCode: z.string().min(1) })).max(500).default([]),
});
const UserPatch = patchOf(UserBody.omit({ email: true, password: true })).extend({
  isActive: z.boolean().optional(),
  password: z.string().min(1).max(200).optional(),
});

@Controller('users')
export class UsersController {
  constructor(@Inject(DB) private db: Db) {}

  /** Checks what a request changes; the caller checks the user still ends up with a role. */
  private async assertAccessInput(actor: Actor, roles: string[], entityIds: string[], companyRoles: CompanyRole[]) {
    await assertRoleCodes(this.db, actor.tenantId, roles);
    await assertCompanyRoles(this.db, actor.tenantId, companyRoles);
    for (const id of [...entityIds, ...companyRoles.map((c) => c.entityId)]) await loadEntity(this.db, actor, id);
  }

  @Get()
  @RequirePermission('users.manage')
  async list(@CurrentActor() actor: Actor) {
    const users = await this.db.query(
      `SELECT id, email, name, locale, time_zone, all_entities, is_active, created_at FROM users
       WHERE tenant_id = ? ORDER BY name`,
      [actor.tenantId],
    );
    const roles = await this.db.query(
      `SELECT ur.user_id, ur.role_code FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE u.tenant_id = ?
       UNION ALL SELECT ut.user_id, ut.role_code FROM user_tenant_roles ut JOIN users u ON u.id = ut.user_id WHERE u.tenant_id = ?`,
      [actor.tenantId, actor.tenantId],
    );
    const entities = await this.db.query(
      `SELECT ue.user_id, ue.entity_id FROM user_entities ue JOIN users u ON u.id = ue.user_id WHERE u.tenant_id = ?`, [actor.tenantId],
    );
    const companyRoles = await this.db.query(
      `SELECT g.user_id, g.entity_id, g.role_code FROM user_entity_roles g JOIN users u ON u.id = g.user_id WHERE u.tenant_id = ?`, [actor.tenantId],
    );
    return users.map((u) => ({
      ...u,
      all_entities: Boolean(u.all_entities),
      is_active: Boolean(u.is_active),
      roles: roles.filter((r) => r.user_id === u.id).map((r) => r.role_code),
      entity_ids: entities.filter((e) => e.user_id === u.id).map((e) => e.entity_id),
      company_roles: companyRoles.filter((c) => c.user_id === u.id).map((c) => ({ entityId: c.entity_id, roleCode: c.role_code })),
    }));
  }

  @Post()
  @RequirePermission('users.manage')
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(UserBody, body);
    await assertPassword(this.db, input.password);
    if (!input.roles.length && !input.companyRoles.length) throw new UnprocessableEntityException('Give the user at least one role, for the organisation or for a company.');
    await this.assertAccessInput(actor, input.roles, input.entityIds, input.companyRoles);
    const [taken] = await this.db.query('SELECT id FROM users WHERE email = ?', [input.email.toLowerCase()]);
    if (taken) throw new ConflictException('An account with this email already exists.');
    const id = await this.db.tx(async (tx) => {
      const userId = await createUser(tx, actor.tenantId, input);
      await setCompanyRoles(tx, userId, input.companyRoles);
      await audit(tx, actor, 'user.created', 'user', userId, { email: input.email, roles: input.roles, companyRoles: input.companyRoles });
      return userId;
    });
    return { id };
  }

  @Patch(':id')
  @RequirePermission('users.manage')
  async update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(UserPatch, body);
    const [user] = await this.db.query('SELECT * FROM users WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!user) throw new NotFoundException('User not found.');
    if (id === actor.id && (input.isActive === false || (input.roles && !input.roles.includes('ADMIN') && actor.roles.includes('ADMIN')))) {
      throw new ForbiddenException('You cannot remove your own access.');
    }
    if (input.password) await assertPassword(this.db, input.password);
    const currentRoles = (await this.db.query('SELECT role_code FROM user_roles WHERE user_id = ? UNION ALL SELECT role_code FROM user_tenant_roles WHERE user_id = ?', [id, id])).map((r) => r.role_code);
    const currentEntities = (await this.db.query('SELECT entity_id FROM user_entities WHERE user_id = ?', [id])).map((r) => r.entity_id);
    const roles = input.roles ?? currentRoles;
    const entityIds = input.entityIds ?? currentEntities;
    const currentCompanyRoles: CompanyRole[] = (await this.db.query('SELECT entity_id, role_code FROM user_entity_roles WHERE user_id = ?', [id]))
      .map((r) => ({ entityId: r.entity_id, roleCode: r.role_code }));
    const companyRoles = input.companyRoles ?? currentCompanyRoles;
    await this.assertAccessInput(actor, roles, input.entityIds ?? [], input.companyRoles ?? []);
    if (!roles.length && !companyRoles.length) throw new UnprocessableEntityException('Give the user at least one role, for the organisation or for a company.');
    const passwordHash = input.password ? await hashPassword(input.password) : user.password_hash;
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE users SET name = ?, locale = ?, time_zone = ?, all_entities = ?, is_active = ?, password_hash = ? WHERE id = ?`,
        [input.name ?? user.name, input.locale ?? user.locale, input.timeZone ?? user.time_zone,
          input.allEntities ?? Boolean(user.all_entities), input.isActive ?? Boolean(user.is_active), passwordHash, id],
      );
      await setUserAccess(tx, id, roles, entityIds);
      if (input.companyRoles) await setCompanyRoles(tx, id, input.companyRoles);
      const { password: _password, ...logged } = input;
      await audit(tx, actor, 'user.updated', 'user', id, { ...logged, passwordChanged: Boolean(input.password) });
    });
    return { ok: true };
  }
}

const DimensionBody = z.object({ typeCode: z.string().min(1), code: z.string().min(1).max(32), name: z.string().min(1).max(160) });
const DimensionPatch = z.object({ name: z.string().min(1).max(160).optional(), isActive: z.boolean().optional() });

@Controller('dimensions')
export class DimensionsController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor) {
    return this.db.query(
      `SELECT d.id, d.type_code, d.code, d.name, d.is_active, t.label AS type_label
       FROM dimensions d JOIN dimension_types t ON t.code = d.type_code
       WHERE d.tenant_id = ? ORDER BY t.sort_order, d.code`,
      [actor.tenantId],
    );
  }

  @Post()
  @RequirePermission('dimensions.manage')
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(DimensionBody, body);
    const [type] = await this.db.query('SELECT code FROM dimension_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown dimension type.');
    const [existing] = await this.db.query(
      'SELECT id FROM dimensions WHERE tenant_id = ? AND type_code = ? AND code = ?', [actor.tenantId, input.typeCode, input.code],
    );
    if (existing) throw new ConflictException(`${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO dimensions (id, tenant_id, type_code, code, name, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.typeCode, input.code, input.name, timestamp()],
      );
      await audit(tx, actor, 'dimension.created', 'dimension', id, input);
    });
    return { id };
  }

  @Patch(':id')
  @RequirePermission('dimensions.manage')
  async update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(DimensionPatch, body);
    const [row] = await this.db.query('SELECT * FROM dimensions WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Dimension not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE dimensions SET name = ?, is_active = ? WHERE id = ?', [input.name ?? row.name, input.isActive ?? Boolean(row.is_active), id]);
      await audit(tx, actor, 'dimension.updated', 'dimension', id, input);
    });
    return { ok: true };
  }

  @Delete(':id')
  @RequirePermission('dimensions.manage')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return removeRecord(this.db, actor, { table: 'dimensions', id, label: 'Dimension', subject: 'dimension' });
  }
}

const RateBody = z.object({
  fromCurrency: z.string().length(3),
  toCurrency: z.string().length(3),
  rateDate: isoDate,
  rate: z.string().regex(/^\d{1,9}(\.\d{1,10})?$/, 'Use a positive rate with up to 10 decimals'),
  source: z.string().max(64).optional().nullable(),
});
const RateLookup = z.object({ from: z.string().length(3), to: z.string().length(3), date: isoDate });

@Controller('exchange-rates')
export class ExchangeRatesController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor) {
    return this.db.query(
      `SELECT id, from_currency, to_currency, rate_date, rate, source FROM exchange_rates
       WHERE tenant_id = ? ORDER BY rate_date DESC, from_currency, to_currency LIMIT 500`,
      [actor.tenantId],
    );
  }

  /** The latest rate on or before the date, so a journal dated on a non-trading day still finds one. */
  @Get('lookup')
  @RequirePermission('ledger.read')
  async lookup(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(RateLookup, query);
    const [row] = await this.db.query(
      `SELECT rate, rate_date, source FROM exchange_rates
       WHERE tenant_id = ? AND from_currency = ? AND to_currency = ? AND rate_date <= ?
       ORDER BY rate_date DESC LIMIT 1`,
      [actor.tenantId, q.from, q.to, q.date],
    );
    return row ?? null;
  }

  @Post()
  @RequirePermission('rates.manage')
  async upsert(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(RateBody, body);
    if (input.fromCurrency === input.toCurrency) throw new UnprocessableEntityException('Choose two different currencies.');
    if (Number(input.rate) <= 0) throw new UnprocessableEntityException('Exchange rate must be positive.');
    await assertEntityReferences(this.db, { functionalCurrency: input.fromCurrency });
    await assertEntityReferences(this.db, { functionalCurrency: input.toCurrency });
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO exchange_rates (id, tenant_id, from_currency, to_currency, rate_date, rate, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE rate = VALUES(rate), source = VALUES(source)`,
        [id, actor.tenantId, input.fromCurrency, input.toCurrency, input.rateDate, input.rate, input.source ?? null, timestamp()],
      );
      await audit(tx, actor, 'rate.saved', 'exchange_rate', id, input);
    });
    return { ok: true };
  }

  /** Documents and journals keep the rate they used, so removing a saved rate never restates them. */
  @Delete(':id')
  @RequirePermission('rates.manage')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return removeRecord(this.db, actor, { table: 'exchange_rates', id, label: 'Exchange rate', subject: 'exchange_rate' });
  }
}

@Controller()
export class ContextController {
  constructor(@Inject(DB) private db: Db) {}

  @Get('context')
  async context(@CurrentActor() actor: Actor) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [actor.tenantId]);
    const [entities, currencies, jurisdictions, standards, subtypes, cashFlowTags, dimensionTypes, roles, permissions, rolePermissions, modules, subledgers, documentTypes, taxTypes, filingFrequencies, depreciationMethods, costingMethods, itemTypes, stockTypes, reportingScales] = await Promise.all([
      this.db.query(
        `SELECT e.id, e.name, e.legal_name, e.registration_number, e.jurisdiction_code, e.functional_currency, e.fiscal_year_start_month, e.standard_code,
           e.status_code, s.name AS accounting_standard, c.minor_units,
           COALESCE(a.reporting_scale, 'UNITS') AS reporting_scale, a.ratio_basis
         FROM legal_entities e
         JOIN currencies c ON c.code = e.functional_currency
         JOIN accounting_standards s ON s.code = e.standard_code
         LEFT JOIN entity_financial_assumptions a ON a.entity_id = e.id
         WHERE e.tenant_id = ? ORDER BY e.status_code = 'ARCHIVED', e.name`,
        [actor.tenantId],
      ),
      this.db.query('SELECT code, name, minor_units FROM currencies WHERE is_active = 1 ORDER BY code'),
      this.db.query('SELECT code, name FROM jurisdictions WHERE is_active = 1 ORDER BY name'),
      this.db.query('SELECT code, name FROM accounting_standards WHERE is_active = 1 ORDER BY name'),
      this.db.query('SELECT code, label, account_type, default_cash_flow_tag FROM account_subtypes ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM cash_flow_tags ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM dimension_types ORDER BY sort_order'),
      // Platform roles, then this organisation's own; nothing from another organisation.
      this.db.query(
        `SELECT code, name, description, FALSE AS is_custom FROM roles
         UNION ALL SELECT code, name, description, TRUE FROM tenant_roles WHERE tenant_id = ? ORDER BY is_custom, name`, [actor.tenantId],
      ),
      this.db.query('SELECT code, description, scope FROM permissions ORDER BY code'),
      this.db.query(
        `SELECT role_code, permission_code FROM role_permissions
         UNION ALL SELECT p.role_code, p.permission_code FROM tenant_role_permissions p JOIN tenant_roles t ON t.code = p.role_code WHERE t.tenant_id = ?`,
        [actor.tenantId],
      ),
      // A module customers may not have yet (planned, in testing, disabled) is not shown at all.
      this.db.query(`SELECT m.code, m.parent_code, m.label, m.icon, m.route, m.permission_code, m.description, m.nav_section FROM modules m
        JOIN module_release_states r ON r.code = m.release_state_code WHERE r.is_customer_available = 1 ORDER BY m.sort_order, m.code`),
      this.db.query('SELECT code, label, party_label, party_plural, document_plural, settlement_label, settlement_plural FROM subledgers ORDER BY sort_order'),
      this.db.query('SELECT code, ledger_code, label, direction, is_system FROM document_types ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM tax_types ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM tax_filing_frequencies ORDER BY sort_order'),
      this.db.query('SELECT code, label, needs_rate, needs_units FROM depreciation_methods ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM costing_methods ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM item_types ORDER BY sort_order'),
      this.db.query('SELECT code, label, flow, needs_offset FROM stock_document_types WHERE is_system = 0 ORDER BY sort_order'),
      // How a company's amounts can be shown (units to billions, with lakhs and crores); screens format with these.
      this.db.query('SELECT code, label, divisor, suffix FROM reporting_scales ORDER BY sort_order'),
    ]);
    return {
      tenant,
      user: actor,
      entities: entities.filter((e) => canAccessEntity(actor, e.id)),
      currencies, jurisdictions, standards, subtypes, cashFlowTags, dimensionTypes, permissions, rolePermissions,
      roles: roles.map((r) => ({ ...r, is_custom: Boolean(Number(r.is_custom)) })),
      taxTypes, filingFrequencies, depreciationMethods, costingMethods, itemTypes, stockTypes,
      reportingScales: reportingScales.map((r: any) => ({ ...r, divisor: String(r.divisor) })),
      subledgers, documentTypes: documentTypes.map((t) => ({ ...t, is_system: Boolean(t.is_system) })),
      // Unbuilt modules have no route and stay listed; built ones are removed when the user lacks permission.
      modules: modules.filter((m) => !m.permission_code || holdsAnywhere(actor, m.permission_code)),
    };
  }
}
