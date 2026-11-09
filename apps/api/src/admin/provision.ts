import { UnprocessableEntityException } from '@nestjs/common';
import { hashPassword } from '../auth/auth.js';
import { type Queryable, timestamp } from '../db/db.js';
import { plugins } from '../plugin.js';

export function monthlyPeriods(startYear: number, startMonth: number) {
  const label = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return Array.from({ length: 12 }, (_, i) => {
    const first = new Date(Date.UTC(startYear, startMonth - 1 + i, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    return { name: label.format(first), start: first.toISOString().slice(0, 10), end: last.toISOString().slice(0, 10) };
  });
}

export function fiscalYearStartFor(date: Date, startMonth: number) {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() + 1 >= startMonth ? year : year - 1;
}

export async function createTenant(db: Queryable, name: string) {
  const id = crypto.randomUUID();
  await db.run('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)', [id, name, timestamp()]);
  return id;
}

export interface UserInput {
  email: string; name: string; password: string; roles: string[];
  locale?: string; timeZone?: string; allEntities?: boolean; entityIds?: string[];
}

export async function createUser(db: Queryable, tenantId: string, input: UserInput) {
  const id = crypto.randomUUID();
  await db.run(
    `INSERT INTO users (id, tenant_id, email, name, password_hash, locale, time_zone, all_entities, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, tenantId, input.email.toLowerCase(), input.name, await hashPassword(input.password),
      input.locale ?? 'en', input.timeZone ?? 'UTC', input.allEntities ?? true, timestamp()],
  );
  await setUserAccess(db, id, input.roles, input.entityIds ?? []);
  return id;
}

/**
 * Replaces a user's roles and companies. A role is either a platform role or one of the user's own organisation's
 * roles; callers check the codes first (assertRoleCodes), so here each code only needs sorting into its table.
 */
export async function setUserAccess(db: Queryable, userId: string, roles: string[], entityIds: string[]) {
  const own = roles.length
    ? new Set((await db.query(
      `SELECT t.code FROM tenant_roles t JOIN users u ON u.tenant_id = t.tenant_id WHERE u.id = ? AND t.code IN (${roles.map(() => '?').join(',')})`,
      [userId, ...roles],
    )).map((r) => r.code as string))
    : new Set<string>();
  await db.run('DELETE FROM user_roles WHERE user_id = ?', [userId]);
  await db.run('DELETE FROM user_tenant_roles WHERE user_id = ?', [userId]);
  await db.run('DELETE FROM user_entities WHERE user_id = ?', [userId]);
  for (const role of roles) {
    await db.run(`INSERT INTO ${own.has(role) ? 'user_tenant_roles' : 'user_roles'} (user_id, role_code) VALUES (?, ?)`, [userId, role]);
  }
  for (const entityId of entityIds) await db.run('INSERT INTO user_entities (user_id, entity_id) VALUES (?, ?)', [userId, entityId]);
}

export interface CompanyRole { entityId: string; roleCode: string }

/** Replaces a user's company roles. Callers check them first (assertCompanyRoles). */
/** Gives a person one role in one company, as a platform role or the organisation's own; a repeat is ignored. */
export async function addCompanyRole(db: Queryable, userId: string, entityId: string, roleCode: string) {
  const [own] = await db.query('SELECT t.code FROM tenant_roles t JOIN users u ON u.tenant_id = t.tenant_id WHERE u.id = ? AND t.code = ?', [userId, roleCode]);
  await db.run(
    'INSERT IGNORE INTO user_entity_roles (user_id, entity_id, platform_role_code, tenant_role_code) VALUES (?, ?, ?, ?)',
    [userId, entityId, own ? null : roleCode, own ? roleCode : null],
  );
}

export async function setCompanyRoles(db: Queryable, userId: string, companyRoles: CompanyRole[]) {
  await db.run('DELETE FROM user_entity_roles WHERE user_id = ?', [userId]);
  for (const { entityId, roleCode } of companyRoles) await addCompanyRole(db, userId, entityId, roleCode);
}

/**
 * Each company must belong to the organisation and each role must be one it may use. A role is refused for a company
 * when none of its permissions can be held per company, because it would grant nothing there.
 */
export async function assertCompanyRoles(db: Queryable, tenantId: string, companyRoles: CompanyRole[]) {
  if (!companyRoles.length) return;
  await assertRoleCodes(db, tenantId, companyRoles.map((c) => c.roleCode));
  for (const { entityId, roleCode } of companyRoles) {
    if (!(await db.query('SELECT id FROM legal_entities WHERE id = ? AND tenant_id = ?', [entityId, tenantId])).length) {
      throw new UnprocessableEntityException('Unknown company.');
    }
    const [usable] = await db.query(
      `SELECT 1 AS ok FROM role_permissions rp JOIN permissions p ON p.code = rp.permission_code WHERE rp.role_code = ? AND p.scope = 'COMPANY'
       UNION SELECT 1 FROM tenant_role_permissions tp JOIN permissions p ON p.code = tp.permission_code WHERE tp.role_code = ? AND p.scope = 'COMPANY'`,
      [roleCode, roleCode],
    );
    if (!usable) throw new UnprocessableEntityException('This role has no permissions that can be held for one company. Give it as an organisation role instead.');
  }
}

/** Refuses any code that is neither a platform role nor a role of this organisation. */
export async function assertRoleCodes(db: Queryable, tenantId: string, roles: string[]) {
  const unique = [...new Set(roles)];
  if (!unique.length) return;
  const marks = unique.map(() => '?').join(',');
  const [platform, own] = await Promise.all([
    db.query(`SELECT code FROM roles WHERE code IN (${marks})`, unique),
    db.query(`SELECT code FROM tenant_roles WHERE tenant_id = ? AND code IN (${marks})`, [tenantId, ...unique]),
  ]);
  if (platform.length + own.length !== unique.length) throw new UnprocessableEntityException('Unknown role.');
}

export interface EntityInput {
  name: string; jurisdictionCode: string; functionalCurrency: string; fiscalYearStartMonth: number; standardCode: string;
  legalName?: string | null; registrationNumber?: string | null; companyTypeCode?: string | null; industryCode?: string | null;
  addressLine?: string | null; city?: string | null; postalCode?: string | null; contactEmail?: string | null; contactPhone?: string | null; timeZone?: string | null;
}

/** Profile columns a company may carry beyond its accounting settings, by input name. One list for create and edit. */
export const ENTITY_PROFILE_COLUMNS = {
  legalName: 'legal_name', registrationNumber: 'registration_number', companyTypeCode: 'company_type_code', industryCode: 'industry_code',
  addressLine: 'address_line', city: 'city', postalCode: 'postal_code', contactEmail: 'contact_email', contactPhone: 'contact_phone', timeZone: 'time_zone',
} as const;

export async function createEntity(db: Queryable, tenantId: string, input: EntityInput) {
  const id = crypto.randomUUID();
  const profile = Object.entries(ENTITY_PROFILE_COLUMNS).map(([key, column]) => [column, (input as any)[key] || null] as const);
  await db.run(
    `INSERT INTO legal_entities (id, tenant_id, name, jurisdiction_code, functional_currency, fiscal_year_start_month,
       standard_code, ${profile.map(([c]) => c).join(', ')}, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ${profile.map(() => '?').join(', ')}, ?)`,
    [id, tenantId, input.name, input.jurisdictionCode, input.functionalCurrency, input.fiscalYearStartMonth, input.standardCode, ...profile.map(([, v]) => v), timestamp()],
  );
  return id;
}

/** Adds the periods of a fiscal year that do not exist yet and returns how many were created. */
export async function generatePeriods(db: Queryable, tenantId: string, entityId: string, startYear: number, startMonth: number) {
  const periods = monthlyPeriods(startYear, startMonth);
  const existing = await db.query('SELECT start_date FROM accounting_periods WHERE entity_id = ?', [entityId]);
  const taken = new Set(existing.map((p) => p.start_date));
  const missing = periods.filter((p) => !taken.has(p.start));
  for (const p of missing) {
    await db.run(
      'INSERT INTO accounting_periods (id, tenant_id, entity_id, name, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), tenantId, entityId, p.name, p.start, p.end],
    );
  }
  return missing.length;
}

export async function applyAccountTemplate(db: Queryable, tenantId: string, templateCode = 'STANDARD') {
  const rows = await db.query('SELECT code, name, subtype, cash_flow_tag FROM account_templates WHERE template_code = ?', [templateCode]);
  const created: Record<string, string> = {};
  for (const row of rows) {
    const id = crypto.randomUUID();
    created[row.code] = id;
    await db.run(
      'INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, tenantId, row.code, row.name, row.subtype, row.cash_flow_tag, timestamp()],
    );
  }
  const roles = await db.query('SELECT code, default_account_code FROM control_account_roles');
  for (const role of roles) {
    await db.run('INSERT INTO control_accounts (tenant_id, role_code, account_id) VALUES (?, ?, ?)', [tenantId, role.code, created[role.default_account_code]]);
  }
  const categories = await db.query('SELECT * FROM expense_category_templates');
  for (const c of categories) {
    await db.run(
      'INSERT INTO expense_categories (id, tenant_id, code, name, account_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), tenantId, c.code, c.name, created[c.account_code], timestamp()],
    );
  }
  const classes = await db.query('SELECT * FROM asset_class_templates');
  for (const c of classes) {
    await db.run(
      `INSERT INTO asset_classes (id, tenant_id, code, name, method, life_months, cost_account_id, depreciation_account_id, expense_account_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), tenantId, c.code, c.name, c.method, c.life_months, created[c.cost_account_code], created[c.depreciation_account_code], created[c.expense_account_code], timestamp()],
    );
  }
  for (const plugin of plugins) await plugin.provision?.(db, tenantId, created);
  return created;
}
