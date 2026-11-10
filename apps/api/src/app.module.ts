import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import {
  ContextController, DimensionsController, EntitiesController, ExchangeRatesController, OnboardingController, UsersController,
} from './admin/admin.controllers.js';
import { RolesController } from './admin/roles.js';
import { AssetsController, AssetsService } from './assets/assets.js';
import { AuthController, AuthGuard } from './auth/auth.js';
import { CalcClient } from './calc.js';
import { DB, type Db, openDb } from './db/db.js';
import { ExpensesController, ExpensesService } from './expenses/expenses.js';
import { HealthController } from './health.js';
import { OpenApiController } from './openapi.js';
import { InventoryController, InventoryService } from './inventory/inventory.js';
import { JournalsService } from './ledger/journals.service.js';
import {
  AccountsController, AuditController, JournalsController, LedgerController, PeriodsController,
} from './ledger/ledger.controllers.js';
import type { Plugin } from './plugin.js';
import { RateLimiter } from './rate-limit.js';
import { ReportsController, ReportsService } from './reports/reports.js';
import { BankingController, BankingService } from './subledger/banking.js';
import { SubledgerController } from './subledger/subledger.controller.js';
import { SubledgerService } from './subledger/subledger.service.js';
import { TaxFormsController, TaxFormsService } from './tax/forms.js';
import { TaxController, TaxService } from './tax/tax.js';

@Module({
  controllers: [
    HealthController, OpenApiController, AuthController, RolesController, OnboardingController, ContextController, EntitiesController, UsersController, DimensionsController,
    ExchangeRatesController, AccountsController, PeriodsController, JournalsController, LedgerController, AuditController,
    ReportsController, SubledgerController, BankingController, TaxController, TaxFormsController, AssetsController, InventoryController, ExpensesController,
  ],
  providers: [
    { provide: DB, useFactory: () => openDb() },
    { provide: APP_GUARD, useClass: AuthGuard },
    RateLimiter,
    CalcClient,
    JournalsService,
    ReportsService,
    SubledgerService,
    BankingService,
    TaxService, TaxFormsService,
    AssetsService,
    InventoryService,
    ExpensesService,
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private db: Db) {}

  static forRoot(plugins: Plugin[]): DynamicModule {
    return {
      module: AppModule,
      controllers: plugins.flatMap((p) => p.controllers ?? []),
      providers: plugins.flatMap((p) => p.providers ?? []),
    };
  }

  onApplicationShutdown() {
    return this.db.close();
  }
}
