import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Type } from '@nestjs/common';
import type { Queryable } from './db/db.js';

/** A business module. Each lives in src/modules/<name>/index.ts and is found at start-up, so modules never edit shared files. */
export interface Plugin {
  name: string;
  controllers?: Type<unknown>[];
  providers?: Type<unknown>[];
  /** Runs when an organisation is created, with its accounts keyed by account code. */
  provision?(db: Queryable, tenantId: string, accounts: Record<string, string>): Promise<void>;
}

export const plugins: Plugin[] = [];

export async function loadPlugins(): Promise<Plugin[]> {
  if (plugins.length) return plugins;
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'modules');
  if (!existsSync(dir)) return plugins;
  for (const name of readdirSync(dir).sort()) {
    const entry = join(dir, name, 'index.js');
    if (!existsSync(entry)) continue;
    const loaded = await import(pathToFileURL(entry).href);
    plugins.push(loaded.default as Plugin);
  }
  return plugins;
}
