// Entry point. DATABASE_URL=postgres://… for Postgres, or pglite:<dir> for an in-process DB.
import './env.js';
import { loadConfig } from './config.js';
import { createPgDb } from './db/index.js';
import { createPgliteDb } from './db/pglite.js';
import { runMigrations, runSeed } from './db/migrations.js';
import { buildApp } from './server.js';

const config = loadConfig();
const db = config.databaseUrl.startsWith('pglite:')
  ? await createPgliteDb({ dataDir: config.databaseUrl.slice('pglite:'.length) })
  : createPgDb(config.databaseUrl);

// MIGRATE_ON_START=1 (hosting) or a PGlite database: apply pending migrations at start.
if (process.env.MIGRATE_ON_START === '1' || config.databaseUrl.startsWith('pglite:')) await runMigrations(db);
// SEED_IF_EMPTY=1 (desktop app): load the seed + demo data on first launch only.
if (process.env.SEED_IF_EMPTY === '1') {
  const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM tenants`);
  if (Number(rows[0]!.n) === 0) await runSeed(db, { demo: true });
}
const app = await buildApp({ db });

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: config.host });
