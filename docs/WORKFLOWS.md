# Approval workflows

An organisation can require a chain of approvals before a journal is approved (migration 071). Set it up under Automation, Approval routing, Approval workflows (permission `workflows.manage`).

## Rules

- A workflow is a list of up to 10 steps. Each step names a role (a platform role or one of the organisation's own). It may apply only from an amount upward, in the journal's functional currency, and may give a response time in hours.
- When a journal is submitted, the steps whose amount it reaches are copied onto a workflow instance. Changing or turning off the workflow later does not move a journal already in flight.
- Each step is approved by a different person who holds the step's role in that company. The preparer approves no step.
- Earlier steps are approved on the workflow; the last step is the journal's own approval. The journal service refuses that final approval until every earlier step is done. Saving a workflow is refused if its last step's role cannot approve journals.
- A rejection at any step rejects the journal, with the reason recorded; the preparer can correct and resubmit, which starts a new instance.
- Every approval and rejection is kept in `workflow_actions`. Triggers refuse edits and deletes, except inside the company deletion engine.
- Journals that reach approval another way (statement uploads, adjustments) get their instance when first looked at or approved.
- The existing amount routing (`approval_rules`) still applies on top.

## Notifications

A journal under a workflow notifies only the people whose step it is, in any role, as "Approval needed: step N, name". Once the step's response time has passed it shows as "Approval overdue". Other pending journals notify everyone who may approve them, as before.

## API

- `GET /api/workflows`: subject types, the active workflow per type with its steps, and the roles available.
- `PUT /api/workflows/:subjectType` (`workflows.manage`): replaces the active workflow. `DELETE` turns it off.
- `GET /api/workflows/inbox`: steps waiting for this person, with an overdue flag.
- `GET /api/workflows/journals/:id`: a journal's instances, steps and actions, and whether this person may act.
- `POST /api/workflows/instances/:id/approve` (`{ note }`) and `POST /api/workflows/instances/:id/reject` (`{ reason }`).

## Scope

Journals are the only subject type so far (`workflow_subject_types`). Other documents (invoices, bills, payments, tax returns) keep their existing maker-checker approval; adding one means a row in that table and the same three hooks (submitted, before approve, approved or rejected) in its service.

## Tests

`apps/api/test/modules/workflows.test.ts` covers:
- validation of the last step;
- a two-step journal, including preparer, order and one-person-one-step rules;
- notifications and the overdue flag;
- an amount that skips a step;
- rejection with its reason;
- a definition change while a journal is in flight;
- immutable actions;
- isolation from other organisations.
