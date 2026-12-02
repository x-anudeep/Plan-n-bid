// CLI: `npm run db:migrate` applies pending migrations; `npm run db:seed` migrates,
// then loads seed.sql + demo.sql (both idempotent). `--no-demo` loads the fixture only.
import '../env.js';
import { loadConfig } from '../config.js';
import { createPgDb } from './index.js';
import { createPgliteDb } from './pglite.js';
import { runMigrations, runSeed } from './migrations.js';

const { databaseUrl } = loadConfig();
const seed = process.argv.includes('--seed');
const demo = !process.argv.includes('--no-demo');

const db = databaseUrl.startsWith('pglite:') ? await createPgliteDb({ dataDir: databaseUrl.slice('pglite:'.length) }) : createPgDb(databaseUrl);
try {
  const applied = await runMigrations(db);
  console.log(applied.length ? `applied: ${applied.join(', ')}` : 'migrations: up to date');
  if (seed) {
    await runSeed(db, { demo });
    console.log(`seeded${demo ? ' (with demo data)' : ''}`);
  }
} finally {
  await db.close();
}
