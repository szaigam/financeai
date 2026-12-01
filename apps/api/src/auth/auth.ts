import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import {
  Body, type CanActivate, Controller, createParamDecorator, type ExecutionContext, ForbiddenException, Get, HttpCode,
  HttpException, Inject, Injectable, Post, Req, Res, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../db/db.js';
import { parse } from '../http.js';
import { operatorKey } from '../modules/platform/crypto.js';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const COOKIE = 'fin_session';

export interface Actor {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  locale: string;
  timeZone: string;
  roles: string[];
  /** Permissions from organisation roles. They apply in orgEntityIds. */
  permissions: string[];
  /**
   * The companies this request may reach; null means every company in the tenant. Before a permission check it is
   * every company the user can open; AuthGuard narrows it to where the route's permission is held.
   */
  entityIds: string[] | null;
  /** Where organisation roles apply: the user's company access, null for all. */
  orgEntityIds: string[] | null;
  /** Permissions from company roles, by company. Only COMPANY-scope permissions appear here. */
  entityPermissions: Record<string, string[]>;
  /** Roles held for one company, by company. */
  entityRoles: Record<string, string[]>;
  isOperator?: boolean;
  impersonation?: {
    isImpersonated: boolean;
    operatorId: string;
    operatorName: string;
    scope: string;
    expiresAt: number | null;
  } | null;
}

/** The roles a user holds in a company: organisation roles where their company access reaches, and that company's roles. */
export function rolesIn(actor: Actor, entityId: string): string[] {
  const org = actor.orgEntityIds === null || actor.orgEntityIds.includes(entityId) ? actor.roles : [];
  return [...new Set([...org, ...(actor.entityRoles[entityId] ?? [])])];
}

/** Whether the permission holds in this company, from an organisation role or a role for that company. */
export const holdsIn = (actor: Actor, permission: string, entityId: string) => {
  const reach = companiesWith(actor, permission);
  return reach === null || reach.includes(entityId);
};

/** Whether the permission holds in at least one company, for things such as showing a menu item. */
export const holdsAnywhere = (actor: Actor, permission: string) => {
  const reach = companiesWith(actor, permission);
  return reach === null || reach.length > 0 || actor.permissions.includes(permission);
};

/** The companies where a permission holds, or null for every company. Empty means nowhere. */
export function companiesWith(actor: Actor, permission: string): string[] | null {
  const granted = Object.keys(actor.entityPermissions).filter((id) => actor.entityPermissions[id].includes(permission));
  if (actor.permissions.includes(permission)) return actor.orgEntityIds === null ? null : [...new Set([...actor.orgEntityIds, ...granted])];
  return granted;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export const Public = () => SetMetadata('public', true);
export const RequirePermission = (permission: string) => SetMetadata('permission', permission);
export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor => ctx.switchToHttp().getRequest().actor,
);

/** Reads the actor fresh, so deactivation and role or access changes apply on the next request. */
export async function loadActor(db: Db, userId: string): Promise<Actor | null> {
  const [user] = await db.query(
    'SELECT id, tenant_id, name, email, locale, time_zone, all_entities FROM users WHERE id = ? AND is_active = 1', [userId],
  );
  if (!user) return null;
  // Platform roles and the organisation's own roles; the tenant join keeps another organisation's role from counting.
  const roles = await db.query(
    `SELECT role_code FROM user_roles WHERE user_id = ?
     UNION SELECT ut.role_code FROM user_tenant_roles ut JOIN tenant_roles t ON t.code = ut.role_code AND t.tenant_id = ? WHERE ut.user_id = ?`,
    [userId, user.tenant_id, userId],
  );
  const permissions = await db.query(
    `SELECT rp.permission_code FROM role_permissions rp JOIN user_roles ur ON ur.role_code = rp.role_code WHERE ur.user_id = ?
     UNION SELECT tp.permission_code FROM tenant_role_permissions tp JOIN user_tenant_roles ut ON ut.role_code = tp.role_code
       JOIN tenant_roles t ON t.code = tp.role_code AND t.tenant_id = ? WHERE ut.user_id = ?`,
    [userId, user.tenant_id, userId],
  );
  const entities = user.all_entities
    ? null
    : (await db.query('SELECT entity_id FROM user_entities WHERE user_id = ?', [userId])).map((r) => r.entity_id as string);
  // Company roles, platform or the organisation's own, counted only for companies of the user's own organisation and
  // only for permissions that can be held per company.
  const grants = await db.query(
    `SELECT g.entity_id, rp.permission_code FROM user_entity_roles g
       JOIN legal_entities e ON e.id = g.entity_id AND e.tenant_id = ?
       JOIN role_permissions rp ON rp.role_code = g.platform_role_code
       JOIN permissions p ON p.code = rp.permission_code AND p.scope = 'COMPANY' WHERE g.user_id = ?
     UNION SELECT g.entity_id, tp.permission_code FROM user_entity_roles g
       JOIN legal_entities e ON e.id = g.entity_id AND e.tenant_id = ?
       JOIN tenant_roles t ON t.code = g.tenant_role_code AND t.tenant_id = ?
       JOIN tenant_role_permissions tp ON tp.role_code = t.code
       JOIN permissions p ON p.code = tp.permission_code AND p.scope = 'COMPANY' WHERE g.user_id = ?`,
    [user.tenant_id, userId, user.tenant_id, user.tenant_id, userId],
  );
  const entityPermissions: Record<string, string[]> = {};
  for (const g of grants) {
    entityPermissions[g.entity_id] ??= [];
    entityPermissions[g.entity_id].push(g.permission_code);
  }
  const companyRoles = await db.query(
    `SELECT g.entity_id, g.role_code FROM user_entity_roles g JOIN legal_entities e ON e.id = g.entity_id AND e.tenant_id = ?
     LEFT JOIN tenant_roles t ON t.code = g.tenant_role_code WHERE g.user_id = ? AND (g.tenant_role_code IS NULL OR t.tenant_id = ?)`,
    [user.tenant_id, userId, user.tenant_id],
  );
  const entityRoles: Record<string, string[]> = {};
  for (const r of companyRoles) {
    entityRoles[r.entity_id] ??= [];
    entityRoles[r.entity_id].push(r.role_code);
  }
  return {
    id: user.id, tenantId: user.tenant_id, name: user.name, email: user.email,
    locale: user.locale, timeZone: user.time_zone,
    roles: roles.map((r) => r.role_code),
    permissions: permissions.map((r) => r.permission_code),
    entityIds: entities === null ? null : [...new Set([...entities, ...Object.keys(entityPermissions)])],
    orgEntityIds: entities,
    entityPermissions,
    entityRoles,
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(DB) private db: Db, @Inject(Reflector) private reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const token = req.cookies?.[COOKIE];
    if (!token) throw new UnauthorizedException('Sign in to continue.');
    let userId: string;
    let decoded: any;
    try {
      decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      userId = decoded.sub as string;
    } catch {
      throw new UnauthorizedException('Your session has expired.');
    }

    const actor = await loadActor(this.db, userId);
    if (!actor) throw new UnauthorizedException('Your session has expired.');

    if (decoded?.is_impersonated) {
      actor.impersonation = {
        isImpersonated: true,
        operatorId: decoded.impersonated_by,
        operatorName: decoded.operator_name,
        scope: decoded.scope,
        expiresAt: decoded.exp ? decoded.exp * 1000 : null,
      };
    }

    const opToken = req.cookies?.['fin_operator'];
    if (opToken) {
      try {
        jwt.verify(opToken, operatorKey(), { algorithms: ['HS256'], audience: 'platform-operator' });
        actor.isOperator = true;
      } catch {
        actor.isOperator = false;
      }
    } else {
      actor.isOperator = actor.roles.includes('SUPER_ADMIN');
    }

    req.actor = actor;

    const required = this.reflector.getAllAndOverride<string>('permission', targets);
    if (required) {
      // From here on, every company check in the request sees only the companies where this permission holds.
      const reach = companiesWith(actor, required);
      if (!actor.permissions.includes(required) && !reach?.length) throw new ForbiddenException(`You do not have the ${required} permission.`);
      actor.entityIds = reach;
    }
    return true;
  }
}

export async function startSession(db: Db, res: any, userId: string) {
  const hours = await getSetting(db, 'session_hours');
  const token = jwt.sign({}, config.jwtSecret, { subject: userId, expiresIn: `${hours}h`, algorithm: 'HS256' });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/', maxAge: hours * 3600 * 1000,
  });
}

const LoginBody = z.object({ email: z.string().email(), password: z.string().min(1) });

/**
 * Sign-in lockout, kept in the database (login_failures) so every API instance counts the same failures: an attacker gets
 * login_max_failures attempts in total, not that many per instance. Used by every sign-in route.
 */
export async function loginLockedOut(db: Queryable, key: string) {
  const [row] = await db.query('SELECT locked_until FROM login_failures WHERE login_key = ?', [key]);
  return Boolean(row?.locked_until && row.locked_until > timestamp());
}

export async function recordLoginFailure(db: Queryable, key: string) {
  const [max, minutes] = await Promise.all([getSetting(db, 'login_max_failures'), getSetting(db, 'login_lockout_minutes')]);
  await db.run('INSERT INTO login_failures (login_key, failures) VALUES (?, 1) ON DUPLICATE KEY UPDATE failures = failures + 1', [key]);
  const until = new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 23).replace('T', ' ');
  await db.run('UPDATE login_failures SET locked_until = ? WHERE login_key = ? AND failures >= ?', [until, key, max]);
}

@Controller('auth')
export class AuthController {
  constructor(@Inject(DB) private db: Db) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: any) {
    const { email, password } = parse(LoginBody, body);
    const key = email.toLowerCase();
    if (await loginLockedOut(this.db, key)) throw new HttpException('Too many attempts. Try again later.', 429);
    const [user] = await this.db.query(
      'SELECT id, password_hash FROM users WHERE email = ? AND is_active = 1', [key],
    );
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      await recordLoginFailure(this.db, key);
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    await this.db.run('DELETE FROM login_failures WHERE login_key = ?', [key]);
    await startSession(this.db, res, user.id);
    return { ok: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: any) {
    res.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  }

  @Public()
  @Post('exit-impersonation')
  @HttpCode(200)
  exitImpersonation(@Res({ passthrough: true }) res: any) {
    res.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  me(@Req() req: any) {
    return req.actor;
  }
}
