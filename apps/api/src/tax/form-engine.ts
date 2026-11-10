import { UnprocessableEntityException } from '@nestjs/common';
import type { CalcClient } from '../calc.js';
import type { Queryable } from '../db/db.js';

// Kept free of the tax service so tax.ts and forms.ts can both use it without importing each other.

/** A form version with its boxes in order, each formula box carrying its terms. */
export async function loadForm(db: Queryable, formId: string) {
  const form: any = (await db.query('SELECT * FROM tax_forms WHERE id = ?', [formId]))[0];
  if (!form) return null;
  const [boxes, terms] = await Promise.all([
    db.query('SELECT box_code, label, kind, measure, ledger, whole_units, sort_order FROM tax_form_boxes WHERE form_id = ? ORDER BY sort_order, box_code', [formId]),
    db.query('SELECT box_code, term_box_code, sign FROM tax_form_box_terms WHERE form_id = ?', [formId]),
  ]);
  return {
    ...form,
    boxes: boxes.map((b) => ({
      ...b, whole_units: Boolean(b.whole_units),
      terms: terms.filter((t) => t.box_code === b.box_code).map((t) => ({ box_code: t.term_box_code, sign: Number(t.sign) })),
    })),
  };
}

/** The published version of a form in force on a date, for a jurisdiction and tax type. */
export async function formInForce(db: Queryable, code: string, jurisdiction: string, taxType: string, on: string) {
  const [row] = await db.query(
    `SELECT id FROM tax_forms WHERE code = ? AND jurisdiction_code = ? AND tax_type = ? AND status IN ('PUBLISHED','RETIRED')
       AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
     ORDER BY version DESC LIMIT 1`, [code, jurisdiction, taxType, on, on],
  );
  return row ? loadForm(db, row.id) : null;
}

/** Box values for a form from the period's grouped tax lines, by the organisation's mapping of its tax codes. */
export async function fillForm(
  db: Queryable, calc: CalcClient, tenantId: string, entity: any, formCode: string, taxType: string, on: string,
  rows: any[],
) {
  const form = await formInForce(db, formCode, entity.jurisdiction_code, taxType, on);
  if (!form) throw new UnprocessableEntityException(`No published ${formCode} form is in force on ${on} for this company's jurisdiction and ${taxType}.`);
  const mapping = await db.query(
    `SELECT m.box_code, c.code FROM tax_form_mappings m JOIN tax_codes c ON c.id = m.tax_code_id WHERE m.tenant_id = ? AND m.form_code = ?`,
    [tenantId, formCode],
  );
  const result = await calc.call('/v1/tax/form', {
    boxes: form.boxes.map((b: any) => ({
      box_code: b.box_code, label: b.label, kind: b.kind, measure: b.measure, ledger: b.ledger, whole_units: b.whole_units, terms: b.terms,
      tax_codes: mapping.filter((m) => m.box_code === b.box_code).map((m) => m.code),
    })),
    lines: rows.map((r) => ({ tax_code: r.tax_code, ledger: r.ledger, direction: Number(r.direction), taxable: String(r.taxable), tax: String(r.tax) })),
  });
  return { form: { id: form.id, code: form.code, version: form.version, name: form.name, authority: form.authority, source_note: form.source_note }, ...result };
}
