// STAND-IN: apply db/migrations (and db/seed with --seed). Fresh databases only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { DB_DIR, createPgliteDb, migrationFiles } from './pglite.js';

const url = process.env.DATABASE_URL ?? 'pglite:.data/pglite';
const seed = process.argv.includes('--seed');

if (url.startsWith('pglite:')) {
  const db = await createPgliteDb({ dataDir: url.slice(7), migrate: true, seed });
  await db.close();
} else {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  for (const f of migrationFiles()) await client.query(readFileSync(f, 'utf8'));
  if (seed) await client.query(readFileSync(join(DB_DIR, 'seed', 'seed.sql'), 'utf8'));
  await client.end();
}
console.log(`migrated${seed ? ' + seeded' : ''}: ${url}`);
