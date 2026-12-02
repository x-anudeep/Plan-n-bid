// STAND-IN entry point. DATABASE_URL=postgres://… for Postgres, or pglite:<dir> for an in-process DB.
import { createPgDb } from './db/index.js';
import { createPgliteDb } from './db/pglite.js';
import { buildApp } from './server.js';

const url = process.env.DATABASE_URL ?? 'pglite:.data/pglite';
const db = url.startsWith('pglite:') ? await createPgliteDb({ dataDir: url.slice('pglite:'.length) }) : createPgDb(url);
const app = await buildApp({ db });
await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
