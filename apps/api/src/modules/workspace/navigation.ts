import { Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, UnprocessableEntityException } from '@nestjs/common';
import { type Actor, CurrentActor, holdsAnywhere } from '../../auth/auth.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';

/**
 * A person's favourite and recently visited menu items. Items are module codes, so the menu (the modules table) stays
 * the one source of labels, routes and order; a module that is removed or hidden simply drops out of both lists.
 */
@Injectable()
export class NavigationPreferencesService {
  constructor(@Inject(DB) private db: Db) {}

  /** The same rule as the menu in /context: released to customers, and the permission held somewhere. */
  private async visible(actor: Actor, code: string) {
    const [m] = await this.db.query(
      `SELECT m.code, m.permission_code FROM modules m JOIN module_release_states r ON r.code = m.release_state_code
       WHERE m.code = ? AND m.parent_code IS NOT NULL AND m.route IS NOT NULL AND r.is_customer_available = 1`,
      [code],
    );
    if (!m || (m.permission_code && !holdsAnywhere(actor, m.permission_code))) throw new NotFoundException('Menu item not found.');
  }

  async get(actor: Actor) {
    const rows = await this.db.query(
      `SELECT n.kind, n.module_code, m.permission_code FROM user_navigation_items n
       JOIN modules m ON m.code = n.module_code JOIN module_release_states r ON r.code = m.release_state_code AND r.is_customer_available = 1
       WHERE n.user_id = ? ORDER BY n.touched_at DESC`,
      [actor.id],
    );
    const allowed = rows.filter((r: any) => !r.permission_code || holdsAnywhere(actor, r.permission_code));
    return {
      favourites: allowed.filter((r: any) => r.kind === 'FAVOURITE').map((r: any) => r.module_code),
      recent: allowed.filter((r: any) => r.kind === 'RECENT').map((r: any) => r.module_code),
    };
  }

  async favourite(actor: Actor, code: string, on: boolean) {
    if (!on) {
      // An item no longer visible may still be unpinned; an unknown code is refused, like any foreign id.
      const removed = await this.db.run(`DELETE FROM user_navigation_items WHERE user_id = ? AND kind = 'FAVOURITE' AND module_code = ?`, [actor.id, code]);
      if (!removed) await this.visible(actor, code);
      return this.get(actor);
    }
    await this.visible(actor, code);
    const limit = await getSetting(this.db, 'nav_favourite_limit');
    const [{ n }] = await this.db.query(`SELECT COUNT(*) AS n FROM user_navigation_items WHERE user_id = ? AND kind = 'FAVOURITE' AND module_code <> ?`, [actor.id, code]);
    if (Number(n) >= limit) throw new UnprocessableEntityException(`You can pin up to ${limit} favourites.`);
    await this.db.run(
      `INSERT INTO user_navigation_items (user_id, kind, module_code, tenant_id, touched_at) VALUES (?, 'FAVOURITE', ?, ?, ?)
       ON DUPLICATE KEY UPDATE touched_at = touched_at`,
      [actor.id, code, actor.tenantId, timestamp()],
    );
    return this.get(actor);
  }

  /** Called as a menu page opens. Keeps the newest nav_recent_limit items. */
  async visit(actor: Actor, code: string) {
    await this.visible(actor, code);
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO user_navigation_items (user_id, kind, module_code, tenant_id, touched_at) VALUES (?, 'RECENT', ?, ?, ?)
         ON DUPLICATE KEY UPDATE touched_at = VALUES(touched_at)`,
        [actor.id, code, actor.tenantId, timestamp()],
      );
      const limit = await getSetting(tx, 'nav_recent_limit');
      const stale = await tx.query(
        `SELECT module_code FROM user_navigation_items WHERE user_id = ? AND kind = 'RECENT' ORDER BY touched_at DESC LIMIT 1000 OFFSET ${Math.max(0, Math.floor(limit))}`,
        [actor.id],
      );
      for (const s of stale) await tx.run(`DELETE FROM user_navigation_items WHERE user_id = ? AND kind = 'RECENT' AND module_code = ?`, [actor.id, s.module_code]);
    });
    return { ok: true };
  }
}

@Controller('workspace/navigation')
export class NavigationPreferencesController {
  constructor(@Inject(NavigationPreferencesService) private nav: NavigationPreferencesService) {}

  @Get() get(@CurrentActor() a: Actor) { return this.nav.get(a); }
  @Put('favourites/:code') pin(@CurrentActor() a: Actor, @Param('code') code: string) { return this.nav.favourite(a, code, true); }
  @Delete('favourites/:code') unpin(@CurrentActor() a: Actor, @Param('code') code: string) { return this.nav.favourite(a, code, false); }
  @Post('recent/:code') @HttpCode(200) visit(@CurrentActor() a: Actor, @Param('code') code: string) { return this.nav.visit(a, code); }
}
