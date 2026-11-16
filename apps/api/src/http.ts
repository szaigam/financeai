import { BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import type { Queryable } from './db/db.js';
import { audit } from './ledger/entities.js';
import type { Actor } from './auth/auth.js';
import { z } from 'zod';

/**
 * The update form of a create schema: every field optional, and defaults removed. zod's own .partial() keeps defaults,
 * so a field the request leaves out would arrive as its default and overwrite the stored value; here it arrives as
 * undefined, which update code reads as "keep". Typed like .partial(), which callers already expect.
 */
/**
 * An outside provider this feature depends on (bank feed, market data, tax authority, rate service) has no credentials
 * here. The caller is told so, with what to do instead, and nothing is simulated or written.
 */
export function providerNotConfigured(feature: string, alternative: string): never {
  throw new HttpException({ statusCode: 503, code: 'PROVIDER_NOT_CONFIGURED', message: `${feature} is not connected to a provider.`, alternative }, 503);
}

export function patchOf<S extends z.ZodObject>(schema: S): ReturnType<S['partial']> {
  const shape = Object.fromEntries(Object.entries(schema.shape).map(([key, field]) => {
    const inner = field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : (field as z.ZodType);
    return [key, inner.optional()];
  }));
  return z.object(shape) as unknown as ReturnType<S['partial']>;
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      message: 'The request is invalid.',
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return result.data;
}

/**
 * Deletes one tenant row, or explains why not. Anything still referenced is refused by the database's own foreign keys,
 * so a record in use can never disappear; the person is told to deactivate it instead.
 */
export async function removeRecord(db: { tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> }, actor: Actor, options: {
  table: string; id: string; label: string; subject: string; before?: string[]; where?: string;
}) {
  try {
    await db.tx(async (tx) => {
      for (const sql of options.before ?? []) await tx.run(sql, [options.id]);
      const removed = await tx.run(`DELETE FROM ${options.table} WHERE id = ? AND tenant_id = ? ${options.where ?? ''}`, [options.id, actor.tenantId]);
      if (!removed) throw new NotFoundException(`${options.label} not found.`);
      await audit(tx, actor, `${options.subject}.deleted`, options.subject, options.id);
    });
  } catch (error: any) {
    if (error?.code === 'ER_ROW_IS_REFERENCED_2' || error?.code === 'ER_ROW_IS_REFERENCED') {
      throw new ConflictException(`This ${options.label.toLowerCase()} is in use, so it cannot be deleted. Deactivate it instead.`);
    }
    throw error;
  }
  return { ok: true };
}
