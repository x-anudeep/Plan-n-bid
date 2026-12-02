// Entry point. DATABASE_URL=postgres://… for Postgres, or pglite:<dir> for an in-process DB.
import './env.js';
import { loadConfig } from './config.js';
import { createPgDb } from './db/index.js';
import { createPgliteDb } from './db/pglite.js';
import { buildApp } from './server.js';

const config = loadConfig();
const db = config.databaseUrl.startsWith('pglite:')
  ? await createPgliteDb({ dataDir: config.databaseUrl.slice('pglite:'.length), migrate: true })
  : createPgDb(config.databaseUrl);
const app = await buildApp({ db });

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: '0.0.0.0' });
