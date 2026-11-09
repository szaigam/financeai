import {
  Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Req, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, Public } from '../../auth/auth.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { isoDate } from '../../ledger/journals.service.js';
import { entitlements, operatorAudit, RESOURCES, today } from './billing-rules.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const ModulePatch = z.object({
  releaseStateCode: z.string().min(1).max(20).optional(),
  version: z.string().trim().min(1).max(16).optional(),
  description: z.string().trim().max(400).nullable().optional(),
});
const DependenciesBody = z.object({ dependsOn: z.array(z.string().min(1).max(48)).max(50) });
const CapabilitiesBody = z.object({ capabilities: z.array(z.string().min(1).max(64)).max(500) });
const CapabilityOverride = z.object({ enabled: z.boolean().nullable(), reason: z.string().trim().min(1).max(255) });
const Grant = z.object({ kind: z.enum(['LIMIT', 'MODULE', 'CAPABILITY']), target: z.string().min(1).max(64), quantity: z.number().int().positive().nullable().default(null) });
const AddOnBody = z.object({
  code: z.string().trim().regex(/^[A-Z0-9_]{2,32}$/, 'Use 2 to 32 capital letters, digits or underscores.'),
  name: z.string().trim().min(1).max(96),
  description: z.string().trim().min(1).max(400),
  price: z.string().regex(/^\d{1,15}(\.\d{1,4})?$/).nullable().default(null),
  currency: z.string().length(3).nullable().default(null),
  billingPeriod: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME']).nullable().default(null),
  grants: z.array(Grant).min(1).max(50),
});
const AddOnPatch = AddOnBody.omit({ code: true }).partial().extend({ isActive: z.boolean().optional() });
const AssignBody = z.object({
  addOnCode: z.string().min(1).max(32),
  quantity: z.number().int().positive().max(100000).default(1),
  startsOn: isoDate.optional(),
  endsOn: isoDate.nullable().default(null),
  note: z.string().trim().max(255).nullable().default(null),
});

/**
 * Entitlement administration: module release states and dependencies, capabilities per plan and per organisation,
 * and add-ons. What an organisation may use is always worked out by entitlements() in billing-rules.ts, which the
 * platform gate also uses, so what the operator sets here is what the API enforces.
 */
@Injectable()
export class EntitlementsService {
  constructor(@Inject(DB) private db: Db) {}

  async registry() {
    const [states, modules, dependencies, capabilities, rules, planCaps, plans, addOns, grants, limitKinds] = await Promise.all([
      this.db.query('SELECT * FROM module_release_states ORDER BY sort_order'),
      this.db.query('SELECT code, parent_code, label, route, description, version, release_state_code, always_included FROM modules ORDER BY parent_code IS NOT NULL, sort_order'),
      this.db.query('SELECT module_code, depends_on_code FROM module_dependencies'),
      this.db.query('SELECT * FROM module_capabilities ORDER BY sort_order'),
      this.db.query('SELECT id, capability_code, http_method, path_pattern FROM capability_api_rules ORDER BY capability_code, id'),
      this.db.query('SELECT plan_code, capability_code FROM plan_capabilities'),
      this.db.query('SELECT code, name, is_active FROM plans ORDER BY sort_order'),
      this.db.query('SELECT * FROM add_ons ORDER BY sort_order, name'),
      this.db.query('SELECT * FROM add_on_grants'),
      this.db.query('SELECT code, label FROM plan_limit_kinds ORDER BY sort_order'),
    ]);
    return {
      release_states: states.map((s) => ({ ...s, is_customer_available: Boolean(s.is_customer_available) })),
      modules: modules.map((m) => ({
        ...m, always_included: Boolean(m.always_included),
        depends_on: dependencies.filter((d) => d.module_code === m.code).map((d) => d.depends_on_code),
      })),
      capabilities: capabilities.map((c) => ({
        ...c, rules: rules.filter((r) => r.capability_code === c.code),
        plans: planCaps.filter((p) => p.capability_code === c.code).map((p) => p.plan_code),
      })),
      plans,
      add_ons: addOns.map((a) => ({ ...a, is_active: Boolean(a.is_active), grants: grants.filter((g) => g.add_on_code === a.code) })),
      limit_kinds: limitKinds,
    };
  }

  async updateModule(operator: Operator, code: string, input: z.infer<typeof ModulePatch>) {
    const [module] = await this.db.query('SELECT * FROM modules WHERE code = ?', [code]);
    if (!module) throw new NotFoundException('Module not found.');
    if (input.releaseStateCode && !(await this.db.query('SELECT code FROM module_release_states WHERE code = ?', [input.releaseStateCode])).length) {
      throw new UnprocessableEntityException('Unknown release state.');
    }
    // A screen that does not exist cannot be released to customers.
    if (input.releaseStateCode && module.parent_code && !module.route) {
      const [state] = await this.db.query('SELECT is_customer_available FROM module_release_states WHERE code = ?', [input.releaseStateCode]);
      if (state.is_customer_available) throw new UnprocessableEntityException('This module has no screen yet, so it cannot be released to customers.');
    }
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE modules SET release_state_code = ?, version = ?, description = ? WHERE code = ?', [
        input.releaseStateCode ?? module.release_state_code, input.version ?? module.version, input.description === undefined ? module.description : input.description, code,
      ]);
      await operatorAudit(tx, operator, 'module.updated', 'module', code, { before: { release: module.release_state_code, version: module.version }, after: input });
    });
    return { ok: true };
  }

  async setDependencies(operator: Operator, code: string, dependsOn: string[]) {
    const modules = await this.db.query('SELECT code FROM modules');
    const known = new Set(modules.map((m) => m.code as string));
    if (!known.has(code)) throw new NotFoundException('Module not found.');
    const unknown = dependsOn.find((d) => !known.has(d));
    if (unknown) throw new UnprocessableEntityException(`Unknown module ${unknown}.`);
    if (dependsOn.includes(code)) throw new UnprocessableEntityException('A module cannot depend on itself.');
    // Refuse a cycle: walk from each new dependency and fail if the walk comes back to this module.
    const edges = (await this.db.query('SELECT module_code, depends_on_code FROM module_dependencies WHERE module_code <> ?', [code]));
    const next = (m: string) => [...edges.filter((e) => e.module_code === m).map((e) => e.depends_on_code as string), ...(m === code ? dependsOn : [])];
    const seen = new Set<string>();
    const stack = [...dependsOn];
    while (stack.length) {
      const m = stack.pop()!;
      if (m === code) throw new UnprocessableEntityException('That would make a circle of dependencies.');
      if (seen.has(m)) continue;
      seen.add(m);
      stack.push(...next(m));
    }
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM module_dependencies WHERE module_code = ?', [code]);
      for (const d of [...new Set(dependsOn)]) await tx.run('INSERT INTO module_dependencies (module_code, depends_on_code) VALUES (?, ?)', [code, d]);
      await operatorAudit(tx, operator, 'module.dependencies_set', 'module', code, { dependsOn });
    });
    return { ok: true };
  }

  async setPlanCapabilities(operator: Operator, planCode: string, capabilities: string[]) {
    if (!(await this.db.query('SELECT code FROM plans WHERE code = ?', [planCode])).length) throw new NotFoundException('Plan not found.');
    const known = new Set((await this.db.query('SELECT code FROM module_capabilities')).map((c) => c.code as string));
    const unknown = capabilities.find((c) => !known.has(c));
    if (unknown) throw new UnprocessableEntityException(`Unknown capability ${unknown}.`);
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM plan_capabilities WHERE plan_code = ?', [planCode]);
      for (const c of [...new Set(capabilities)]) await tx.run('INSERT INTO plan_capabilities (plan_code, capability_code) VALUES (?, ?)', [planCode, c]);
      await operatorAudit(tx, operator, 'plan.capabilities_set', 'plan', planCode, { capabilities });
    });
    return { ok: true };
  }

  private async tenantOr404(id: string) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [id]);
    if (!tenant) throw new NotFoundException('Organisation not found.');
    return tenant;
  }

  async setCapabilityOverride(operator: Operator, tenantId: string, code: string, input: z.infer<typeof CapabilityOverride>) {
    await this.tenantOr404(tenantId);
    if (!(await this.db.query('SELECT code FROM module_capabilities WHERE code = ?', [code])).length) throw new NotFoundException('Capability not found.');
    await this.db.tx(async (tx) => {
      if (input.enabled === null) await tx.run('DELETE FROM tenant_capability_overrides WHERE tenant_id = ? AND capability_code = ?', [tenantId, code]);
      else {
        await tx.run(
          `INSERT INTO tenant_capability_overrides (tenant_id, capability_code, is_enabled, reason, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), reason = VALUES(reason), set_by = VALUES(set_by), set_at = VALUES(set_at)`,
          [tenantId, code, input.enabled, input.reason, operator.name, timestamp()],
        );
      }
      await operatorAudit(tx, operator, 'tenant.capability_override', 'tenant', tenantId, { capability: code, ...input });
    });
    return entitlements(this.db, tenantId);
  }

  /** Each grant must name something that exists: a plan limit, a module, or a capability. */
  private async checkGrants(q: Queryable, grants: z.infer<typeof Grant>[]) {
    const [modules, capabilities] = await Promise.all([
      q.query('SELECT code FROM modules'), q.query('SELECT code FROM module_capabilities'),
    ]);
    const known = {
      LIMIT: new Set<string>(RESOURCES), MODULE: new Set(modules.map((m) => m.code as string)), CAPABILITY: new Set(capabilities.map((c) => c.code as string)),
    };
    for (const g of grants) {
      if (!known[g.kind].has(g.target)) throw new UnprocessableEntityException(`Unknown ${g.kind.toLowerCase()} ${g.target}.`);
      if (g.kind === 'LIMIT' && !g.quantity) throw new UnprocessableEntityException(`Say how much one unit adds to ${g.target}.`);
      if (g.kind !== 'LIMIT' && g.quantity) throw new UnprocessableEntityException('Only a limit grant has a quantity.');
    }
  }

  private async checkPrice(input: { price?: string | null; currency?: string | null }) {
    if ((input.price === null) !== (input.currency === null) && input.price !== undefined && input.currency !== undefined) {
      throw new UnprocessableEntityException('Give a price and its currency together, or neither.');
    }
    if (input.currency && !(await this.db.query('SELECT code FROM currencies WHERE code = ?', [input.currency])).length) throw new UnprocessableEntityException('Unknown currency.');
  }

  async createAddOn(operator: Operator, input: z.infer<typeof AddOnBody>) {
    await this.checkGrants(this.db, input.grants);
    await this.checkPrice(input);
    if ((await this.db.query('SELECT code FROM add_ons WHERE code = ?', [input.code])).length) throw new ConflictException('An add-on with that code exists.');
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO add_ons (code, name, description, price, currency, billing_period, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [input.code, input.name, input.description, input.price, input.currency, input.billingPeriod, timestamp()],
      );
      for (const g of input.grants) await tx.run('INSERT INTO add_on_grants (add_on_code, grant_kind, target_code, quantity) VALUES (?, ?, ?, ?)', [input.code, g.kind, g.target, g.quantity]);
      await operatorAudit(tx, operator, 'add_on.created', 'add_on', input.code, input);
    });
    return { ok: true, code: input.code };
  }

  async updateAddOn(operator: Operator, code: string, input: z.infer<typeof AddOnPatch>) {
    const [addOn] = await this.db.query('SELECT * FROM add_ons WHERE code = ?', [code]);
    if (!addOn) throw new NotFoundException('Add-on not found.');
    if (input.grants) await this.checkGrants(this.db, input.grants);
    await this.checkPrice({ price: input.price === undefined ? addOn.price : input.price, currency: input.currency === undefined ? addOn.currency : input.currency });
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE add_ons SET name = ?, description = ?, price = ?, currency = ?, billing_period = ?, is_active = ? WHERE code = ?',
        [input.name ?? addOn.name, input.description ?? addOn.description, input.price === undefined ? addOn.price : input.price,
          input.currency === undefined ? addOn.currency : input.currency, input.billingPeriod === undefined ? addOn.billing_period : input.billingPeriod,
          input.isActive ?? addOn.is_active, code],
      );
      // Changing what an add-on grants changes it for every organisation that holds it, from now on.
      if (input.grants) {
        await tx.run('DELETE FROM add_on_grants WHERE add_on_code = ?', [code]);
        for (const g of input.grants) await tx.run('INSERT INTO add_on_grants (add_on_code, grant_kind, target_code, quantity) VALUES (?, ?, ?, ?)', [code, g.kind, g.target, g.quantity]);
      }
      await operatorAudit(tx, operator, 'add_on.updated', 'add_on', code, input);
    });
    return { ok: true };
  }

  async assignAddOn(operator: Operator, tenantId: string, input: z.infer<typeof AssignBody>) {
    await this.tenantOr404(tenantId);
    const [addOn] = await this.db.query('SELECT code, is_active FROM add_ons WHERE code = ?', [input.addOnCode]);
    if (!addOn) throw new NotFoundException('Add-on not found.');
    if (!addOn.is_active) throw new UnprocessableEntityException('That add-on is switched off.');
    const startsOn = input.startsOn ?? today();
    if (input.endsOn && input.endsOn < startsOn) throw new UnprocessableEntityException('The end date is before the start date.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tenant_add_ons (id, tenant_id, add_on_code, quantity, status, starts_on, ends_on, source, note, created_by, created_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, 'ADMIN', ?, ?, ?)`,
        [id, tenantId, input.addOnCode, input.quantity, startsOn, input.endsOn, input.note, operator.name, timestamp()],
      );
      await operatorAudit(tx, operator, 'tenant.add_on_assigned', 'tenant', tenantId, { id, ...input, startsOn });
    });
    return { id, entitlements: await entitlements(this.db, tenantId) };
  }

  async endAddOn(operator: Operator, tenantId: string, id: string) {
    const [row] = await this.db.query('SELECT * FROM tenant_add_ons WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    if (!row) throw new NotFoundException('Add-on assignment not found.');
    if (row.status !== 'ACTIVE') throw new ConflictException('This add-on has already ended.');
    await this.db.tx(async (tx) => {
      // Ending it removes what it gives from now on. Records created while it was held stay: nothing is deleted.
      await tx.run(`UPDATE tenant_add_ons SET status = 'ENDED', ended_by = ?, ended_at = ? WHERE id = ?`, [operator.name, timestamp(), id]);
      await operatorAudit(tx, operator, 'tenant.add_on_ended', 'tenant', tenantId, { id, addOn: row.add_on_code });
    });
    return entitlements(this.db, tenantId);
  }

  async forTenant(tenantId: string) {
    await this.tenantOr404(tenantId);
    return entitlements(this.db, tenantId);
  }
}

/** The organisation's own view: everything it may use, its limits and usage, and why anything is closed. */
@Controller('org')
export class OrgEntitlementsController {
  constructor(@Inject(EntitlementsService) private s: EntitlementsService, @Inject(DB) private db: Db) {}

  @Get('entitlements') mine(@CurrentActor() a: Actor) { return entitlements(this.db, a.tenantId); }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformEntitlementsController {
  constructor(@Inject(EntitlementsService) private s: EntitlementsService) {}

  @OperatorArea('plans') @Get('entitlements/registry') registry() { return this.s.registry(); }
  @OperatorArea('plans') @Patch('modules/:code') updateModule(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.s.updateModule(r.operator, c, parse(ModulePatch, b)); }
  @OperatorArea('plans') @Put('modules/:code/dependencies') dependencies(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.s.setDependencies(r.operator, c, parse(DependenciesBody, b).dependsOn); }
  @OperatorArea('plans') @Put('plans/:code/capabilities') planCapabilities(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.s.setPlanCapabilities(r.operator, c, parse(CapabilitiesBody, b).capabilities); }
  @OperatorArea('plans') @Get('tenants/:id/entitlements') tenant(@Param('id') id: string) { return this.s.forTenant(id); }
  @OperatorArea('plans') @Put('tenants/:id/capabilities/:code') override(@Req() r: any, @Param('id') id: string, @Param('code') c: string, @Body() b: unknown) { return this.s.setCapabilityOverride(r.operator, id, c, parse(CapabilityOverride, b)); }
  @OperatorArea('plans') @Post('add-ons') createAddOn(@Req() r: any, @Body() b: unknown) { return this.s.createAddOn(r.operator, parse(AddOnBody, b)); }
  @OperatorArea('plans') @Patch('add-ons/:code') updateAddOn(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.s.updateAddOn(r.operator, c, parse(AddOnPatch, b)); }
  @OperatorArea('plans') @Post('tenants/:id/add-ons') assign(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.s.assignAddOn(r.operator, id, parse(AssignBody, b)); }
  @OperatorArea('plans') @Post('tenants/:id/add-ons/:assignment/end') @HttpCode(200) end(@Req() r: any, @Param('id') id: string, @Param('assignment') a: string) { return this.s.endAddOn(r.operator, id, a); }
}
