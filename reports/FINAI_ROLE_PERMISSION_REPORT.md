# FinAI Suite — Roles and Permissions Report

Date: 2026-12-01.

## Original condition

- Company roles: Administrator, Accountant, Financial Controller, CFO, Auditor, Employee. Financial Controller and CFO
  already existed and were assignable in User Management.
- Super Admin is a separate operator area with its own roles (SUPER_ADMIN, SECURITY, BILLING, SUPPORT) and sign-in.
- Permissions (59) are enforced on the server by `@RequirePermission` on each route and mirrored in the screens; a
  hidden button is never the only control.
- Separation of duties is enforced in `ledger/journals.service.ts`: the preparer cannot approve, reject or reverse
  their own journal; only sources an organisation exempts (such as uploaded statements) may post without a second person.
- Custom roles per organisation exist (`tenant_roles`, `user_tenant_roles`); company-level and entity-level access is
  per user (`user_entities`, "All entities" or named entities).
- Role changes are written to the audit log.
- The Administrator role holds no finance permissions by design (it cannot create journals, budgets, forecasts,
  scenarios, risks or models). The only user, `syed@gmail.com`, holds only Administrator, which is why many screens
  offered no "New" button.

## Work performed

- Migration `116_ca_and_management_viewer_roles.sql` adds two roles:

| Role | Can | Cannot |
|---|---|---|
| Chartered Accountant (CA) | Read the ledger; create and submit journals; tax and compliance work; import statements; read and build reports; read audit trail, assurance, plans, valuation, risk, payroll; use the assistant | Approve, post or reverse journals; administer users or settings |
| Management Viewer | Read reports, plans, valuation, risk, deals and formulas; use the assistant | Any change; ledger detail; payroll; administration |

- Role checks were verified at the API: `npm run verify:security` (no unauthenticated data, another company's id refused
  on every report, company sessions refused on every Super Admin route).

## Current roles

| Role | Permissions |
|---|---|
| Financial Controller | 51 |
| Administrator | 42 |
| Accountant | 30 |
| CFO | 30 |
| Chartered Accountant | 16 |
| Auditor | 13 |
| Management Viewer | 7 |
| Employee | 1 |

## Tests

- Restored API suite: `company-roles.test.ts`, `operator-roles.test.ts`, `foundation.test.ts` and the end-to-end suite
  create a user per role in a disposable database and check what each may and may not do (results in
  FINAI_FINAL_REGRESSION_REPORT.md).
- `npm run verify:security`: 0 failures.

## Not done

- **Monetary approval limits** (for example, an approver limited to ₹1,00,000 per journal) do not exist. Needs a
  limits table by role and document type, enforcement in the approve step, and an editor on the Roles screen.
- **Delegation** of approval during absence does not exist.
- **Test accounts for every role were not created in the working database** (`financeai_v2`): the restored API suite
  already creates one user per role in its own disposable database, which is where role behaviour is tested. Creating
  sign-in accounts with known passwords in the working database was not done.
- **The owner's account was not given finance roles.** Adding CFO and Financial Controller to `syed@gmail.com` is the
  owner's decision: Administration → User Management → Edit.
