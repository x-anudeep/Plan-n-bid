// STAND-IN (dev/test only): in-process Postgres via PGlite, so tests and local dev need no Postgres server.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './index.js';

const here = dirname(fileURLToPath(import.meta.url));
export const DB_DIR = resolve(here, '../../../db');

export function migrationFiles(): string[] {
  const dir = join(DB_DIR, 'migrations');
  return readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .map((f) => join(dir, f));
}

export async function createPgliteDb(opts: { dataDir?: string; migrate?: boolean; seed?: boolean } = {}): Promise<Db & { close(): Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (opts.dataDir) mkdirSync(opts.dataDir, { recursive: true });
  const pg = new PGlite(opts.dataDir);
  await pg.waitReady;
  if (opts.migrate) {
    for (const f of migrationFiles()) await pg.exec(readFileSync(f, 'utf8'));
  }
  if (opts.seed) await pg.exec(readFileSync(join(DB_DIR, 'seed', 'seed.sql'), 'utf8'));
  return {
    query: (sql, params) => pg.query(sql, params as unknown[]) as never,
    transaction: (fn) => pg.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params as unknown[]) as never })),
    close: () => pg.close(),
  };
}
