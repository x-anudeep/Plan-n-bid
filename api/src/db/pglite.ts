// In-process Postgres (PGlite) for tests and for local dev without a Postgres server.
// Use DATABASE_URL=pglite:<dir> (or pglite:memory). Production uses real Postgres.
import { mkdirSync } from 'node:fs';
import type { ClosableDb } from './index.js';
import { runMigrations, runSeed } from './migrations.js';

export { DB_DIR, migrationFiles } from './migrations.js';

export async function createPgliteDb(
  opts: { dataDir?: string; migrate?: boolean; seed?: boolean; demo?: boolean } = {},
): Promise<ClosableDb> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm');
  const dataDir = opts.dataDir && opts.dataDir !== 'memory' ? opts.dataDir : undefined;
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  // PGlite.create (not `new PGlite`) is what loads extensions in this version.
  const pg = await PGlite.create({ ...(dataDir ? { dataDir } : {}), extensions: { pg_trgm } });
  const db: ClosableDb = {
    query: (sql, params) => pg.query(sql, params as unknown[]) as never,
    transaction: (fn) => pg.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params as unknown[]) as never })),
    execInTransaction: async (sql) => {
      await pg.transaction((tx) => tx.exec(sql));
    },
    close: () => pg.close(),
  };
  if (opts.migrate) await runMigrations(db);
  if (opts.seed) await runSeed(db, { demo: opts.demo });
  return db;
}
