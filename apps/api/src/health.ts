import { Controller, Get, HttpException, Inject } from '@nestjs/common';
import { Public } from './auth/auth.js';
import { config } from './config.js';
import { DB, type Db } from './db/db.js';

/**
 * For load balancers and orchestrators. Liveness says the process answers; readiness says it can serve, which needs
 * the database and the calculation engine. Neither reveals versions, hosts or error text.
 */
@Public()
@Controller()
export class HealthController {
  constructor(@Inject(DB) private db: Db) {}

  @Get('health')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const [database, engine] = await Promise.all([
      this.db.query('SELECT 1 AS ok').then(() => 'ok', () => 'unavailable'),
      fetch(`${config.calcUrl}/health`, { signal: AbortSignal.timeout(2_000) }).then((r) => (r.ok ? 'ok' : 'unavailable'), () => 'unavailable'),
    ]);
    const body = { status: database === 'ok' && engine === 'ok' ? 'ready' : 'unavailable', checks: { database, engine } };
    if (body.status !== 'ready') throw new HttpException(body, 503);
    return body;
  }
}
