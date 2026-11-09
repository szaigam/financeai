/**
 * Re-seals every stored secret under the current DATA_ENCRYPTION_KEY: npm run keys:rotate
 *
 * To rotate: put the old key in DATA_ENCRYPTION_KEYS_PREVIOUS, the new one in DATA_ENCRYPTION_KEY, restart the API, run
 * this, then remove the old key. The first run after introducing DATA_ENCRYPTION_KEY also moves values off the key
 * derived from JWT_SECRET. Safe to repeat: values already under the current key are left alone. Everything is
 * re-sealed in one transaction, so a failure changes nothing.
 */
import 'reflect-metadata';
import { config } from '../../config.js';
import { openDb } from '../../db/db.js';
import { operatorAudit } from './billing-rules.js';
import { SEALED_COLUMNS, keyId, seal, sealedWithCurrentKey, unseal } from './crypto.js';

export async function rotateDataKey(db: ReturnType<typeof openDb>) {
  const counts: Record<string, number> = {};
  await db.tx(async (tx) => {
    for (const { table, key, column } of SEALED_COLUMNS) {
      const rows = await tx.query(`SELECT ${key} AS id, ${column} AS sealed FROM ${table} WHERE ${column} IS NOT NULL FOR UPDATE`);
      counts[table] = 0;
      for (const row of rows) {
        if (sealedWithCurrentKey(row.sealed)) continue;
        await tx.run(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`, [seal(unseal(row.sealed)), row.id]);
        counts[table] += 1;
      }
    }
    await operatorAudit(tx, { id: null, name: 'keys:rotate' }, 'data_key.rotated', 'data_key', keyId(config.dataKeys.current!), counts);
  });
  return counts;
}

if (process.argv[1]?.endsWith('rotate-data-key.js')) {
  if (!config.dataKeys.current) {
    console.error('Set DATA_ENCRYPTION_KEY first (openssl rand -hex 32).');
    process.exit(1);
  }
  const db = openDb();
  try {
    const counts = await rotateDataKey(db);
    console.log(`Re-sealed under key ${keyId(config.dataKeys.current)}: ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', ')}.`);
  } finally {
    await db.close();
  }
}
