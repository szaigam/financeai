import { Body, Controller, Delete, ForbiddenException, Get, Inject, Injectable, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, holdsAnywhere } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';

const ORGANISATION = 'ORGANISATION';
const Scope = z.enum(['PERSONAL', 'ORGANISATION']);
const LayoutQuery = z.object({ dashboard: z.string().min(1).max(24), scope: Scope.optional() });
const LayoutBody = z.object({
  dashboard: z.string().min(1).max(24),
  scope: Scope,
  layout: z.array(z.object({ code: z.string().min(1).max(32), size: z.number().int().min(1).max(3) })).max(50),
});

type Item = { code: string; size: number };

/**
 * Arranged dashboards. A layout is the ordered list of panels a person sees and how wide each is. Hidden panels are
 * simply absent. A person's own layout wins over the organisation's, which wins over the catalogue's defaults.
 */
@Injectable()
export class DashboardLayoutService {
  constructor(@Inject(DB) private db: Db) {}

  /** The panels of a dashboard this person may see: a panel needing a permission shows only to someone who holds it somewhere. */
  private async catalogue(actor: Actor, dashboard: string) {
    const rows = await this.db.query(
      'SELECT code, label, description, default_size, default_order, is_default, permission_code FROM dashboard_widgets WHERE dashboard_code = ? ORDER BY default_order',
      [dashboard],
    );
    if (!rows.length) throw new UnprocessableEntityException('Unknown dashboard.');
    return rows
      .filter((w) => !w.permission_code || holdsAnywhere(actor, w.permission_code))
      .map((w) => ({ code: w.code as string, label: w.label as string, description: w.description as string, default_size: Number(w.default_size), is_default: Boolean(w.is_default) }));
  }

  private async saved(actor: Actor, dashboard: string, scopeKey: string): Promise<Item[] | null> {
    const [row] = await this.db.query('SELECT layout FROM dashboard_layouts WHERE dashboard_code = ? AND tenant_id = ? AND scope_key = ?', [dashboard, actor.tenantId, scopeKey]);
    return row ? JSON.parse(row.layout) : null;
  }

  async get(actor: Actor, q: z.infer<typeof LayoutQuery>) {
    const widgets = await this.catalogue(actor, q.dashboard);
    const known = new Set(widgets.map((w) => w.code));
    const personal = await this.saved(actor, q.dashboard, actor.id);
    const organisation = await this.saved(actor, q.dashboard, ORGANISATION);
    const fallback = widgets.filter((w) => w.is_default).map((w) => ({ code: w.code, size: w.default_size }));
    const [source, chosen] = personal ? ['PERSONAL', personal] as const : organisation ? ['ORGANISATION', organisation] as const : ['DEFAULT', fallback] as const;
    // A panel withdrawn from the catalogue, or one this person may not see, drops out of a saved layout.
    return {
      widgets, source, layout: chosen.filter((i) => known.has(i.code)),
      organisation_layout: (organisation ?? fallback).filter((i) => known.has(i.code)),
      can_set_organisation: actor.permissions.includes('org.manage'),
    };
  }

  async save(actor: Actor, input: z.infer<typeof LayoutBody>) {
    if (input.scope === 'ORGANISATION' && !actor.permissions.includes('org.manage')) throw new ForbiddenException('Setting the organisation layout needs the org.manage permission.');
    const known = new Set((await this.catalogue(actor, input.dashboard)).map((w) => w.code));
    const codes = input.layout.map((i) => i.code);
    const unknown = codes.find((c) => !known.has(c));
    if (unknown) throw new UnprocessableEntityException(`Unknown panel ${unknown}.`);
    if (new Set(codes).size !== codes.length) throw new UnprocessableEntityException('A panel appears twice.');
    const scopeKey = input.scope === 'ORGANISATION' ? ORGANISATION : actor.id;
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO dashboard_layouts (dashboard_code, tenant_id, scope_key, layout, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE layout = VALUES(layout), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
        [input.dashboard, actor.tenantId, scopeKey, JSON.stringify(input.layout), actor.id, timestamp()],
      );
      if (input.scope === 'ORGANISATION') await audit(tx, actor, 'dashboard.organisation_layout_set', 'dashboard', input.dashboard, { layout: input.layout });
    });
    return { ok: true };
  }

  /** Removes a saved layout, so the next one down applies: personal falls back to the organisation's, the organisation's to the defaults. */
  async reset(actor: Actor, q: z.infer<typeof LayoutQuery>) {
    const scope = q.scope ?? 'PERSONAL';
    if (scope === 'ORGANISATION' && !actor.permissions.includes('org.manage')) throw new ForbiddenException('Resetting the organisation layout needs the org.manage permission.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM dashboard_layouts WHERE dashboard_code = ? AND tenant_id = ? AND scope_key = ?', [q.dashboard, actor.tenantId, scope === 'ORGANISATION' ? ORGANISATION : actor.id]);
      if (scope === 'ORGANISATION') await audit(tx, actor, 'dashboard.organisation_layout_reset', 'dashboard', q.dashboard);
    });
    return { ok: true };
  }
}

/** Open to every signed-in person: each arranges their own view, and only organisation layouts need a permission. */
@Controller('workspace/dashboard-layout')
export class DashboardLayoutController {
  constructor(@Inject(DashboardLayoutService) private layouts: DashboardLayoutService) {}

  @Get() get(@CurrentActor() a: Actor, @Query() q: unknown) { return this.layouts.get(a, parse(LayoutQuery, q)); }
  @Put() save(@CurrentActor() a: Actor, @Body() b: unknown) { return this.layouts.save(a, parse(LayoutBody, b)); }
  @Delete() reset(@CurrentActor() a: Actor, @Query() q: unknown) { return this.layouts.reset(a, parse(LayoutQuery, q)); }
}
