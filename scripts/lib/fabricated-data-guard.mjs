// Scripts that write records straight into the database bypass validation, approval and posting rules, and the figures
// they write are invented. On 9 November 2026 such journals were found in a live ledger (docs/ENTERPRISE-AUDIT-2026-11-09.md,
// P0-1). They may run only against a database set up for testing, and only when that is stated explicitly.
export function refuseUnlessTestDatabase(script, databaseUrl) {
  const name = (() => { try { return new URL(databaseUrl).pathname.replace(/^\//, ''); } catch { return ''; } })();
  const allowed = process.env.FINAI_ALLOW_FABRICATED_DATA === name && /(_test|_demo|_t_[a-z0-9_]+)$/.test(name);
  if (!allowed) {
    console.error(
      `${script} writes invented financial records directly into the database, bypassing approval and posting rules.\n` +
      `It runs only against a test database whose name ends in _test or _demo, and only with FINAI_ALLOW_FABRICATED_DATA set to that name.\n` +
      `Target was: ${name || databaseUrl}. Nothing was written.`,
    );
    process.exit(1);
  }
}
