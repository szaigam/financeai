// Exports the active formula registry to services/calc/tests/fixtures/formula_registry.json, in the shape the engine's
// /v1/formulas/execute receives, so the engine's regression tests run the real definitions rather than a copy.
// Usage: MYSQL_URL=mysql://root@127.0.0.1:3306/financeai node scripts/export-formula-registry.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const mysql = createRequire(import.meta.url)('mysql2/promise');
const db = await mysql.createConnection({ uri: process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai' });
const [rows] = await db.query('SELECT * FROM financial_formula_definitions WHERE is_active = 1 ORDER BY dag_level, formula_id');
await db.end();
const json = (v, fallback) => (v === null || v === undefined ? fallback : typeof v === 'string' ? JSON.parse(v) : v);
const defs = rows.map((r) => ({
  formula_id: r.formula_id, formula_version: Number(r.active_version), metric_key: r.metric_key, name: r.name, module_code: r.module_code,
  schedule_ref: r.schedule_ref, formula_expression: r.formula_expression, expression_spec: json(r.expression_spec_json, {}),
  dependencies: json(r.dependencies_json, []), basis_mode: r.basis_mode, precision_digits: Number(r.precision_digits),
  rounding_mode: r.rounding_mode, missing_input_policy: r.missing_input_policy, zero_denominator_policy: r.zero_denominator_policy,
  result_kind: r.result_kind, proxy_note: r.proxy_note, requires_positive: json(r.requires_positive_json, []),
  not_applicable_reason: r.not_applicable_reason,
}));
mkdirSync('services/calc/tests/fixtures', { recursive: true });
writeFileSync('services/calc/tests/fixtures/formula_registry.json', `${JSON.stringify(defs, null, 1)}\n`);
console.log(`${defs.length} formulas exported`);
