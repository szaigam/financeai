import { Controller, Get, Inject, type Type } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { DB, type Db } from './db/db.js';

/** Nest's own metadata keys, as written by @Controller, @Get and the like, @HttpCode and @UseGuards. */
const PATH = 'path';
const METHOD = 'method';
const GUARDS = '__guards__';
const HTTP_CODE = '__httpCode__';
const VERBS = ['get', 'post', 'put', 'delete', 'patch', 'all', 'options', 'head', 'search'];

interface Route {
  method: string;
  path: string;
  controller: string;
  handler: string;
  public: boolean;
  operator: boolean;
  /** The Super Admin area, for operator routes. */
  area: string | null;
  permission: string | null;
  status: number | null;
}

/** Every route the application serves, read from the registered controllers' decorators so the list cannot drift from the code. */
export function routes(container: ModulesContainer): Route[] {
  const controllers = [...container.values()].flatMap((m) => [...m.controllers.values()].map((w) => w.metatype as Type<unknown>)).filter(Boolean);
  const found: Route[] = [];
  for (const controller of controllers) {
    const prefixes = [Reflect.getMetadata(PATH, controller) ?? ''].flat() as string[];
    const proto = controller.prototype;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function' || Reflect.getMetadata(METHOD, handler) === undefined) continue;
      const guards = [...(Reflect.getMetadata(GUARDS, controller) ?? []), ...(Reflect.getMetadata(GUARDS, handler) ?? [])];
      for (const prefix of prefixes) {
        for (const sub of [Reflect.getMetadata(PATH, handler) ?? ''].flat() as string[]) {
          const relative = [prefix, sub].map((p) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/');
          // The operator cookie is scoped to /api/platform, so the Super Admin routes are published unversioned.
          const path = `${/^platform(\/|$)/.test(relative) ? '/api' : '/api/v1'}/${relative}`.replace(/\/$/, '');
          found.push({
            method: VERBS[Reflect.getMetadata(METHOD, handler)],
            path,
            controller: controller.name,
            handler: name,
            public: Boolean(Reflect.getMetadata('public', handler) ?? Reflect.getMetadata('public', controller)),
            operator: guards.some((g: any) => g?.name === 'OperatorGuard'),
            area: Reflect.getMetadata('operatorArea', handler) ?? Reflect.getMetadata('operatorArea', controller) ?? null,
            permission: Reflect.getMetadata('permission', handler) ?? Reflect.getMetadata('permission', controller) ?? null,
            status: Reflect.getMetadata(HTTP_CODE, handler) ?? null,
          });
        }
      }
    }
  }
  return found.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

/**
 * An OpenAPI 3.1 description of the API, for integrators and generated clients. Request and response bodies are not
 * described yet: each handler validates its body with its own zod schema, which is not attached to the route.
 */
@Controller()
export class OpenApiController {
  constructor(@Inject(DB) private db: Db, @Inject(ModulesContainer) private container: ModulesContainer) {}

  @Get('openapi.json')
  async document() {
    const prefixes = await this.db.query(
      `SELECT p.path_prefix, m.label FROM module_api_prefixes p JOIN modules m ON m.code = p.module_code ORDER BY LENGTH(p.path_prefix) DESC, m.label`,
    );
    const featureOf = (path: string) => {
      const unversioned = path.replace(/^\/api\/v1(?=\/|$)/, '/api');
      const match = prefixes.find((p: any) => unversioned === p.path_prefix || unversioned.startsWith(`${p.path_prefix}/`));
      return match ? prefixes.filter((p: any) => p.path_prefix === match.path_prefix).map((p: any) => p.label as string) : [];
    };

    const paths: Record<string, Record<string, unknown>> = {};
    for (const route of routes(this.container)) {
      const openPath = route.path.replace(/:(\w+)/g, '{$1}');
      const parameters = [...route.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
      const features = featureOf(route.path);
      const access = route.operator ? `Super Admin session (fin_operator cookie), under /api/platform only; area ${route.area ?? 'none (Super Admin role only)'}`
        : route.public ? 'No sign-in' : route.permission ? `Signed in, with the ${route.permission} permission` : 'Signed in';
      paths[openPath] ??= {};
      paths[openPath][route.method] = {
        operationId: `${route.controller}.${route.handler}`,
        tags: [route.path.replace(/^\/api(\/v1)?\//, '').split('/')[0] || 'api'],
        description: [access, features.length ? `Plan feature: ${features.join(' or ')}` : null].filter(Boolean).join('. '),
        security: route.public && !route.operator ? [] : [{ [route.operator ? 'operator' : 'session']: [] }],
        ...(parameters.length ? { parameters } : {}),
        ...(['post', 'put', 'patch'].includes(route.method) ? { requestBody: { content: { 'application/json': { schema: { type: 'object' } } } } } : {}),
        responses: {
          [String(route.status ?? (route.method === 'post' ? 201 : 200))]: { description: 'Success' },
          400: { description: 'The request is invalid; issues lists each field' },
          ...(route.public && !route.operator ? {} : { 401: { description: 'Not signed in' }, 403: { description: 'No permission, or not in the plan' } }),
          404: { description: 'Not found, or not yours' },
          429: { description: 'Too many requests' },
        },
        ...(route.permission ? { 'x-permission': route.permission } : {}),
        ...(route.area ? { 'x-operator-area': route.area } : {}),
        ...(features.length ? { 'x-plan-features': features } : {}),
      };
    }
    return {
      openapi: '3.1.0',
      info: {
        title: 'FinanceAI API',
        version: '1',
        description: 'Every route, with who may call it and which plan feature it belongs to. Request and response bodies are not yet described. '
          + 'Amounts travel as decimal strings. Every response carries X-Request-Id.',
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          session: { type: 'apiKey', in: 'cookie', name: 'fin_session' },
          operator: { type: 'apiKey', in: 'cookie', name: 'fin_operator' },
        },
      },
      paths,
    };
  }
}
