// Test helpers: a fresh migrated + seeded PGlite DB and an app per test file.
// Ids match db/seed/seed.sql.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgliteDb } from '../db/pglite.js';
import { buildApp, type AppDeps } from '../server.js';

export const T1 = '00000000-0000-4000-a000-000000000001';
export const T2 = '00000000-0000-4000-a000-000000000002';
export const T3 = '00000000-0000-4000-a000-000000000003';
export const U = {
  admin: '00000000-0000-4000-b000-000000000001',
  newAdmin: '00000000-0000-4000-b000-000000000002',
  pm: '00000000-0000-4000-b000-000000000003',
  evan: '00000000-0000-4000-b000-000000000004',
  erin: '00000000-0000-4000-b000-000000000005',
  paul: '00000000-0000-4000-b000-000000000006',
  otherAdmin: '00000000-0000-4000-b000-000000000007',
  departed: '00000000-0000-4000-b000-000000000008',
  otherEstimator: '00000000-0000-4000-b000-000000000009',
} as const;
/** Seeded customer users. */
export const C = {
  casey: '00000000-0000-4000-c000-000000000001',
} as const;
export const P = {
  b2611: '00000000-0000-4000-e000-000000000001',
  otherTenant: '00000000-0000-4000-e000-000000000009',
} as const;

export async function setup(extra: Partial<AppDeps> = {}) {
  const db = await createPgliteDb({ migrate: true, seed: true });
  const uploadDir = mkdtempSync(join(tmpdir(), 'pnb-uploads-'));
  const app = await buildApp({
    db,
    uploadDir,
    ...extra,
    // Tests act as seeded users through the dev header; https-only cookies still apply.
    config: { nodeEnv: 'test', devAuth: true, appUrl: 'http://app.test', ...extra.config },
  });
  await app.ready();
  const as = (userId: string) => ({ 'x-dev-user-id': userId });
  return { app, db, uploadDir, as, close: async () => { await app.close(); await db.close(); } };
}
