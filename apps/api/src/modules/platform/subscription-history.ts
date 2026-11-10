import { Controller, Get, Inject, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { type Actor, CurrentActor, Public, RequirePermission } from '../../auth/auth.js';
import { DB, type Db } from '../../db/db.js';
import { OperatorArea, OperatorGuard } from './operator.js';
import { subscriptionEvents } from './subscription-events.js';

// Kept apart from subscription-events.ts so the recording helper stays free of the operator console's imports.

@Controller('org/billing')
export class OrgSubscriptionHistoryController {
  constructor(@Inject(DB) private db: Db) {}

  @Get('history') @RequirePermission('billing.manage')
  history(@CurrentActor() a: Actor) { return subscriptionEvents(this.db, a.tenantId); }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformSubscriptionHistoryController {
  constructor(@Inject(DB) private db: Db) {}

  @OperatorArea('tenants') @Get('tenants/:id/subscription-history')
  async history(@Param('id') id: string) {
    if (!(await this.db.query('SELECT id FROM tenants WHERE id = ?', [id])).length) throw new NotFoundException('Organisation not found.');
    return subscriptionEvents(this.db, id, 200);
  }

  @OperatorArea('plans') @Get('subscription-transitions')
  transitions() { return this.db.query('SELECT from_status, to_status, allowed_sources, description FROM subscription_transitions ORDER BY from_status, to_status'); }
}
