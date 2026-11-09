import type { Db } from './db.js';

/** Every ISO 4217 currency and ISO 3166 region the runtime's ICU data knows. Existing rows belong to the Super Admin masters and stay as edited. */
export async function loadReferenceData(db: Db) {
  const currencyNames = new Intl.DisplayNames('en', { type: 'currency' });
  for (const code of Intl.supportedValuesOf('currency')) {
    const name = currencyNames.of(code) ?? code;
    const minorUnits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    await db.run(
      'INSERT IGNORE INTO currencies (code, name, minor_units) VALUES (?, ?, ?)',
      [code, name.slice(0, 64), minorUnits],
    );
  }

  const regionNames = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of letters) {
    for (const b of letters) {
      const code = a + b;
      const name = regionNames.of(code);
      if (!name) continue;
      await db.run('INSERT IGNORE INTO jurisdictions (code, name) VALUES (?, ?)', [code, name.slice(0, 96)]);
    }
  }
}
