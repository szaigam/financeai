import { createPool, type Pool, type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { config } from '../config.js';

export type Row = Record<string, any>;

export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs a write and returns the number of affected rows. */
  run(sql: string, params?: unknown[]): Promise<number>;
}

export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const DB = Symbol('DB');

// XAMPP and some managed servers default to a non-strict mode that silently truncates values,
// which a ledger cannot tolerate, so every connection sets its own.
const SESSION = `SET SESSION sql_mode = 'STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO', time_zone = '+00:00'`;

function wrap(conn: Pool | PoolConnection): Queryable {
  return {
    async query<T extends Row>(sql: string, params: unknown[] = []) {
      const [rows] = await conn.query(sql, params);
      return rows as T[];
    },
    async run(sql: string, params: unknown[] = []) {
      const [result] = await conn.query(sql, params);
      return (result as ResultSetHeader).affectedRows;
    },
  };
}

export function openDb(url: string = config.mysqlUrl): Db {
  // DECIMAL stays a string and DATE stays YYYY-MM-DD, so no value passes through a JS number or Date.
  // Keep-alive and an idle timeout let the pool notice connections a database restart has closed, instead of handing
  // a dead one to the next request.
  const pool = createPool({
    uri: url, dateStrings: true, timezone: 'Z', decimalNumbers: false, connectionLimit: 20,
    enableKeepAlive: true, keepAliveInitialDelay: 10_000, maxIdle: 10, idleTimeout: 60_000,
  });
  // The session settings run on every new connection. A failure is reported, never left as an unhandled 'error'
  // event that would end the process.
  pool.pool.on('connection', (conn: any) => {
    conn.on('error', (e: any) => console.error('Database connection error', e?.code ?? e?.message));
    conn.query(SESSION, (e: any) => { if (e) console.error('Database session settings failed', e.code ?? e.message); });
  });
  return {
    ...wrap(pool),
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn(wrap(conn));
        await conn.commit();
        return result;
      } catch (error) {
        // A connection the database dropped cannot roll back; the transaction is already gone with it.
        await conn.rollback().catch(() => undefined);
        throw error;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

export const timestamp = () => new Date().toISOString().slice(0, 23).replace('T', ' ');

export async function getSetting(db: Queryable, key: string): Promise<number> {
  const [row] = await db.query('SELECT value FROM platform_settings WHERE setting_key = ?', [key]);
  if (!row) throw new Error(`Missing platform setting ${key}`);
  return Number(row.value);
}
