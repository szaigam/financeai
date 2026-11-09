import type { Queryable } from '../../db/db.js';
import type { Plugin } from '../../plugin.js';
import { FpaController, FpaService } from './fpa.js';
import { PlanningController, PlanningService } from './planning.js';

const plugin: Plugin = {
  name: 'planning',
  controllers: [PlanningController, FpaController],
  providers: [PlanningService, FpaService],
  async provision(db: Queryable, tenantId: string, accounts: Record<string, string>) {
    const rows = await db.query('SELECT account_code, view_code FROM plan_account_tag_templates');
    for (const row of rows) {
      if (accounts[row.account_code]) {
        await db.run('INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code) VALUES (?, ?, ?)', [tenantId, accounts[row.account_code], row.view_code]);
      }
    }
  },
};

export default plugin;
