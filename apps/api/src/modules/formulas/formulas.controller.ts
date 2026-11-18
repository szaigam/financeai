import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { parse } from '../../http.js';
import {
  CalculationHistoryService,
  CalculationOrchestratorService,
  DependencyGraphService,
  ExecuteDagBody,
  FormulaRegistryService,
  RegisterFormulaBody,
  UpdateFormulaBody,
} from './formulas.service.js';

const ImpactBody = z.object({
  changedKeys: z.array(z.string().trim().min(1)),
});

const ActivateVersionBody = z.object({
  version: z.number().int().positive(),
});

@Controller('formulas')
export class FormulasController {
  constructor(
    @Inject(FormulaRegistryService) private registry: FormulaRegistryService,
    @Inject(DependencyGraphService) private dag: DependencyGraphService,
    @Inject(CalculationOrchestratorService) private orchestrator: CalculationOrchestratorService,
    @Inject(CalculationHistoryService) private history: CalculationHistoryService,
  ) {}

  @Get()
  @RequirePermission('formulas.read')
  list(
    @Query('module') moduleCode?: string,
    @Query('search') search?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.registry.list({
      module: moduleCode,
      search,
      activeOnly: activeOnly === 'true' || activeOnly === '1',
    });
  }

  /** Value, unit, period, status, formula and source for each metric: the contract KPI cards and charts read. */
  @Get('metrics')
  @RequirePermission('reports.read')
  metrics(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.history.metrics(actor, parse(z.object({ entityId: z.string().min(1), periodId: z.string().min(1), metrics: z.string().max(2000).optional(), module: z.string().min(1).max(48).optional(), comparePeriodId: z.string().min(1).optional(), history: z.coerce.number().int().min(0).max(24).optional() }), query));
  }

  @Get('dag')
  @RequirePermission('formulas.read')
  getDag() {
    return this.dag.getDag();
  }

  @Get('conflicts')
  @RequirePermission('formulas.read')
  conflicts() {
    return this.registry.conflicts();
  }

  @Get('inventory')
  @RequirePermission('formulas.read')
  inventory() {
    return this.registry.phase1Inventory();
  }

  @Get('runs')
  @RequirePermission('reports.read')
  runs(
    @CurrentActor() actor: Actor,
    @Query('entityId') entityId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.history.listRuns(actor, entityId, periodId);
  }

  @Get('compare')
  @RequirePermission('reports.read')
  compare(
    @CurrentActor() actor: Actor,
    @Query('entityId') entityId: string,
  ) {
    return this.history.comparePeriods(actor, entityId);
  }

  @Post('impact')
  @HttpCode(200)
  @RequirePermission('formulas.read')
  impact(@Body() body: unknown) {
    const data = parse(ImpactBody, body);
    return this.dag.impact(data.changedKeys);
  }

  @Post('execute')
  @HttpCode(200)
  @RequirePermission('reports.read')
  execute(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const data = parse(ExecuteDagBody, body ?? {});
    return this.orchestrator.execute(actor, {
      ...data,
      triggerEvent: data.changedKeys?.length ? 'INCREMENTAL_API' : 'FULL_API',
    });
  }

  @Post()
  @RequirePermission('org.manage')
  register(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.registry.register(actor, parse(RegisterFormulaBody, body));
  }

  @Get(':id')
  @RequirePermission('formulas.read')
  getOne(@Param('id') id: string) {
    return this.registry.getFormula(id);
  }

  @Get(':id/trace')
  @RequirePermission('reports.read')
  trace(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Query('entityId') entityId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.history.getTrace(actor, id, entityId, periodId);
  }

  @Put(':id')
  @RequirePermission('org.manage')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.registry.updateVersion(actor, id, parse(UpdateFormulaBody, body));
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermission('org.manage')
  activate(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const data = parse(ActivateVersionBody, body);
    return this.registry.setActive(actor, id, data.version);
  }
}
