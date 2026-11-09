import { randomBytes } from 'node:crypto';
import { Body, ConflictException, Controller, Delete, ForbiddenException, Inject, NotFoundException, Param, Patch, Post, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { parse, patchOf } from '../http.js';
import { audit } from '../ledger/entities.js';

const RoleBody = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(160),
  permissions: z.array(z.string().min(1).max(48)).min(1).max(200),
});
const RolePatch = patchOf(RoleBody);

/** The permission that manages users and roles; an edit may not take it from the person making the edit. */
const MANAGE = 'users.manage';

/**
 * Roles an organisation defines for itself. Platform roles stay with Super Admin; these sit beside them, are listed
 * with them in /context, and are assigned to users the same way. Only the organisation that owns a role sees it.
 */
@Controller('roles')
export class RolesController {
  constructor(@Inject(DB) private db: Db) {}

  private async assertPermissions(codes: string[]) {
    const unique = [...new Set(codes)];
    const known = await this.db.query(`SELECT code FROM permissions WHERE code IN (${unique.map(() => '?').join(',')})`, unique);
    if (known.length !== unique.length) throw new UnprocessableEntityException('Unknown permission.');
    return unique;
  }

  private async assertName(actor: Actor, name: string, except: string | null) {
    const [platform] = await this.db.query('SELECT code FROM roles WHERE name = ?', [name]);
    if (platform) throw new ConflictException('A platform role already has this name.');
    const [own] = await this.db.query('SELECT code FROM tenant_roles WHERE tenant_id = ? AND name = ? AND code <> ?', [actor.tenantId, name, except ?? '']);
    if (own) throw new ConflictException('Your organisation already has a role with this name.');
  }

  private async ownRole(tx: Queryable, actor: Actor, code: string) {
    const [role] = await tx.query('SELECT * FROM tenant_roles WHERE code = ? AND tenant_id = ? FOR UPDATE', [code, actor.tenantId]);
    if (!role) throw new NotFoundException('Role not found.');
    return role;
  }

  /** Inside the change's transaction, so an edit that would lock the editor out is undone before it is seen. */
  private async assertStillManages(tx: Queryable, actor: Actor) {
    const [row] = await tx.query(
      `SELECT 1 AS ok FROM role_permissions rp JOIN user_roles ur ON ur.role_code = rp.role_code WHERE ur.user_id = ? AND rp.permission_code = ?
       UNION SELECT 1 FROM tenant_role_permissions tp JOIN user_tenant_roles ut ON ut.role_code = tp.role_code WHERE ut.user_id = ? AND tp.permission_code = ?`,
      [actor.id, MANAGE, actor.id, MANAGE],
    );
    if (!row) throw new ForbiddenException('This change would remove your own ability to manage users and roles.');
  }

  private async setPermissions(tx: Queryable, code: string, permissions: string[]) {
    await tx.run('DELETE FROM tenant_role_permissions WHERE role_code = ?', [code]);
    for (const p of permissions) await tx.run('INSERT INTO tenant_role_permissions (role_code, permission_code) VALUES (?, ?)', [code, p]);
  }

  @Post()
  @RequirePermission(MANAGE)
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(RoleBody, body);
    const permissions = await this.assertPermissions(input.permissions);
    await this.assertName(actor, input.name, null);
    const code = `ORG_${randomBytes(6).toString('hex').toUpperCase()}`;
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO tenant_roles (code, tenant_id, name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [code, actor.tenantId, input.name, input.description, actor.id, timestamp(), timestamp()],
      );
      await this.setPermissions(tx, code, permissions);
      await audit(tx, actor, 'role.created', 'role', code, { name: input.name, permissions });
    });
    return { code };
  }

  @Patch(':code')
  @RequirePermission(MANAGE)
  async update(@CurrentActor() actor: Actor, @Param('code') code: string, @Body() body: unknown) {
    const input = parse(RolePatch, body);
    const permissions = input.permissions ? await this.assertPermissions(input.permissions) : null;
    if (input.name) await this.assertName(actor, input.name, code);
    await this.db.tx(async (tx) => {
      const role = await this.ownRole(tx, actor, code);
      await tx.run('UPDATE tenant_roles SET name = ?, description = ?, updated_at = ? WHERE code = ?',
        [input.name ?? role.name, input.description ?? role.description, timestamp(), code]);
      if (permissions) await this.setPermissions(tx, code, permissions);
      await this.assertStillManages(tx, actor);
      await audit(tx, actor, 'role.updated', 'role', code, input);
    });
    return { ok: true };
  }

  @Delete(':code')
  @RequirePermission(MANAGE)
  async remove(@CurrentActor() actor: Actor, @Param('code') code: string) {
    await this.db.tx(async (tx) => {
      const role = await this.ownRole(tx, actor, code);
      const [held] = await tx.query(
        'SELECT (SELECT COUNT(*) FROM user_tenant_roles WHERE role_code = ?) + (SELECT COUNT(*) FROM user_entity_roles WHERE tenant_role_code = ?) AS n', [code, code],
      );
      if (Number(held.n)) throw new ConflictException(`${Number(held.n)} user(s) have this role. Give them another role first.`);
      const [rule] = await tx.query('SELECT min_amount FROM approval_rules WHERE tenant_role_code = ? AND is_active = 1 LIMIT 1', [code]);
      if (rule) throw new ConflictException('An approval rule needs this role. Remove the rule under Automation first.');
      // Rules already removed are kept only as history, which the audit log holds; they go with the role.
      await tx.run('DELETE FROM approval_rules WHERE tenant_role_code = ? AND is_active = 0', [code]);
      await tx.run('DELETE FROM tenant_role_permissions WHERE role_code = ?', [code]);
      await tx.run('DELETE FROM tenant_roles WHERE code = ?', [code]);
      await audit(tx, actor, 'role.deleted', 'role', code, { name: role.name });
    });
    return { ok: true };
  }
}
