// Migration and seed runner shared by the CLI (`npm run db:migrate`, `db:seed`) and the
// in-process PGlite database used by tests. Applies db/migrations/NNNN_*.sql in order,
// each in its own transaction, and records it in schema_migrations so a re-run only
// applies new files. A merged migration is never edited: add a new numbered file.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Repo-level /db folder (works from src/ with tsx and from dist/ after build). */
export const DB_DIR = resolve(here, '../../../db');

export function migrationFiles(dir = join(DB_DIR, 'migrations')): string[] {
  return readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .map((f) => join(dir, f));
}

/** Seed files: seed.sql is the shared fixture; demo.sql adds demo data on top. */
export function seedFiles(opts: { demo?: boolean } = {}): string[] {
  const files = [join(DB_DIR, 'seed', 'seed.sql')];
  if (opts.demo) files.push(join(DB_DIR, 'seed', 'demo.sql'));
  return files;
}

/** What the runner needs: run a multi-statement script in one transaction, and run a query. */
export interface ScriptRunner {
  execInTransaction(sql: string): Promise<void>;
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

const name = (file: string) => file.split(/[\\/]/).pop()!;

/** Applies pending migrations. Returns the file names applied in this run. */
export async function runMigrations(db: ScriptRunner, files = migrationFiles()): Promise<string[]> {
  await db.execInTransaction(
    `CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  );
  const done = new Set((await db.query<{ name: string }>(`SELECT name FROM schema_migrations`)).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const file of files) {
    const n = name(file);
    if (done.has(n)) continue;
    const sql = readFileSync(file, 'utf8');
    // The file name is ours (matched by the regex above), never user input.
    await db.execInTransaction(`${sql}\n;INSERT INTO schema_migrations (name) VALUES ('${n.replace(/'/g, "''")}');`);
    applied.push(n);
  }
  return applied;
}

/** Runs the seed files. They are idempotent, so running twice adds nothing. */
export async function runSeed(db: ScriptRunner, opts: { demo?: boolean } = {}): Promise<void> {
  for (const file of seedFiles(opts)) await db.execInTransaction(readFileSync(file, 'utf8'));
}
