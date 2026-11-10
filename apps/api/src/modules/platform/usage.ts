import { Controller, Get, Inject, Injectable, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, Public } from '../../auth/auth.js';
import { DB, type Db, getSetting } from '../../db/db.js';
import { parse } from '../../http.js';
import { effectiveLimits, limitKinds, today, usageCounts } from './billing-rules.js';
import { flushApiRequests } from './metering.js';
import { OperatorArea, OperatorGuard } from './operator.js';

const MonthsQuery = z.object({ months: z.coerce.number().int().min(1).max(24).default(6) });

const monthStart = (offset: number) => {
  const d = new Date(`${today().slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - offset);
  return d.toISOString().slice(0, 10);
};

@Injectable()
export class UsageService {
  constructor(@Inject(DB) private db: Db) {}

  /** Each meter by month, the limits that apply now with how much is used, and which are near or at their limit. */
  async forTenant(tenantId: string, months: number) {
    await flushApiRequests(this.db);
    const from = monthStart(months - 1);
    const [meters, rows, limits, counts, kinds, warnPercent] = await Promise.all([
      this.db.query('SELECT code, label, unit, description FROM usage_meters ORDER BY sort_order'),
      this.db.query(
        `SELECT meter_code, DATE_FORMAT(usage_day, '%Y-%m') AS month, SUM(quantity) AS quantity FROM usage_daily
         WHERE tenant_id = ? AND usage_day >= ? GROUP BY meter_code, month`, [tenantId, from],
      ),
      effectiveLimits(this.db, tenantId), usageCounts(this.db, tenantId), limitKinds(this.db), getSetting(this.db, 'plan_warn_percent'),
    ]);
    const monthList = Array.from({ length: months }, (_, i) => monthStart(months - 1 - i).slice(0, 7));
    return {
      months: monthList,
      meters: meters.map((m) => ({
        ...m,
        by_month: monthList.map((month) => Number(rows.find((r) => r.meter_code === m.code && r.month === month)?.quantity ?? 0)),
      })),
      limits: kinds.map((k: any) => {
        const l = (limits as any)[k.code];
        const used = (counts as any)[k.code] ?? 0;
        const state = l.effective === null ? 'UNLIMITED' : used >= l.effective ? 'AT_LIMIT' : used * 100 >= l.effective * warnPercent ? 'WARNING' : 'OK';
        return { code: k.code, label: k.label, used, plan: l.plan, add_ons: l.add_ons, effective: l.effective, state };
      }),
      warn_percent: warnPercent,
    };
  }

  /** Every organisation's use this month, largest first per meter, for the operator. Counts only, no content. */
  async platform() {
    await flushApiRequests(this.db);
    const from = monthStart(0);
    const [meters, rows] = await Promise.all([
      this.db.query('SELECT code, label, unit FROM usage_meters ORDER BY sort_order'),
      this.db.query(
        `SELECT u.tenant_id, t.name, u.meter_code, SUM(u.quantity) AS quantity FROM usage_daily u JOIN tenants t ON t.id = u.tenant_id
         WHERE u.usage_day >= ? GROUP BY u.tenant_id, t.name, u.meter_code`, [from],
      ),
    ]);
    return {
      month: from.slice(0, 7),
      meters: meters.map((m) => {
        const mine = rows.filter((r) => r.meter_code === m.code).map((r) => ({ tenant_id: r.tenant_id, name: r.name, quantity: Number(r.quantity) })).sort((a, b) => b.quantity - a.quantity);
        return { ...m, total: mine.reduce((n, r) => n + r.quantity, 0), tenants: mine.slice(0, 20) };
      }),
    };
  }

  async operatorTenant(tenantId: string, months: number) {
    if (!(await this.db.query('SELECT id FROM tenants WHERE id = ?', [tenantId])).length) throw new NotFoundException('Organisation not found.');
    return this.forTenant(tenantId, months);
  }
}

@Controller('org')
export class OrgUsageController {
  constructor(@Inject(UsageService) private s: UsageService) {}

  @Get('usage') mine(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.forTenant(a.tenantId, parse(MonthsQuery, q).months); }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformUsageController {
  constructor(@Inject(UsageService) private s: UsageService) {}

  @OperatorArea('plans') @Get('usage') platform() { return this.s.platform(); }
  @OperatorArea('plans') @Get('tenants/:id/usage') tenant(@Param('id') id: string, @Query() q: unknown) { return this.s.operatorTenant(id, parse(MonthsQuery, q).months); }
}
