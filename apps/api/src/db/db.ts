import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { Pool, types } from 'pg';

/** Anything that can run a query: the database itself or an open transaction. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs a script of several statements with no parameters (migrations). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs `fn` in one transaction; it rolls back if `fn` throws. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly kind: 'postgres' | 'pglite';
}

export const DB = Symbol('DB');

// Return bigint counts as numbers, like PGlite does. Safe for counts below 2^53.
types.setTypeParser(20, (v) => Number(v));

export class PgDb implements Db {
  readonly kind = 'postgres' as const;
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 10 });
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await fn({
        query: async <R>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as R[],
        exec: async (sql: string) => {
          await client.query(sql);
        },
      });
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}

/**
 * Real Postgres compiled to WebAssembly, running inside the Node process.
 * Used by the tests and by the zero-setup quick start. One connection only,
 * so it suits development and demos, not production traffic.
 */
export class PgliteDb implements Db {
  readonly kind = 'pglite' as const;
  private readonly pg: PGlite;

  constructor(dataDir?: string) {
    // PGlite makes its own folder but not the ones above it, so a fresh checkout
    // (no .data yet) would fail on first start without this.
    if (dataDir && !dataDir.includes('://')) mkdirSync(dirname(dataDir), { recursive: true });
    // PGlite ignores options when the first argument is undefined, so name memory:// explicitly.
    this.pg = new PGlite(dataDir ?? 'memory://');
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pg.query<T>(sql, params);
    return res.rows;
  }

  async exec(sql: string): Promise<void> {
    await this.pg.exec(sql);
  }

  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) =>
      fn({
        query: async <R>(sql: string, params: unknown[] = []) => (await tx.query<R>(sql, params)).rows,
        exec: async (sql: string) => {
          await tx.exec(sql);
        },
      }),
    );
  }

  async close() {
    await this.pg.close();
  }
}

export function createDb(databaseUrl?: string, pgliteDir?: string): Db {
  return databaseUrl ? new PgDb(databaseUrl) : new PgliteDb(pgliteDir);
}
