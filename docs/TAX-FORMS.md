# Statutory tax forms

A tax return already lists the period's tax by tax code and side (sales or purchases), and posts the journal that clears the tax accounts. A statutory form puts those figures into the boxes an authority asks for. Forms are data (migration 068); no form is seeded, because a layout must come from the authority's own publication, not from memory.

## Who does what

| Step | Who | Where |
|---|---|---|
| Enter a form's boxes from the authority's published layout, with its source | Platform operator (area: configuration) | Operator console, Statutory tax forms |
| Publish it, from a start date | Platform operator | Same |
| Map the organisation's tax codes to the boxes that add tax codes | Organisation, `tax.manage` | Tax Management, Statutory forms |
| See the filled form for a period, and file the return with it | Organisation, `reports.read` to see, `tax.manage` to file | Tax Management, Returns |

## Boxes

- **SUM** adds either the amount before tax or the tax of the tax codes mapped to it, from sales (AR), purchases (AP) or both. Credit notes reduce it.
- **FORMULA** adds or subtracts other boxes, for example `+1 -4`.
- **Whole units** rounds that box half up to whole currency units, when the authority asks for it.

The engine (`/v1/tax/form`) computes every box in Decimal. It refuses a formula that loops or names a box not on the form, and lists any tax code with lines in the period that no box takes. A return cannot be filed with a form while any tax code is unmapped.

## Versions

`tax_forms` holds one row per version: code, version, jurisdiction, tax type, `effective_from`, `effective_to`, status (DRAFT, PUBLISHED, RETIRED) and `source_note`.

- Only a draft can change. Triggers refuse changes to a published version's boxes, formulas and identity.
- A new version must start after the one before; publishing it ends the earlier one the day before.
- The version used is the one in force on the return's last day, so earlier periods keep their version.
- Retiring a version keeps it in force for the dates it covered.
- An organisation's mapping is kept by form code and box code, so it carries to a new version that keeps its box codes.

A filed return records the form version (`tax_returns.form_id`) and the box values in its detail.

## API

- Operator: `GET/POST /api/platform/tax-forms`, `GET/PUT/DELETE /api/platform/tax-forms/:id`, `POST /api/platform/tax-forms/:id/publish`, `POST /api/platform/tax-forms/:id/retire`
- Organisation: `GET /api/tax/forms?entityId&on`, `PUT /api/tax/forms/:code/mapping`, `GET /api/tax/forms/:code/preview?entityId&to`, `POST /api/tax/returns` with `formCode`

## Not built

- Submitting a form to an authority's electronic filing service (each needs its own credentials and certification).
- Boxes that need data other than tax lines, such as counts or values from outside the ledger.

## Tests

`apps/api/test/modules/tax-forms.test.ts` covers drafting, the engine check on publishing, immutability, versions by date, organisation visibility and retirement. In `apps/api/test/e2e.test.ts`, the tax return test maps tax codes, previews the form and files with it; the box values must equal the return's own output tax, input tax and net. The engine is covered by `services/calc/tests/test_tax_forms.py`.
