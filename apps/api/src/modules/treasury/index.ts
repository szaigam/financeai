import { timestamp, type Queryable } from '../../db/db.js';
import type { Plugin } from '../../plugin.js';
import { AnalysisController, AnalysisService } from './analysis.js';
import { TreasuryController, TreasuryService } from './treasury.js';

const plugin: Plugin = {
  name: 'treasury',
  controllers: [AnalysisController, TreasuryController],
  providers: [AnalysisService, TreasuryService],
  async provision(db: Queryable, tenantId: string) {
    const templates = await db.query('SELECT * FROM liquidity_scenario_templates ORDER BY sort_order');
    for (const x of templates) {
      await db.run(
        `INSERT INTO liquidity_scenarios (id, tenant_id, code, name, description, ar_delay_days, ar_haircut_pct, ap_accelerate_days, inflow_haircut_pct, outflow_uplift_pct, facility_drawable_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), tenantId, x.code, x.name, x.description, x.ar_delay_days, x.ar_haircut_pct, x.ap_accelerate_days, x.inflow_haircut_pct, x.outflow_uplift_pct, x.facility_drawable_pct, timestamp()],
      );
    }
  },
};

export default plugin;
