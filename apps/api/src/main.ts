import 'reflect-metadata';
import { type ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost, NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { DB } from './db/db.js';
import { pendingMigrations } from './db/migrate.js';
import { front } from './front.js';
import { loadPlugins } from './plugin.js';

/** A database guard (SIGNAL in a trigger) states a rule in plain words, so it reaches the caller as 422 rather than a server error. */
@Catch()
class DatabaseRuleFilter extends BaseExceptionFilter {
  override catch(error: any, host: ArgumentsHost) {
    if (error?.code === 'ER_SIGNAL_EXCEPTION' && host.getType() === 'http') {
      host.switchToHttp().getResponse().status(422).json({ statusCode: 422, message: error.sqlMessage ?? 'A database rule rejected the change.' });
      return;
    }
    super.catch(error, host);
  }
}

export async function createApp(options: { log?: boolean } = {}) {
  // The front door goes on the Express instance before Nest builds the module, so it runs ahead of PlatformGate.
  const adapter = new ExpressAdapter();
  adapter.use(front({ log: options.log ?? false }));
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(await loadPlugins()), adapter, { logger: ['error', 'warn'] });
  // Uploads of CSV and Excel files arrive in JSON, well above the default limit of 100 kB.
  app.useBodyParser('json', { limit: '12mb' });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new DatabaseRuleFilter(app.get(HttpAdapterHost).httpAdapter));
  // The web app proxies every browser request, so the client's address arrives in X-Forwarded-For. Only a proxy on a
  // private or local address is believed; a client connecting from anywhere else cannot set its own address.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(cookieParser());
  app.enableShutdownHooks();
  return app;
}

// A database that restarts or drops a connection must not take the API down with it: requests in flight fail with a
// 500 and the pool reconnects for the next one. Anything else unexpected still ends the process, so the launcher can
// restart it from a clean state.
const TRANSIENT = new Set(['ECONNREFUSED', 'ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'EPIPE', 'ER_CON_COUNT_ERROR', 'PROTOCOL_SEQUENCE_TIMEOUT']);
const isTransient = (e: any) => TRANSIENT.has(e?.code) || e?.fatal === true;
process.on('unhandledRejection', (reason: any) => {
  console.error('Unhandled rejection', reason?.code ?? '', reason?.message ?? reason);
});
process.on('uncaughtException', (error: any) => {
  console.error('Uncaught exception', error?.code ?? '', error?.message ?? error);
  if (!isTransient(error)) process.exit(1);
});

if (process.argv[1]?.endsWith('main.js')) {
  const app = await createApp({ log: true });
  await app.listen(config.port, config.host);
  // A proxy or load balancer in front (the web app's /api proxy, a cloud balancer) keeps idle connections longer than
  // Node's default 5 s. If the API closes first, the proxy can reuse a socket that is already gone and the request fails
  // with ECONNRESET. Keep idle sockets open longer than the proxy does, and the header timeout above that.
  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  console.log(`API listening on http://${config.host}:${config.port}/api`);
  // A database behind the code fails later on a missing column; say so now, with the fix. /api/ready reports it too.
  const pending = await pendingMigrations(app.get(DB)).catch(() => []);
  if (pending.length) {
    console.error(`DATABASE IS BEHIND THE CODE: ${pending.length} migration(s) not applied (${pending.join(', ')}). Run "npm run migrate" against this database, after a backup.`);
  }
}
