// Writes FINAI_FINANCIAL_CALCULATION_DICTIONARY.md and FINAI_FORMULA_DEPENDENCY_GRAPH.md from the formula registry, so
// both documents always match the definitions the engine runs.
// Usage: MYSQL_URL=mysql://root@127.0.0.1:3306/financeai node scripts/calculation-docs.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const mysql = createRequire(import.meta.url)('mysql2/promise');
const db = await mysql.createConnection({ uri: process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai' });
const [defs] = await db.query('SELECT * FROM financial_formula_definitions WHERE is_active = 1 ORDER BY module_code, dag_level, formula_id');
const [versions] = await db.query('SELECT formula_id, version, change_reason, is_active FROM financial_formula_versions ORDER BY formula_id, version');
const [deps] = await db.query('SELECT formula_id, depends_on_id, dependency_type FROM financial_formula_dependencies ORDER BY formula_id, depends_on_id');
const [conflicts] = await db.query('SELECT formula_id, worksheet, cell_ref, resolution_rationale, status FROM financial_formula_conflicts ORDER BY formula_id');
await db.end();

const json = (v, f) => (v === null || v === undefined ? f : typeof v === 'string' ? JSON.parse(v) : v);
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const ids = new Set(defs.map((d) => d.formula_id));
const byMetric = new Map(defs.map((d) => [d.metric_key, d.formula_id]));
const depsOf = new Map();
for (const d of deps) depsOf.set(d.formula_id, [...(depsOf.get(d.formula_id) ?? []), d]);
const status = (d) => (d.result_kind === 'INPUT' ? 'ACTUAL' : d.result_kind === 'FORECAST' ? 'FORECAST' : d.result_kind === 'SCENARIO' ? 'SCENARIO' : d.proxy_note ? 'ESTIMATED' : 'CALCULATED');

// Dictionary
let md = '# FinAI Suite: financial calculation dictionary\n\n';
md += 'Generated from the formula registry (`financial_formula_definitions`, versions and dependencies) by `scripts/calculation-docs.mjs`; regenerate after any formula change rather than editing it. ';
md += `${defs.length} active formulas.\n\n`;
md += '## How every formula behaves\n\n';
md += '- **Arithmetic**: Python `Decimal`, never binary floating point. Each formula states its precision and rounding (half-up unless stated).\n';
md += '- **Missing inputs** are never zero: the result is MISSING_INPUT (or UNMAPPED when uploaded lines still lack an account), with the input, where it comes from, what it holds up and what to do. A formula whose own input formula failed is BLOCKED.\n';
md += '- **Zero denominators** give NOT_APPLICABLE, never a number. Formulas with an applicability condition (for example an effective tax rate needs profit before tax above zero) are NOT_APPLICABLE outside it, and the number is withheld.\n';
md += '- **Proxies** (a closing balance for an average, revenue for credit sales) make the result ESTIMATED, with the assumption stated.\n';
md += '- **Unverified data** (posted debits and credits that do not agree) makes ledger results UNVERIFIED until resolved.\n';
md += '- **Currency and period**: inputs are in the company\'s functional currency for one period; opening figures come from the same formulas run on the comparative period. Currencies are never mixed.\n';
md += '- **Versions**: a change to a formula is a new version; earlier versions stay in `financial_formula_versions`, and every stored result records the version it used.\n\n';
md += '## Inputs (raw measures)\n\nRaw inputs are built by the engine (`/v1/formulas/inputs`) from posted journals, by account subtype and tag:\n\n';
md += '| Input | Source |\n|---|---|\n';
const INPUTS = {
  cash: 'Cash and equivalents accounts', short_term_investments: 'Short-term investment accounts (zero if none)', receivables: 'Receivable accounts',
  inventory: 'Inventory accounts', other_current_assets: 'Other current asset accounts (zero if none)', non_current_assets: 'Non-current asset accounts',
  land: 'Non-current assets tagged Land (zero if none)', payables: 'Payable accounts', short_term_debt: 'Short-term debt, and other current liabilities marked as debt',
  other_current_liabilities: 'Other current liabilities not marked as debt', long_term_debt: 'Long-term debt, and other non-current liabilities marked as debt',
  other_non_current_liabilities: 'Other non-current liabilities not marked as debt', equity_total: 'Every equity account plus profit not yet closed',
  retained_earnings: 'The retained earnings control account plus profit not yet closed (missing if the company has none)',
  share_capital: 'Equity accounts tagged Share capital (missing if none is tagged)', other_equity: 'Equity accounts with neither tag',
  revenue: 'Revenue accounts, the period', other_income: 'Other income accounts (zero if none)', cogs: 'Cost of sales accounts', opex: 'Operating expense accounts',
  rd: 'Operating expenses tagged Research & development', sga: 'Other operating expenses', depreciation: 'Depreciation and amortisation accounts',
  finance_cost: 'Finance cost accounts', tax: 'Income tax accounts', principal_reduction_actual: 'Fall in total debt over the period (zero if debt rose)',
  '<input>_open': 'The same input for the comparative period', '<metric>_open': 'The same formula run on the comparative period',
};
for (const [k, v] of Object.entries(INPUTS)) md += `| \`${k}\` | ${v} |\n`;
md += '\nCompany assumptions (`entity_financial_assumptions`, Company settings): share price, shares outstanding, risk-free rate, equity beta, equity risk premium, terminal growth, materiality percentage and others; a formula needing one that is not set is MISSING_INPUT.\n\n';
let module = '';
for (const d of defs) {
  if (d.module_code !== module) { module = d.module_code; md += `\n## ${module}\n`; }
  const required = json(d.dependencies_json, []);
  const positive = json(d.requires_positive_json, []);
  const history = versions.filter((v) => v.formula_id === d.formula_id);
  md += `\n### ${d.formula_id}: ${esc(d.name)}\n\n`;
  md += `| | |\n|---|---|\n`;
  md += `| Metric | \`${d.metric_key}\` |\n| Description | ${esc(d.description)} |\n| Expression | \`${esc(d.formula_expression)}\` |\n`;
  md += `| Required inputs | ${required.map((r) => `\`${r}\``).join(', ') || '—'} |\n`;
  md += `| Result when complete | ${status(d)} |\n| Basis | ${d.basis_mode} |\n| Currency | ${d.currency_treatment} |\n| Periods | ${d.period_applicability} |\n`;
  md += `| Precision and rounding | ${d.precision_digits} places, ${d.rounding_mode} |\n`;
  if (positive.length) md += `| Applies when | ${positive.map((p) => `\`${p}\` > 0`).join(' and ')} (otherwise NOT_APPLICABLE: ${esc(d.not_applicable_reason)}) |\n`;
  if (d.proxy_note) md += `| Proxy (ESTIMATED) | ${esc(d.proxy_note)} |\n`;
  if (d.schedule_ref) md += `| Source reference | ${esc(d.schedule_ref)} |\n`;
  md += `| Version | ${d.active_version}${history.length > 1 ? ` (history: ${history.map((h) => `v${h.version}${h.is_active ? ' active' : ''}: ${esc(h.change_reason)}`).join('; ')})` : ''} |\n`;
  if (d.conflict_note) md += `| Source conflict | ${esc(d.conflict_note)} |\n`;
}
if (conflicts.length) {
  md += '\n## Source conflicts in the reference workbook\n\n| Formula | Worksheet | Cell | Resolution | Status |\n|---|---|---|---|---|\n';
  for (const c of conflicts) md += `| ${c.formula_id} | ${esc(c.worksheet)} | ${esc(c.cell_ref)} | ${esc(c.resolution_rationale)} | ${c.status} |\n`;
}
writeFileSync('FINAI_FINANCIAL_CALCULATION_DICTIONARY.md', md);

// Dependency graph
const level = new Map(defs.map((d) => [d.formula_id, Number(d.dag_level)]));
let g = '# FinAI Suite: formula dependency graph\n\n';
g += 'Generated from `financial_formula_dependencies` by `scripts/calculation-docs.mjs`. The engine orders formulas topologically (`/v1/formulas/validate-dag` refuses a cycle), and when an input or assumption changes, `/v1/formulas/impact` finds every formula downstream; only those are recalculated, with prior results kept (each run and result is stored, never overwritten).\n\n';
g += '## Core chains\n\n```mermaid\nflowchart LR\n';
const core = ['INP-007', 'INP-009', 'INP-010', 'INP-011', 'INP-012', 'INP-013', 'RAT-PRF-01', 'RAT-PRF-02', 'RAT-PRF-03', 'RAT-PRF-05', 'RAT-PRF-10',
  'INP-001', 'INP-004', 'RAT-LIQ-01', 'RAT-LIQ-04', 'INP-003', 'INP-005', 'INP-006', 'STM-BSCHK', 'INP-DEBT', 'INP-LIQ', 'INP-NETDEBT', 'RAT-SOL-01', 'RAT-SOL-06', 'RAT-SOL-07'];
const label = (id) => { const d = defs.find((x) => x.formula_id === id); return d ? `${id}["${id}<br/>${esc(d.metric_key)}"]` : id; };
for (const id of core) for (const dep of depsOf.get(id) ?? []) {
  const from = ids.has(dep.depends_on_id) ? dep.depends_on_id : byMetric.get(dep.depends_on_id) ?? null;
  g += from ? `  ${label(from)} --> ${label(id)}\n` : `  ${dep.depends_on_id}([${dep.depends_on_id}]) --> ${label(id)}\n`;
}
g += '```\n\n## Every formula and what it depends on\n\n| Level | Formula | Metric | Depends on |\n|---|---|---|---|\n';
for (const d of [...defs].sort((a, b) => level.get(a.formula_id) - level.get(b.formula_id) || a.formula_id.localeCompare(b.formula_id))) {
  const ds = (depsOf.get(d.formula_id) ?? []).map((x) => `\`${x.depends_on_id}\`${x.dependency_type === 'FORMULA' ? '' : ` (${x.dependency_type.toLowerCase()})`}`).join(', ');
  g += `| ${level.get(d.formula_id)} | ${d.formula_id} | \`${d.metric_key}\` | ${ds || '—'} |\n`;
}
g += '\n## What depends on each formula\n\n| Formula | Used by |\n|---|---|\n';
const usedBy = new Map();
for (const d of deps) {
  const target = ids.has(d.depends_on_id) ? d.depends_on_id : byMetric.get(d.depends_on_id);
  if (target) usedBy.set(target, [...(usedBy.get(target) ?? []), d.formula_id]);
}
for (const [k, v] of [...usedBy.entries()].sort()) g += `| ${k} | ${[...new Set(v)].join(', ')} |\n`;
writeFileSync('FINAI_FORMULA_DEPENDENCY_GRAPH.md', g);
console.log(`dictionary: ${defs.length} formulas; graph: ${deps.length} dependencies`);
