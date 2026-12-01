import {
  Inject, Injectable, NotFoundException, UnprocessableEntityException,
} from '@nestjs/common';
import { FORMULA_ASSUMPTION_KEYS } from '../companies/assumption-keys.js';
import { z } from 'zod';
import { type Actor } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { flowMonths, ledgerBalances } from '../../ledger/balances.js';
import { fixed, money } from '../statements/trial-balance.js';
import { audit, loadEntity } from '../../ledger/entities.js';

const EXPRESSION_SPEC_SCHEMA = z.record(z.string(), z.unknown());

function formatCircularDeps(cycles: unknown[]): string {
  return cycles.map((c) => (Array.isArray(c) ? c.join(' -> ') : String(c))).join('; ');
}

export const RegisterFormulaBody = z.object({
  formula_id: z.string().trim().min(2).max(32).regex(/^[A-Z0-9_-]+$/),
  metric_key: z.string().trim().min(2).max(64).regex(/^[a-z0-9_]+$/),
  name: z.string().trim().min(2).max(128),
  module_code: z.string().trim().min(2).max(32).default('CUSTOM'),
  schedule_ref: z.string().trim().max(64).default('Custom'),
  description: z.string().trim().max(500).default(''),
  formula_expression: z.string().trim().min(1).max(400),
  expression_spec: EXPRESSION_SPEC_SCHEMA,
  dependencies: z.array(z.string().trim().min(1).max(64)).default([]),
  basis_mode: z.enum(['CLOSING', 'AVERAGE', 'FLOW', 'DYNAMIC']).default('CLOSING'),
  currency_treatment: z.enum(['FUNCTIONAL', 'RATIO', 'PERCENT', 'DAYS']).default('RATIO'),
  period_applicability: z.enum(['ALL', 'COMPARATIVE_REQUIRED']).default('ALL'),
  precision_digits: z.number().int().min(0).max(8).default(4),
  rounding_mode: z.enum(['HALF_UP', 'HALF_EVEN']).default('HALF_UP'),
  missing_input_policy: z.enum(['INCOMPLETE']).default('INCOMPLETE'),
  zero_denominator_policy: z.enum(['NOT_AVAILABLE']).default('NOT_AVAILABLE'),
  conflict_note: z.string().trim().max(500).nullable().optional(),
  change_reason: z.string().trim().max(255).optional(),
});

export const UpdateFormulaBody = z.object({
  name: z.string().trim().min(2).max(128).optional(),
  description: z.string().trim().max(500).optional(),
  formula_expression: z.string().trim().min(1).max(400).optional(),
  expression_spec: EXPRESSION_SPEC_SCHEMA.optional(),
  dependencies: z.array(z.string().trim().min(1).max(64)).optional(),
  basis_mode: z.enum(['CLOSING', 'AVERAGE', 'FLOW', 'DYNAMIC']).optional(),
  precision_digits: z.number().int().min(0).max(8).optional(),
  rounding_mode: z.enum(['HALF_UP', 'HALF_EVEN']).optional(),
  missing_input_policy: z.enum(['INCOMPLETE']).optional(),
  zero_denominator_policy: z.enum(['NOT_AVAILABLE']).optional(),
  conflict_note: z.string().trim().max(500).nullable().optional(),
  change_reason: z.string().trim().min(1).max(255).optional(),
});

export const ExecuteDagBody = z.object({
  entityId: z.string().uuid().optional(),
  periodId: z.string().uuid().optional(),
  basis: z.enum(['closing', 'average']).optional(),
  changedKeys: z.array(z.string().min(1)).optional(),
  targetFormulaIds: z.array(z.string().min(1)).optional(),
});

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try { return JSON.parse(value) as T; } catch { return fallback; }
  }
  return value as T;
}

function classifyDepType(dep: string, formulaIds: Set<string>): 'FORMULA' | 'ASSUMPTION' | 'MEASURE' {
  if (formulaIds.has(dep) || /^(INP|STM|RAT|SCR|TRS|FPA|CORP|AUD|REG|ANO|KPI)-/.test(dep)) return 'FORMULA';
  const assumptionKeys = new Set<string>([...FORMULA_ASSUMPTION_KEYS, 'days_in_year']);
  return assumptionKeys.has(dep) ? 'ASSUMPTION' : 'MEASURE';
}

function mapDefinitionRow(row: any) {
  return {
    formula_id: row.formula_id,
    formula_version: Number(row.active_version),
    metric_key: row.metric_key,
    name: row.name,
    module_code: row.module_code,
    schedule_ref: row.schedule_ref,
    dag_level: Number(row.dag_level),
    description: row.description,
    formula_expression: row.formula_expression,
    expression_spec: parseJson<Record<string, unknown>>(row.expression_spec_json, {}),
    dependencies: parseJson<string[]>(row.dependencies_json, []),
    basis_mode: row.basis_mode,
    currency_treatment: row.currency_treatment,
    period_applicability: row.period_applicability,
    precision_digits: Number(row.precision_digits),
    rounding_mode: row.rounding_mode,
    missing_input_policy: row.missing_input_policy,
    zero_denominator_policy: row.zero_denominator_policy,
    result_kind: row.result_kind ?? 'DERIVED',
    proxy_note: row.proxy_note ?? null,
    requires_positive: parseJson<string[]>(row.requires_positive_json, []),
    not_applicable_reason: row.not_applicable_reason ?? null,
    conflict_note: row.conflict_note ?? null,
    active_version: Number(row.active_version),
    is_active: Boolean(row.is_active),
    updated_at: row.updated_at,
  };
}

@Injectable()
export class DependencyGraphService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
  ) {}

  async loadActiveDefinitions() {
    const rows = await this.db.query(
      'SELECT * FROM financial_formula_definitions WHERE is_active = 1 ORDER BY dag_level, formula_id',
    );
    return rows.map(mapDefinitionRow);
  }

  async validateDefinitions(definitions: ReturnType<typeof mapDefinitionRow>[]) {
    const dag = await this.calc.call<any>('/v1/formulas/validate-dag', { definitions });
    return dag;
  }

  async getDag() {
    const definitions = await this.loadActiveDefinitions();
    const dag = await this.validateDefinitions(definitions);
    const deps = await this.db.query('SELECT formula_id, depends_on_id, dependency_type FROM financial_formula_dependencies ORDER BY formula_id, depends_on_id');
    const depsByFormula = new Map<string, { id: string; type: string }[]>();
    for (const d of deps) {
      depsByFormula.set(d.formula_id, [...(depsByFormula.get(d.formula_id) ?? []), { id: d.depends_on_id, type: d.dependency_type }]);
    }
    return {
      ...dag,
      nodes: definitions.map((d) => ({
        formula_id: d.formula_id,
        metric_key: d.metric_key,
        name: d.name,
        module_code: d.module_code,
        schedule_ref: d.schedule_ref,
        dag_level: d.dag_level,
        basis_mode: d.basis_mode,
        active_version: d.active_version,
        dependencies: depsByFormula.get(d.formula_id) ?? d.dependencies.map((id) => ({ id, type: 'UNKNOWN' })),
        upstream_formulas: dag.upstream?.[d.formula_id] ?? [],
        downstream_formulas: dag.downstream?.[d.formula_id] ?? [],
      })),
    };
  }

  async impact(changedKeys: string[]) {
    if (!changedKeys.length) return { changed_keys: [], affected_formula_ids: [], count: 0, execution_order: [] };
    const definitions = await this.loadActiveDefinitions();
    const validation = await this.validateDefinitions(definitions);
    if (validation.circular_dependencies?.length) {
      throw new UnprocessableEntityException({
        message: `Circular dependency detected: ${formatCircularDeps(validation.circular_dependencies)}`,
        code: 'CIRCULAR_DEPENDENCY',
        circular_dependencies: validation.circular_dependencies,
      });
    }
    return this.calc.call('/v1/formulas/impact', { definitions, changed_keys: changedKeys });
  }
}

@Injectable()
export class FormulaRegistryService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(DependencyGraphService) private dagService: DependencyGraphService,
  ) {}

  async list(filter?: { module?: string; search?: string; activeOnly?: boolean }) {
    const rows = await this.db.query(
      `SELECT d.*, (SELECT COUNT(*) FROM financial_formula_versions v WHERE v.formula_id = d.formula_id) AS version_count
       FROM financial_formula_definitions d ORDER BY d.dag_level, d.formula_id`,
    );
    const deps = await this.db.query('SELECT formula_id, depends_on_id, dependency_type FROM financial_formula_dependencies');
    const depsMap = new Map<string, { id: string; type: string }[]>();
    for (const row of deps) {
      depsMap.set(row.formula_id, [...(depsMap.get(row.formula_id) ?? []), { id: row.depends_on_id, type: row.dependency_type }]);
    }
    let items = rows.map((r) => ({
      ...mapDefinitionRow(r),
      version_count: Number(r.version_count),
      typed_dependencies: depsMap.get(r.formula_id) ?? [],
    }));
    if (filter?.activeOnly) items = items.filter((i) => i.is_active);
    if (filter?.module) items = items.filter((i) => i.module_code.toUpperCase() === filter.module!.toUpperCase());
    if (filter?.search) {
      const q = filter.search.trim().toLowerCase();
      items = items.filter(
        (i) => i.formula_id.toLowerCase().includes(q)
          || i.metric_key.toLowerCase().includes(q)
          || i.name.toLowerCase().includes(q)
          || i.schedule_ref.toLowerCase().includes(q)
          || i.formula_expression.toLowerCase().includes(q),
      );
    }
    const modules = [...new Set(rows.map((r) => String(r.module_code)))];
    return { formulas: items, total: items.length, modules };
  }

  async conflicts() {
    const rows = await this.db.query('SELECT * FROM financial_formula_conflicts ORDER BY id');
    return { conflicts: rows };
  }

  async getFormula(formulaId: string) {
    const [row] = await this.db.query('SELECT * FROM financial_formula_definitions WHERE formula_id = ?', [formulaId]);
    if (!row) throw new NotFoundException(`Formula ${formulaId} was not found.`);
    const [versions, conflicts, dag] = await Promise.all([
      this.db.query(
        'SELECT * FROM financial_formula_versions WHERE formula_id = ? ORDER BY version DESC',
        [formulaId],
      ),
      this.db.query('SELECT * FROM financial_formula_conflicts WHERE formula_id = ? ORDER BY id', [formulaId]),
      this.dagService.getDag(),
    ]);
    return {
      formula: mapDefinitionRow(row),
      versions: versions.map((v) => ({
        ...v,
        version: Number(v.version),
        precision_digits: Number(v.precision_digits),
        is_active: Boolean(v.is_active),
        expression_spec: parseJson(v.expression_spec_json, {}),
        dependencies: parseJson(v.dependencies_json, []),
      })),
      conflicts,
      upstream: dag.upstream?.[formulaId] ?? [],
      downstream: dag.downstream?.[formulaId] ?? [],
    };
  }

  async register(actor: Actor, input: z.infer<typeof RegisterFormulaBody>) {
    const [existing] = await this.db.query('SELECT formula_id FROM financial_formula_definitions WHERE formula_id = ?', [input.formula_id]);
    if (existing) {
      throw new UnprocessableEntityException(`Formula ${input.formula_id} already exists. Create a new version instead.`);
    }
    const activeDefs = await this.dagService.loadActiveDefinitions();
    const candidate = {
      formula_id: input.formula_id,
      formula_version: 1,
      metric_key: input.metric_key,
      name: input.name,
      module_code: input.module_code.toUpperCase(),
      schedule_ref: input.schedule_ref,
      dag_level: 0,
      description: input.description,
      formula_expression: input.formula_expression,
      expression_spec: input.expression_spec,
      dependencies: input.dependencies,
      basis_mode: input.basis_mode,
      currency_treatment: input.currency_treatment,
      period_applicability: input.period_applicability,
      precision_digits: input.precision_digits,
      rounding_mode: input.rounding_mode,
      missing_input_policy: input.missing_input_policy,
      zero_denominator_policy: input.zero_denominator_policy,
      result_kind: 'DERIVED',
      proxy_note: null,
      requires_positive: [] as string[],
      not_applicable_reason: null,
      conflict_note: input.conflict_note ?? null,
      active_version: 1,
      is_active: true,
      updated_at: timestamp(),
    };
    const all = [...activeDefs, candidate];
    const validation = await this.dagService.validateDefinitions(all);
    this.assertValidDag(validation, candidate.formula_id);
    const levelIdx = (validation.levels as string[][]).findIndex((lvl) => lvl.includes(candidate.formula_id));
    const dagLevel = levelIdx >= 0 ? levelIdx : 0;
    const allFormulaIds = new Set(all.map((d) => d.formula_id));
    const now = timestamp();

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO financial_formula_definitions
         (formula_id, metric_key, name, module_code, schedule_ref, dag_level, description, formula_expression, expression_spec_json, dependencies_json,
          basis_mode, currency_treatment, period_applicability, precision_digits, rounding_mode, missing_input_policy, zero_denominator_policy, conflict_note, active_version, is_active, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
        [
          candidate.formula_id, candidate.metric_key, candidate.name, candidate.module_code, candidate.schedule_ref,
          dagLevel, candidate.description, candidate.formula_expression, JSON.stringify(candidate.expression_spec), JSON.stringify(candidate.dependencies),
          candidate.basis_mode, candidate.currency_treatment, candidate.period_applicability, candidate.precision_digits, candidate.rounding_mode,
          candidate.missing_input_policy, candidate.zero_denominator_policy, candidate.conflict_note, actor.id, now, now,
        ],
      );
      await tx.run(
        `INSERT INTO financial_formula_versions
         (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
         VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          candidate.formula_id, candidate.name, candidate.formula_expression, JSON.stringify(candidate.expression_spec),
          JSON.stringify(candidate.dependencies), candidate.basis_mode, candidate.precision_digits, candidate.rounding_mode,
          input.change_reason ?? 'Custom formula registration', now, actor.id,
        ],
      );
      for (const dep of candidate.dependencies) {
        await tx.run(
          'INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES (?, ?, ?)',
          [candidate.formula_id, dep, classifyDepType(dep, allFormulaIds)],
        );
      }
      await audit(tx, actor, 'formula.registered', 'financial_formula', candidate.formula_id, { version: 1, metric_key: candidate.metric_key });
    });

    return this.getFormula(candidate.formula_id);
  }

  async updateVersion(actor: Actor, formulaId: string, input: z.infer<typeof UpdateFormulaBody>) {
    const [row] = await this.db.query('SELECT * FROM financial_formula_definitions WHERE formula_id = ?', [formulaId]);
    if (!row) throw new NotFoundException(`Formula ${formulaId} was not found.`);
    const current = mapDefinitionRow(row);
    const nextVersion = current.active_version + 1;
    const next = {
      ...current,
      name: input.name ?? current.name,
      description: input.description ?? current.description,
      formula_expression: input.formula_expression ?? current.formula_expression,
      expression_spec: input.expression_spec ?? current.expression_spec,
      dependencies: input.dependencies ?? current.dependencies,
      basis_mode: input.basis_mode ?? current.basis_mode,
      precision_digits: input.precision_digits ?? current.precision_digits,
      rounding_mode: input.rounding_mode ?? current.rounding_mode,
      missing_input_policy: input.missing_input_policy ?? current.missing_input_policy,
      zero_denominator_policy: input.zero_denominator_policy ?? current.zero_denominator_policy,
      conflict_note: input.conflict_note !== undefined ? input.conflict_note : current.conflict_note,
      formula_version: nextVersion,
      active_version: nextVersion,
    };

    const activeDefs = await this.dagService.loadActiveDefinitions();
    const replaced = activeDefs.filter((d) => d.formula_id !== formulaId).concat(next);
    const validation = await this.dagService.validateDefinitions(replaced);
    this.assertValidDag(validation, formulaId);
    const levelIdx = (validation.levels as string[][]).findIndex((lvl) => lvl.includes(formulaId));
    const dagLevel = levelIdx >= 0 ? levelIdx : current.dag_level;
    const allFormulaIds = new Set(replaced.map((d) => d.formula_id));
    const now = timestamp();

    await this.db.tx(async (tx) => {
      await tx.run('UPDATE financial_formula_versions SET is_active = 0 WHERE formula_id = ?', [formulaId]);
      await tx.run(
        `INSERT INTO financial_formula_versions
         (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          formulaId, nextVersion, next.name, next.formula_expression, JSON.stringify(next.expression_spec),
          JSON.stringify(next.dependencies), next.basis_mode, next.precision_digits, next.rounding_mode,
          input.change_reason ?? `Version ${nextVersion} update`, now, actor.id,
        ],
      );
      await tx.run(
        `UPDATE financial_formula_definitions
         SET name = ?, description = ?, dag_level = ?, formula_expression = ?, expression_spec_json = ?, dependencies_json = ?,
             basis_mode = ?, precision_digits = ?, rounding_mode = ?, missing_input_policy = ?, zero_denominator_policy = ?,
             conflict_note = ?, active_version = ?, updated_by = ?, updated_at = ?
         WHERE formula_id = ?`,
        [
          next.name, next.description, dagLevel, next.formula_expression, JSON.stringify(next.expression_spec),
          JSON.stringify(next.dependencies), next.basis_mode, next.precision_digits, next.rounding_mode,
          next.missing_input_policy, next.zero_denominator_policy, next.conflict_note, nextVersion, actor.id, now, formulaId,
        ],
      );
      await tx.run('DELETE FROM financial_formula_dependencies WHERE formula_id = ?', [formulaId]);
      for (const dep of next.dependencies) {
        await tx.run(
          'INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES (?, ?, ?)',
          [formulaId, dep, classifyDepType(dep, allFormulaIds)],
        );
      }
      await audit(tx, actor, 'formula.version_created', 'financial_formula', formulaId, { version: nextVersion, change_reason: input.change_reason ?? null });
    });

    return this.getFormula(formulaId);
  }

  async setActive(actor: Actor, formulaId: string, version: number) {
    const [ver] = await this.db.query(
      'SELECT * FROM financial_formula_versions WHERE formula_id = ? AND version = ?',
      [formulaId, version],
    );
    if (!ver) throw new NotFoundException(`Version ${version} for formula ${formulaId} was not found.`);
    const [row] = await this.db.query('SELECT * FROM financial_formula_definitions WHERE formula_id = ?', [formulaId]);
    if (!row) throw new NotFoundException(`Formula ${formulaId} was not found.`);

    const current = mapDefinitionRow(row);
    const deps = parseJson<string[]>(ver.dependencies_json, []);
    const spec = parseJson<Record<string, unknown>>(ver.expression_spec_json, {});
    const candidate = {
      ...current,
      name: ver.name,
      formula_expression: ver.formula_expression,
      expression_spec: spec,
      dependencies: deps,
      basis_mode: ver.basis_mode,
      precision_digits: Number(ver.precision_digits),
      rounding_mode: ver.rounding_mode,
      formula_version: version,
      active_version: version,
    };

    const activeDefs = await this.dagService.loadActiveDefinitions();
    const replaced = activeDefs.filter((d) => d.formula_id !== formulaId).concat(candidate);
    const validation = await this.dagService.validateDefinitions(replaced);
    this.assertValidDag(validation, formulaId);
    const allFormulaIds = new Set(replaced.map((d) => d.formula_id));
    const now = timestamp();

    await this.db.tx(async (tx) => {
      await tx.run('UPDATE financial_formula_versions SET is_active = 0 WHERE formula_id = ?', [formulaId]);
      await tx.run('UPDATE financial_formula_versions SET is_active = 1 WHERE formula_id = ? AND version = ?', [formulaId, version]);
      await tx.run(
        `UPDATE financial_formula_definitions
         SET name = ?, formula_expression = ?, expression_spec_json = ?, dependencies_json = ?, basis_mode = ?,
             precision_digits = ?, rounding_mode = ?, active_version = ?, updated_by = ?, updated_at = ?
         WHERE formula_id = ?`,
        [
          ver.name, ver.formula_expression, JSON.stringify(spec), JSON.stringify(deps),
          ver.basis_mode, Number(ver.precision_digits), ver.rounding_mode, version, actor.id, now, formulaId,
        ],
      );
      await tx.run('DELETE FROM financial_formula_dependencies WHERE formula_id = ?', [formulaId]);
      for (const dep of deps) {
        await tx.run(
          'INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES (?, ?, ?)',
          [formulaId, dep, classifyDepType(dep, allFormulaIds)],
        );
      }
      await audit(tx, actor, 'formula.version_activated', 'financial_formula', formulaId, { version });
    });

    return this.getFormula(formulaId);
  }

  private assertValidDag(validation: any, formulaId: string) {
    if (validation.duplicate_formula_ids?.length) {
      throw new UnprocessableEntityException({
        message: `Duplicate formula ID detected: ${validation.duplicate_formula_ids.join(', ')}`,
        code: 'DUPLICATE_FORMULA_ID',
      });
    }
    if (validation.circular_dependencies?.length) {
      throw new UnprocessableEntityException({
        message: `Circular dependency rejected for ${formulaId}: ${formatCircularDeps(validation.circular_dependencies)}`,
        code: 'CIRCULAR_DEPENDENCY',
        circular_dependencies: validation.circular_dependencies,
      });
    }
    const missingForTarget = (validation.missing_formula_refs ?? []).filter((m: any) => m.formula_id === formulaId);
    if (missingForTarget.length) {
      throw new UnprocessableEntityException({
        message: `Formula ${formulaId} references unknown formula dependencies: ${missingForTarget.map((m: any) => m.missing_ref).join(', ')}`,
        code: 'MISSING_FORMULA_REF',
        missing_formula_refs: missingForTarget,
      });
    }
  }

  async phase1Inventory() {
    const [formulaCountRow, conflictCountRow, runCountRow, historyCountRow] = await Promise.all([
      this.db.query('SELECT COUNT(*) AS c FROM financial_formula_definitions WHERE is_active = 1'),
      this.db.query('SELECT COUNT(*) AS c FROM financial_formula_conflicts'),
      this.db.query('SELECT COUNT(*) AS c FROM financial_calculation_runs'),
      this.db.query('SELECT COUNT(*) AS c FROM entity_financial_assumption_history'),
    ]);
    return {
      generated_at: new Date().toISOString(),
      registry_stats: {
        active_formulas: Number(formulaCountRow[0]?.c ?? 0),
        documented_conflicts: Number(conflictCountRow[0]?.c ?? 0),
        calculation_runs: Number(runCountRow[0]?.c ?? 0),
        assumption_history_entries: Number(historyCountRow[0]?.c ?? 0),
      },
      items: [
        {
          issue_id: 'PHASE1-001',
          module: 'Company Assumptions Architecture',
          description: 'Entity-scoped financial/valuation assumptions with versioning, source tracking, currency/scale, validation status, and immutable history.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql', '082_formula_registry_and_assumptions_audit.sql'],
          backend_dependencies: ['apps/api/src/modules/companies/companies.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/admin/entities/page.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-002',
          module: 'Working Capital & Ratio Basis (Closing vs Average)',
          description: 'Dual basis support separating F09 Closing workbook formulas from R08/Average statutory denominators and Derived Purchases.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql', '082_formula_registry_and_assumptions_audit.sql'],
          backend_dependencies: ['services/calc/app/plugins/treasury.py', 'apps/api/src/modules/treasury/analysis.ts'],
          frontend_dependencies: ['apps/web/src/components/ratios/financial-ratios-dashboard.tsx', 'apps/web/src/components/working-capital/working-capital-dashboard.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-003',
          module: 'Cash Ratio vs Liquid Ratio Separation',
          description: 'Separated strict Cash/CL (RAT-LIQ-03A) from workbook Liquid Ratio (Cash+STI)/CL (RAT-LIQ-03) and Total Liabilities/TA from Debt/TA.',
          database_dependencies: ['082_formula_registry_and_assumptions_audit.sql'],
          backend_dependencies: ['services/calc/app/plugins/treasury.py'],
          frontend_dependencies: ['apps/web/src/components/ratios/financial-ratios-dashboard.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-004',
          module: 'Credit, Fundamental & Manipulation Scores',
          description: 'Altman Z (market equity), Altman Z-double-prime (book equity), Piotroski F (closing TA fallback), and Beneish M (excluding Land/R&D in workbook convention) with INCOMPLETE reporting on missing inputs.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql', '082_formula_registry_and_assumptions_audit.sql'],
          backend_dependencies: ['services/calc/app/plugins/scores.py', 'apps/api/src/modules/treasury/analysis.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/analysis/[view]/scores.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-005',
          module: 'Treasury F08 Surplus Cash vs Debt Prepayment',
          description: 'Configurable minimum cash days buffer, STI market yield, and after-tax debt saving comparison without fabricated transactions.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql'],
          backend_dependencies: ['services/calc/app/plugins/treasury.py', 'apps/api/src/modules/treasury/treasury.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/treasury/[view]/page.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-006',
          module: 'FP&A Flexed Budget Bridge, 5Y Forecast, SGR/IGR/AFN & Sensitivity',
          description: 'Strict prior-period volume/rate EBITDA bridge, 5Y fade/DSO/DIO/DPO projection, SGR/IGR/AFN, Tornado & 2D sensitivity grids.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql'],
          backend_dependencies: ['services/calc/app/plugins/planning.py', 'apps/api/src/modules/planning/fpa.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/planning/[view]/fpa-dashboard.tsx', 'apps/web/src/components/planning/fpa-modeling-suite.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-007',
          module: 'Corporate Finance (WACC, Hamada Capital Structure, C05 DSCR, EVA/MVA)',
          description: 'Persisted CAPM assumptions, Hamada unlevered beta 0-80% optimal capital structure curve, C05 actual debt reduction DSCR, and C06 EVA/MVA.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql'],
          backend_dependencies: ['services/calc/app/plugins/corporate.py', 'apps/api/src/modules/corporate/corporate.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/corporate/page.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-008',
          module: 'Assurance (ISA 320), Schedule III (R08) & Anomalies (R09)',
          description: 'PBT-based audit materiality (75% performance materiality), 11 statutory Schedule III ratios with >25% variance alerts, and R09 YoY movement screening.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql'],
          backend_dependencies: ['services/calc/app/plugins/assurance.py', 'services/calc/app/plugins/anomalies.py'],
          frontend_dependencies: ['apps/web/src/app/(app)/audit/page.tsx', 'apps/web/src/app/(app)/compliance/page.tsx', 'apps/web/src/app/(app)/anomalies/page.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE1-009',
          module: 'Overview 24 Executive KPIs & Balance Sheet Equation Validation',
          description: 'Annualized/actual WC tagging, period granularity surfacing, retained earnings/accumulated results continuity, and 24-KPI executive scorecard.',
          database_dependencies: ['081_financial_intelligence_assumptions.sql'],
          backend_dependencies: ['services/calc/app/plugins/overview.py', 'apps/api/src/modules/treasury/analysis.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/analysis/[view]/finance-overview.tsx', 'apps/web/src/components/overview/kpi-scorecard-panel.tsx'],
          status: 'COMPLETED',
          test_status: 'VERIFIED',
        },
        {
          issue_id: 'PHASE2-001',
          module: 'Executable Formula Registry, Dependency DAG & Calculation Traceability',
          description: 'Safe Decimal AST evaluator + topological DAG validator/executor with versioned formulas, conflict register, and automatic event-driven recalculation.',
          database_dependencies: ['082_formula_registry_and_assumptions_audit.sql'],
          backend_dependencies: ['services/calc/app/plugins/formula_registry.py', 'apps/api/src/modules/formulas/formulas.service.ts'],
          frontend_dependencies: ['apps/web/src/app/(app)/admin/formulas/page.tsx'],
          status: 'COMPLETED',
          test_status: 'PENDING_SUITE',
        },
      ],
    };
  }
}

export interface NormalizedPeriodSnapshot {
  entity: any;
  period: any;
  comparativePeriod: any | null;
  currency: string;
  basis: string;
  assumptionsVersion: number | null;
  assumptions: Record<string, string | null>;
  inputs: Record<string, string | null>;
  comparativeInputs: Record<string, string | null>;
  sourceReferences: Record<string, { account_id: string; code: string; name: string; subtype: string; amount: string }[]>;
  hasPostedData: boolean;
}

@Injectable()
export class FinancialInputService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  async resolvePeriodSnapshot(actor: Actor, opts: { entityId?: string; periodId?: string; basis?: string }): Promise<NormalizedPeriodSnapshot> {
    let entityId = opts.entityId;
    if (!entityId) {
      const [first] = await this.db.query(
        'SELECT id FROM legal_entities WHERE tenant_id = ? ORDER BY created_at LIMIT 1',
        [actor.tenantId],
      );
      if (!first) throw new NotFoundException('No legal entity found.');
      entityId = first.id;
    }
    const entity = await loadEntity(this.db, actor, entityId!);

    const periods = await this.db.query(
      `SELECT p.*, (SELECT COUNT(*) FROM journals j WHERE j.period_id = p.id AND j.status IN ('POSTED','REVERSED')) AS posted_count
       FROM accounting_periods p WHERE p.entity_id = ? ORDER BY p.start_date, p.end_date`,
      [entity.id],
    );
    if (!periods.length) throw new NotFoundException(`No accounting periods exist for ${entity.name}.`);

    const period = opts.periodId
      ? periods.find((p) => p.id === opts.periodId)
      : [...periods].reverse().find((p) => Number(p.posted_count) > 0) ?? periods[periods.length - 1];
    if (!period) throw new NotFoundException('Requested accounting period was not found.');

    // Locate prior comparable period (prefers matching duration or immediately prior period with postings)
    const idx = periods.findIndex((p) => p.id === period.id);
    const priorCandidates = periods.slice(0, idx).reverse();
    const comparativePeriod = priorCandidates.find((p) => Number(p.posted_count) > 0) ?? priorCandidates[0] ?? null;

    const [assumpRows, controlRe, repaidRows] = await Promise.all([
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
      this.db.query(`SELECT account_id FROM control_accounts WHERE tenant_id = ? AND role_code = 'RETAINED_EARNINGS'`, [actor.tenantId]),
      // The debt sub-ledger, per facility: principal repaid and drawn in the period from posted transactions (principal and
      // interest are recorded separately), and whether the facility had any posted movement by the period end.
      this.db.query(
        `SELECT f.id, f.code, f.name, f.liability_account_id,
                COALESCE(SUM(CASE WHEN t.kind = 'REPAYMENT' AND t.txn_date BETWEEN ? AND ? THEN t.principal ELSE 0 END), 0) AS repaid,
                COALESCE(SUM(CASE WHEN t.kind = 'DRAWDOWN' AND t.txn_date BETWEEN ? AND ? THEN t.principal ELSE 0 END), 0) AS drawn,
                COUNT(t.id) AS records
         FROM debt_facilities f JOIN debt_transactions t ON t.facility_id = f.id AND t.status = 'POSTED' AND t.txn_date <= ?
         WHERE f.tenant_id = ? AND f.entity_id = ? GROUP BY f.id, f.code, f.name, f.liability_account_id`,
        [period.start_date, period.end_date, period.start_date, period.end_date, period.end_date, actor.tenantId, entity.id],
      ),
    ]);
    const aRow = assumpRows[0] ?? null;
    const reControlIds = new Set<string>(controlRe.map((r: any) => String(r.account_id)));

    const numStr = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
    const assumptions: Record<string, string | null> = {
      ...Object.fromEntries(FORMULA_ASSUMPTION_KEYS.map((k) => [k, numStr(aRow?.[k])])),
      // Performance materiality is a platform benchmark (ISA 320), read from settings rather than assumed.
      audit_performance_materiality_pct: numStr((await this.db.query("SELECT value FROM platform_settings WHERE setting_key = 'audit_performance_materiality_pct'"))[0]?.value),
      anomaly_movement_pct_threshold: numStr((await this.db.query("SELECT value FROM platform_settings WHERE setting_key = 'anomaly_movement_pct_threshold'"))[0]?.value),
      anomaly_consistency_tolerance: numStr((await this.db.query("SELECT value FROM platform_settings WHERE setting_key = 'anomaly_consistency_tolerance'"))[0]?.value),
      days_in_year: String(aRow?.days_in_year ?? 365),
    };

    // The registry's raw inputs come from the engine, from ledger rows classified by subtype and tag; the comparative
    // period's derived figures (opening equity, opening payables) are worked out by the registry's own formulas when it runs.
    const rowsFor = async (start: string, end: string) => {
      const [closing, movements] = await Promise.all([
        ledgerBalances(this.db, actor.tenantId, entity.id, { to: end }),
        ledgerBalances(this.db, actor.tenantId, entity.id, { from: start, to: end }),
      ]);
      const tag = (r: any) => ({ ...r, tags: reControlIds.has(String(r.account_id)) ? [...(r.tags ?? []), 'RETAINED_EARNINGS'] : r.tags ?? [] });
      return { closing: closing.map(tag), movements: movements.map(tag) };
    };
    const withComparative = Boolean(comparativePeriod && Number(comparativePeriod.posted_count) > 0);
    const extracted = await this.calc.call<{
      has_data: boolean; values: Record<string, string | null>; refs: NormalizedPeriodSnapshot['sourceReferences'];
      comparative_values: Record<string, string | null>; principal_reduction_actual?: string;
    }>('/v1/formulas/inputs', {
      current: await rowsFor(period.start_date, period.end_date),
      comparative: withComparative ? await rowsFor(comparativePeriod.start_date, comparativePeriod.end_date) : null,
    });
    // What the period's movements cover. A ratio that sets a flow (revenue, profit, EBITDA) against a balance annualises the
    // flow by 12 ÷ period_months, and the days ratios read that annual flow against days_in_year: a month read as a year
    // put DSO twelve times too high and turnover twelve times too low. Months, not days, so February's 28 days do not
    // make it look busier than March. period_days is kept for formulas that need the period's own day count.
    const ymd = (d: unknown) => String(d).slice(0, 10);
    const daysIn = (p: any) => String(Math.round((Date.parse(`${ymd(p.end_date)}T00:00:00Z`) - Date.parse(`${ymd(p.start_date)}T00:00:00Z`)) / 86_400_000) + 1);
    // The months of trading the movements cover: an annual upload posted into the year's last month covers twelve.
    const [periodMonths, comparativeMonths] = await Promise.all([
      flowMonths(this.db, entity.id, ymd(period.start_date), ymd(period.end_date)),
      withComparative ? flowMonths(this.db, entity.id, ymd(comparativePeriod.start_date), ymd(comparativePeriod.end_date)) : Promise.resolve(null),
    ]);
    const inputs: Record<string, string | null> = { ...extracted.values, period_days: daysIn(period), period_months: String(periodMonths) };
    const sourceReferences = extracted.refs;
    // Actual principal reduction. When the company keeps its loans in the debt sub-ledger, it is the principal repaid less
    // the principal drawn in the period, from posted transactions, facility by facility. Otherwise it is the fall in total
    // debt between the two balance sheets (below). With neither, the formula waits: no repayment is assumed.
    let subledgerReduction: string | null = null;
    if (repaidRows.length) {
      const repaid = repaidRows.reduce((t: bigint, r: any) => t + fixed(String(r.repaid)), 0n);
      const drawn = repaidRows.reduce((t: bigint, r: any) => t + fixed(String(r.drawn)), 0n);
      inputs.principal_repaid = money(repaid);
      subledgerReduction = money(repaid > drawn ? repaid - drawn : 0n);
      sourceReferences.principal_reduction_actual = repaidRows.map((r: any) => ({
        account_id: String(r.liability_account_id), code: r.code, name: `${r.name}: repaid ${money(fixed(String(r.repaid)))}, drawn ${money(fixed(String(r.drawn)))}`,
        subtype: 'DEBT_SUBLEDGER', amount: money(fixed(String(r.repaid)) - fixed(String(r.drawn))),
      }));
    }
    const comparativeInputs: Record<string, string | null> = { ...(extracted.comparative_values ?? {}), ...(withComparative ? { period_days: daysIn(comparativePeriod), period_months: String(comparativeMonths) } : {}) };
    if (subledgerReduction !== null) inputs.principal_reduction_actual = subledgerReduction;
    else if (extracted.principal_reduction_actual !== undefined) inputs.principal_reduction_actual = extracted.principal_reduction_actual;

    return {
      entity,
      period,
      comparativePeriod,
      currency: aRow?.reporting_currency || entity.functional_currency,
      basis: (opts.basis ?? aRow?.ratio_basis ?? 'closing').toLowerCase(),
      assumptionsVersion: aRow?.assumption_version ? Number(aRow.assumption_version) : null,
      assumptions,
      inputs,
      comparativeInputs,
      sourceReferences,
      hasPostedData: extracted.has_data,
    };
  }
}

@Injectable()
export class CalculationOrchestratorService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(DependencyGraphService) private dag: DependencyGraphService,
    @Inject(FinancialInputService) private inputSvc: FinancialInputService,
  ) {}

  async execute(
    actor: Actor,
    opts: z.infer<typeof ExecuteDagBody> & { triggerEvent?: string; triggerTarget?: string },
  ) {
    const definitions = await this.dag.loadActiveDefinitions();
    const validation = await this.dag.validateDefinitions(definitions);
    if (validation.circular_dependencies?.length) {
      throw new UnprocessableEntityException({
        message: `Circular dependency detected: ${formatCircularDeps(validation.circular_dependencies)}`,
        code: 'CIRCULAR_DEPENDENCY',
      });
    }

    const snapshot = await this.inputSvc.resolvePeriodSnapshot(actor, {
      entityId: opts.entityId,
      periodId: opts.periodId,
      basis: opts.basis,
    });
    if (!snapshot.hasPostedData) {
      throw new UnprocessableEntityException(`No posted ledger figures exist yet for ${snapshot.entity.name} in ${snapshot.period.name}.`);
    }

    // For incremental runs, hydrate prior results from latest stored calculation results for unaffected upstream nodes
    const priorResults: Record<string, string> = {};
    if (opts.changedKeys?.length) {
      const priorRows = await this.db.query(
        `SELECT r.formula_id, r.metric_key, r.result_value FROM financial_calculation_results r
         JOIN (SELECT formula_id, MAX(calculated_at) AS latest FROM financial_calculation_results
               WHERE tenant_id = ? AND entity_id = ? AND period_id = ? AND result_value IS NOT NULL GROUP BY formula_id) m
           ON m.formula_id = r.formula_id AND m.latest = r.calculated_at
         WHERE r.tenant_id = ? AND r.entity_id = ? AND r.period_id = ?`,
        [actor.tenantId, snapshot.entity.id, snapshot.period.id, actor.tenantId, snapshot.entity.id, snapshot.period.id],
      );
      for (const p of priorRows) {
        if (p.result_value !== null && p.result_value !== undefined) {
          priorResults[p.formula_id] = String(p.result_value);
          priorResults[p.metric_key] = String(p.result_value);
        }
      }
    }

    // Problems with the company's records: results read from them are UNVERIFIED (an unbalanced ledger) and missing
    // ledger figures are UNMAPPED (uploaded lines without a confirmed account) until they are resolved.
    const [[ledger], [maps]] = await Promise.all([
      this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) = COALESCE(SUM(l.base_credit), 0) AS balanced FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`, [snapshot.entity.id, snapshot.period.end_date],
      ),
      this.db.query(
        `SELECT (SELECT COUNT(*) FROM statement_line_maps WHERE entity_id = ? AND review_status = 'PENDING_REVIEW') +
           (SELECT COUNT(DISTINCT l.kind_code, l.line_key) FROM statement_import_lines l JOIN statement_imports i ON i.id = l.import_id
            LEFT JOIN statement_line_maps m ON m.entity_id = i.entity_id AND m.kind_code = l.kind_code AND m.line_key = l.line_key
            WHERE i.entity_id = ? AND i.status <> 'POSTED' AND m.line_key IS NULL) AS n`, [snapshot.entity.id, snapshot.entity.id],
      ),
    ]);
    const dataIssues = Number(ledger?.balanced ?? 1) ? [] : ['Posted debits and credits do not agree for this company.'];

    const execRes = await this.calc.call<any>('/v1/formulas/execute', {
      data_issues: dataIssues,
      unmapped_lines: Number(maps?.n ?? 0),
      definitions,
      inputs: snapshot.inputs,
      comparative_inputs: snapshot.comparativeInputs,
      assumptions: snapshot.assumptions,
      source_references: snapshot.sourceReferences,
      prior_results: priorResults,
      changed_keys: opts.changedKeys ?? null,
      target_formula_ids: opts.targetFormulaIds ?? null,
      basis: snapshot.basis,
    });

    const runId = crypto.randomUUID();
    const now = timestamp();
    const status = execRes.incomplete_count > 0 ? 'PARTIAL_INCOMPLETE' : 'COMPLETED';
    const scopeIds = (execRes.results ?? []).map((r: any) => r.formula_id);

    const rawTarget = opts.triggerTarget ?? (opts.changedKeys?.join(',') || 'FULL_DAG');
    const safeTarget = rawTarget.length <= 128 ? rawTarget : `${rawTarget.slice(0, 120)}...`;

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO financial_calculation_runs
         (id, tenant_id, entity_id, period_id, trigger_event, trigger_target, scope_formula_ids_json, dag_levels_json, currency, basis, assumptions_version, status, started_at, completed_at, triggered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId, actor.tenantId, snapshot.entity.id, snapshot.period.id,
          opts.triggerEvent ?? 'MANUAL', safeTarget,
          JSON.stringify(scopeIds), JSON.stringify(execRes.dag_levels ?? []),
          snapshot.currency, snapshot.basis, snapshot.assumptionsVersion, status, now, now, actor.id,
        ],
      );
      for (const r of execRes.results ?? []) {
        await tx.run(
          `INSERT INTO financial_calculation_results
           (id, run_id, tenant_id, entity_id, period_id, formula_id, formula_version, metric_key, basis, currency, result_value, result_text, status, calculation_status, explanation_json, inputs_json, source_references_json, missing_dependencies_json, intermediate_json, calculated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(), runId, actor.tenantId, snapshot.entity.id, snapshot.period.id,
            r.formula_id, r.formula_version ?? 1, r.metric, r.basis ?? snapshot.basis, snapshot.currency,
            r.result ?? null, r.result_text ?? null, r.status, r.calculation_status ?? null, r.explanation ? JSON.stringify(r.explanation) : null,
            JSON.stringify(r.inputs ?? {}), JSON.stringify(r.source_references ?? []),
            JSON.stringify(r.missing_dependencies ?? []), JSON.stringify(r.intermediate ?? {}), now,
          ],
        );
      }
      await audit(tx, actor, 'calculation.executed', 'financial_calculation_run', runId, {
        entity_id: snapshot.entity.id,
        period_id: snapshot.period.id,
        trigger_event: opts.triggerEvent ?? 'MANUAL',
        scope_count: execRes.scope_count,
        complete_count: execRes.complete_count,
        incomplete_count: execRes.incomplete_count,
      });
    });

    return {
      run_id: runId,
      entity: { id: snapshot.entity.id, name: snapshot.entity.name, currency: snapshot.currency },
      period: { id: snapshot.period.id, name: snapshot.period.name, start_date: snapshot.period.start_date, end_date: snapshot.period.end_date },
      comparative_period: snapshot.comparativePeriod
        ? { id: snapshot.comparativePeriod.id, name: snapshot.comparativePeriod.name, end_date: snapshot.comparativePeriod.end_date }
        : null,
      trigger_event: opts.triggerEvent ?? 'MANUAL',
      basis: snapshot.basis,
      assumptions_version: snapshot.assumptionsVersion,
      status,
      scope_count: execRes.scope_count,
      complete_count: execRes.complete_count,
      incomplete_count: execRes.incomplete_count,
      status_counts: execRes.status_counts ?? {},
      dag_levels: execRes.dag_levels,
      results: execRes.results,
    };
  }

  async onAssumptionsChanged(actor: Actor, entityId: string, changedKeys: string[]) {
    if (!changedKeys.length) return { skipped: true, reason: 'NO_CHANGES' };
    const [latest] = await this.db.query(
      `SELECT p.id FROM accounting_periods p
       WHERE p.entity_id = ? AND EXISTS (SELECT 1 FROM journals j WHERE j.period_id = p.id AND j.status IN ('POSTED','REVERSED'))
       ORDER BY p.end_date DESC LIMIT 1`,
      [entityId],
    );
    if (!latest) return { skipped: true, reason: 'NO_POSTED_PERIOD' };
    // Ensure all prior baseline formulas exist so incremental updates can read upstream prior results cleanly
    const [existingRuns] = await this.db.query(
      'SELECT id FROM financial_calculation_runs WHERE tenant_id = ? AND entity_id = ? AND period_id = ? LIMIT 1',
      [actor.tenantId, entityId, latest.id],
    );
    return this.execute(actor, {
      entityId,
      periodId: latest.id,
      changedKeys: existingRuns ? changedKeys : undefined,
      triggerEvent: 'ASSUMPTION_UPDATED',
      triggerTarget: changedKeys.join(','),
    });
  }

  async onStatementsPosted(actor: Actor, entityId: string, target?: string) {
    const periods = await this.db.query(
      `SELECT p.id FROM accounting_periods p
       WHERE p.entity_id = ? AND EXISTS (SELECT 1 FROM journals j WHERE j.period_id = p.id AND j.status IN ('POSTED','REVERSED'))
       ORDER BY p.end_date ASC`,
      [entityId],
    );
    if (!periods.length) return { skipped: true, reason: 'NO_POSTED_PERIOD' };
    const runs: any[] = [];
    for (const p of periods) {
      runs.push(await this.execute(actor, {
        entityId,
        periodId: p.id,
        triggerEvent: 'STATEMENT_APPROVED',
        triggerTarget: target ?? 'STATEMENT_UPLOAD',
      }));
    }
    return { executed_periods: runs.length, runs };
  }
}

@Injectable()
export class CalculationHistoryService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(DependencyGraphService) private dag: DependencyGraphService,
    @Inject(FinancialInputService) private inputSvc: FinancialInputService,
    @Inject(CalcClient) private calc: CalcClient,
  ) {}

  /**
   * The standard metric contract for KPI cards and charts: each formula's latest stored result for the company and period,
   * with its value, unit, status, formula, version and the run that produced it, and why a missing one is missing.
   * Nothing is calculated here: results come from the registry's runs (POST /formulas/execute).
   */
  async metrics(actor: Actor, q: { entityId: string; periodId: string; metrics?: string; module?: string; comparePeriodId?: string; history?: number }) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT id, name, start_date FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.periodId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    // A page's own metrics (module_metrics), in its order, or the metrics named, or all.
    const configured = q.module ? await this.db.query('SELECT metric_key, lower_is_better FROM module_metrics WHERE module_code = ? ORDER BY sort_order', [q.module]) : [];
    if (q.module && !configured.length) return { entityId: entity.id, currency: entity.functional_currency, period: { id: period.id, name: period.name }, comparePeriod: null, metrics: [], warnings: [] };
    const wanted: string[] | null = q.module ? configured.map((c: any) => String(c.metric_key)) : q.metrics ? q.metrics.split(',').map((m) => m.trim()).filter(Boolean) : null;
    const lowerBetter = new Set(configured.filter((c: any) => Number(c.lower_is_better)).map((c: any) => String(c.metric_key)));
    const filter = wanted ? `AND d.metric_key IN (${wanted.map(() => '?').join(',')})` : '';
    const rows = await this.db.query(
      `SELECT d.formula_id, d.metric_key, d.name, d.module_code, d.formula_expression, d.unit_code, d.active_version,
         res.result_value, res.result_text, res.status, res.calculation_status, res.explanation_json, res.formula_version, res.currency,
         res.run_id, res.calculated_at
       FROM financial_formula_definitions d
       LEFT JOIN (
         SELECT r.* FROM financial_calculation_results r
         JOIN (SELECT formula_id, MAX(calculated_at) AS latest FROM financial_calculation_results WHERE tenant_id = ? AND entity_id = ? AND period_id = ? GROUP BY formula_id) m
           ON m.formula_id = r.formula_id AND m.latest = r.calculated_at
         WHERE r.tenant_id = ? AND r.entity_id = ? AND r.period_id = ?
       ) res ON res.formula_id = d.formula_id
       WHERE d.is_active = 1 ${filter}
       ORDER BY d.module_code, d.dag_level, d.formula_id`,
      [actor.tenantId, entity.id, period.id, actor.tenantId, entity.id, period.id, ...(wanted ?? [])],
    );
    // The comparison period: the one asked for, else the period just before. Its stored values, and those of earlier
    // periods for a trend, come from the same runs; the change is worked out by the engine, which gives no percentage
    // from a zero base or across a change of sign.
    const [cmp] = q.comparePeriodId
      ? await this.db.query('SELECT id, name FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.comparePeriodId, entity.id])
      // The latest earlier period with calculated figures, so an annual company compares year with year, not with an
      // empty month.
      : await this.db.query(
        `SELECT p.id, p.name FROM accounting_periods p WHERE p.entity_id = ? AND p.end_date < ?
           AND EXISTS (SELECT 1 FROM financial_calculation_results r WHERE r.period_id = p.id AND r.tenant_id = ? AND r.result_value IS NOT NULL)
         ORDER BY p.end_date DESC LIMIT 1`, [entity.id, period.start_date, actor.tenantId]);
    const historyCount = Math.min(Math.max(Number(q.history ?? 0), 0), 24);
    const ids = rows.map((r: any) => r.formula_id);
    const stored = ids.length ? await this.db.query(
      `SELECT r.formula_id, r.period_id, p.name AS period_name, p.end_date, r.result_value FROM financial_calculation_results r
       JOIN accounting_periods p ON p.id = r.period_id
       JOIN (SELECT formula_id, period_id, MAX(calculated_at) AS latest FROM financial_calculation_results WHERE tenant_id = ? AND entity_id = ? GROUP BY formula_id, period_id) m
         ON m.formula_id = r.formula_id AND m.period_id = r.period_id AND m.latest = r.calculated_at
       WHERE r.tenant_id = ? AND r.entity_id = ? AND r.formula_id IN (${ids.map(() => '?').join(',')}) AND p.end_date <= (SELECT end_date FROM accounting_periods WHERE id = ?)
       ORDER BY p.end_date`,
      [actor.tenantId, entity.id, actor.tenantId, entity.id, ...ids, period.id],
    ) : [];
    // A page's cards keep the order the page set.
    if (wanted) rows.sort((x: any, y: any) => wanted.indexOf(x.metric_key) - wanted.indexOf(y.metric_key));
    const previousOf = (fid: string) => (cmp ? stored.find((x: any) => x.formula_id === fid && x.period_id === cmp.id)?.result_value ?? null : null);
    const changes = rows.length ? (await this.calc.call<{ changes: { key: string; change: string | null; change_pct: string | null; note: string | null }[] }>('/v1/analysis/compare', {
      pairs: rows.map((r: any) => ({ key: r.formula_id, current: r.result_value ?? null, previous: previousOf(r.formula_id) })),
    })).changes : [];
    const changeOf = new Map(changes.map((c) => [c.key, c]));
    const warnings: string[] = [];
    if (wanted) for (const m of wanted) if (!rows.some((r: any) => r.metric_key === m)) warnings.push(`No formula has the metric "${m}".`);
    if (rows.length && rows.every((r: any) => r.run_id === null)) warnings.push('No calculation has run for this period yet: run POST /formulas/execute.');
    return {
      entityId: entity.id, currency: entity.functional_currency, period: { id: period.id, name: period.name },
      comparePeriod: cmp ? { id: cmp.id, name: cmp.name } : null,
      metrics: rows.map((r: any) => ({
        metric: r.metric_key, formulaId: r.formula_id, name: r.name, module: r.module_code,
        value: r.result_value === null || r.result_value === undefined ? null : String(r.result_value), text: r.result_text ?? null,
        unit: r.unit_code,
        currency: r.unit_code === 'CURRENCY' || r.unit_code === 'PER_SHARE' ? r.currency ?? entity.functional_currency : null,
        // A formula never run for this period says so, rather than looking like a missing input.
        status: r.run_id === null ? 'NOT_CALCULATED' : r.calculation_status ?? (r.status === 'COMPLETE' ? 'CALCULATED' : 'MISSING_INPUT'),
        formula: r.formula_expression,
        source: { formulaId: r.formula_id, version: Number(r.formula_version ?? r.active_version), runId: r.run_id, calculatedAt: r.calculated_at },
        explanation: parseJson(r.explanation_json, null),
        lowerIsBetter: lowerBetter.has(r.metric_key),
        previous: previousOf(r.formula_id) === null ? null : String(previousOf(r.formula_id)),
        change: changeOf.get(r.formula_id)?.change ?? null,
        changePct: changeOf.get(r.formula_id)?.change_pct ?? null,
        changeNote: changeOf.get(r.formula_id)?.note ?? null,
        history: historyCount ? stored.filter((x: any) => x.formula_id === r.formula_id).slice(-historyCount)
          .map((x: any) => ({ periodId: x.period_id, period: x.period_name, value: x.result_value === null ? null : String(x.result_value) })) : [],
      })),
      warnings,
    };
  }

  async listRuns(actor: Actor, entityId?: string, periodId?: string) {
    const params: unknown[] = [actor.tenantId];
    let filter = '';
    if (entityId) {
      await loadEntity(this.db, actor, entityId);
      filter += ' AND r.entity_id = ?';
      params.push(entityId);
    }
    if (periodId) {
      filter += ' AND r.period_id = ?';
      params.push(periodId);
    }
    const rows = await this.db.query(
      `SELECT r.*, e.name AS entity_name, p.name AS period_name, p.end_date,
         (SELECT COUNT(*) FROM financial_calculation_results res WHERE res.run_id = r.id AND res.status = 'COMPLETE') AS complete_count,
         (SELECT COUNT(*) FROM financial_calculation_results res WHERE res.run_id = r.id AND res.status = 'INCOMPLETE') AS incomplete_count
       FROM financial_calculation_runs r
       JOIN legal_entities e ON e.id = r.entity_id
       JOIN accounting_periods p ON p.id = r.period_id
       WHERE r.tenant_id = ? ${filter}
       ORDER BY r.started_at DESC LIMIT 40`,
      params,
    );
    return {
      runs: rows.map((r) => ({
        ...r,
        scope_formula_ids: parseJson<string[]>(r.scope_formula_ids_json, []),
        dag_levels: parseJson<string[][]>(r.dag_levels_json, []),
        complete_count: Number(r.complete_count),
        incomplete_count: Number(r.incomplete_count),
      })),
    };
  }

  async getTrace(actor: Actor, formulaId: string, entityId?: string, periodId?: string) {
    const [defRow] = await this.db.query('SELECT * FROM financial_formula_definitions WHERE formula_id = ?', [formulaId]);
    if (!defRow) throw new NotFoundException(`Formula ${formulaId} was not found.`);

    const params: unknown[] = [actor.tenantId, formulaId];
    let filter = '';
    if (entityId) {
      await loadEntity(this.db, actor, entityId);
      filter += ' AND res.entity_id = ?';
      params.push(entityId);
    }
    if (periodId) {
      filter += ' AND res.period_id = ?';
      params.push(periodId);
    }

    const [historyRows, conflictRows, dag] = await Promise.all([
      this.db.query(
        `SELECT res.*, r.trigger_event, r.trigger_target, r.assumptions_version, p.name AS period_name, p.end_date, e.name AS entity_name
         FROM financial_calculation_results res
         JOIN financial_calculation_runs r ON r.id = res.run_id
         JOIN accounting_periods p ON p.id = res.period_id
         JOIN legal_entities e ON e.id = res.entity_id
         WHERE res.tenant_id = ? AND res.formula_id = ? ${filter}
         ORDER BY res.calculated_at DESC LIMIT 20`,
        params,
      ),
      this.db.query('SELECT * FROM financial_formula_conflicts WHERE formula_id = ? ORDER BY id', [formulaId]),
      this.dag.getDag(),
    ]);

    const mappedHistory = historyRows.map((h) => ({
      run_id: h.run_id,
      entity_id: h.entity_id,
      entity_name: h.entity_name,
      period_id: h.period_id,
      period_name: h.period_name,
      end_date: h.end_date,
      trigger_event: h.trigger_event,
      trigger_target: h.trigger_target,
      assumptions_version: h.assumptions_version ? Number(h.assumptions_version) : null,
      formula_version: Number(h.formula_version),
      basis: h.basis,
      currency: h.currency,
      result_value: h.result_value === null || h.result_value === undefined ? null : String(h.result_value),
      result_text: h.result_text ?? null,
      status: h.status,
      calculation_status: h.calculation_status ?? null,
      explanation: parseJson(h.explanation_json, null),
      inputs: parseJson(h.inputs_json, {}),
      source_references: parseJson(h.source_references_json, []),
      missing_dependencies: parseJson(h.missing_dependencies_json, []),
      intermediate: parseJson(h.intermediate_json, {}),
      calculated_at: h.calculated_at,
    }));

    return {
      formula: mapDefinitionRow(defRow),
      conflicts: conflictRows,
      upstream: dag.upstream?.[formulaId] ?? [],
      downstream: dag.downstream?.[formulaId] ?? [],
      latest: mappedHistory[0] ?? null,
      history: mappedHistory,
    };
  }

  async comparePeriods(actor: Actor, entityId: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT res.formula_id, res.metric_key, res.period_id, p.name AS period_name, p.end_date,
              res.result_value, res.result_text, res.status, res.calculation_status, res.explanation_json, res.currency, res.calculated_at
       FROM financial_calculation_results res
       JOIN accounting_periods p ON p.id = res.period_id
       JOIN (
         SELECT period_id, formula_id, MAX(calculated_at) AS latest
         FROM financial_calculation_results
         WHERE tenant_id = ? AND entity_id = ?
         GROUP BY period_id, formula_id
       ) m ON m.period_id = res.period_id AND m.formula_id = res.formula_id AND m.latest = res.calculated_at
       WHERE res.tenant_id = ? AND res.entity_id = ?
       ORDER BY p.end_date ASC, res.formula_id ASC`,
      [actor.tenantId, entity.id, actor.tenantId, entity.id],
    );

    const periodsMap = new Map<string, { id: string; name: string; end_date: string }>();
    const matrix = new Map<string, { formula_id: string; metric_key: string; values: Record<string, { value: string | null; text: string | null; status: string; calculation_status: string | null; explanation: unknown }> }>();
    for (const r of rows) {
      const pid = String(r.period_id);
      const fid = String(r.formula_id);
      periodsMap.set(pid, { id: pid, name: String(r.period_name), end_date: String(r.end_date) });
      const entry = matrix.get(fid) ?? { formula_id: fid, metric_key: String(r.metric_key), values: {} };
      entry.values[pid] = {
        value: r.result_value === null || r.result_value === undefined ? null : String(r.result_value),
        text: r.result_text ?? null,
        status: String(r.status),
        calculation_status: r.calculation_status ?? null,
        explanation: parseJson(r.explanation_json, null),
      };
      matrix.set(fid, entry);
    }

    const periodList = [...periodsMap.values()];
    if (!periodList.length) {
      // Surface available posted periods so the UI can trigger execution clearly
      const snap = await this.inputSvc.resolvePeriodSnapshot(actor, { entityId }).catch(() => null);
      return {
        entity: { id: entity.id, name: entity.name, currency: entity.functional_currency },
        periods: [],
        rows: [],
        available_period_id: snap?.period?.id ?? null,
      };
    }

    return {
      entity: { id: entity.id, name: entity.name, currency: entity.functional_currency },
      periods: periodList,
      rows: [...matrix.values()],
    };
  }
}
