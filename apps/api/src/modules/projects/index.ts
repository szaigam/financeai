import type { Queryable } from '../../db/db.js';
import type { Plugin } from '../../plugin.js';
import { PayrollController, PayrollService } from './payroll.js';
import { ProjectsController, ProjectsService } from './projects.js';

const plugin: Plugin = {
  name: 'projects',
  controllers: [ProjectsController, PayrollController],
  providers: [ProjectsService, PayrollService],
  async provision(db: Queryable, tenantId: string, accounts: Record<string, string>) {
    const rows = await db.query('SELECT account_code, class_code FROM project_account_class_templates');
    for (const row of rows) {
      if (accounts[row.account_code]) {
        await db.run('INSERT INTO project_account_classes (tenant_id, account_id, class_code) VALUES (?, ?, ?)', [tenantId, accounts[row.account_code], row.class_code]);
      }
    }
  },
};

export default plugin;
