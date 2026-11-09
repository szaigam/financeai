/**
 * Creates the first platform operator from OPERATOR_EMAIL, OPERATOR_NAME and OPERATOR_PASSWORD.
 * Run after migrating: node --env-file=../../.env dist/src/modules/platform/bootstrap-operator.js
 * Safe to repeat: an existing email is left alone. Prints the TOTP secret once, on creation only.
 */
import 'reflect-metadata';
import { openDb } from '../../db/db.js';
import { createOperator } from './operator.js';

const email = process.env.OPERATOR_EMAIL;
const password = process.env.OPERATOR_PASSWORD;
if (!email || !password) {
  console.error('Set OPERATOR_EMAIL and OPERATOR_PASSWORD. There is no default operator.');
  process.exit(1);
}
const db = openDb();
try {
  const [existing] = await db.query('SELECT id FROM platform_operators WHERE email = ?', [email.toLowerCase()]);
  if (existing) console.log(`Operator ${email} already exists. Nothing changed.`);
  else {
    const created = await createOperator(db, { email, name: process.env.OPERATOR_NAME ?? 'Platform operator', password });
    console.log(`Created operator ${email}. Add this key to an authenticator app now; it will not be shown again:\n${created.secret}\n${created.uri}`);
  }
} finally {
  await db.close();
}
