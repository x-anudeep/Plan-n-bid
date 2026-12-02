// Database access. One small interface (`Db`) over a pg Pool or in-process PGlite,
// so services and tests run the same SQL against either.
import pg from 'pg';
import type { ScriptRunner } from './migrations.js';

export type Row = Record<string, unknown>;

/** Anything that can run a parameterised query: a pool, a client inside a transaction, or PGlite. */
export interface Queryable {
  query<R = Row>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

export type ClosableDb = Db & ScriptRunner & { close(): Promise<void> };

export function createPgDb(connectionString: string): ClosableDb {
  const pool = new pg.Pool({ connectionString });

  async function transaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    transaction: (fn) => transaction((client) => fn({ query: (sql, params) => client.query(sql, params as unknown[]) as never })),
    execInTransaction: async (sql) => {
      await transaction((client) => client.query(sql));
    },
    close: () => pool.end(),
  };
}

/**
 * Runs `fn` in a transaction scoped to one tenant. Sets `app.tenant_id` for the
 * transaction (ready for row-level security). Queries inside must still filter by
 * tenant_id explicitly: that filter is the rule (README §5.1), RLS would be a second net.
 */
export function withTenant<T>(db: Db, tenantId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    return fn(tx);
  });
}
