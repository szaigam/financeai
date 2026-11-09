import 'reflect-metadata';
import { type ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost, NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { config } from './config.js';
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

if (process.argv[1]?.endsWith('main.js')) {
  const app = await createApp({ log: true });
  await app.listen(config.port, config.host);
  console.log(`API listening on http://${config.host}:${config.port}/api`);
}
