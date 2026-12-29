import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

interface QueryResultRow {
  [column: string]: unknown;
}

/**
 * Builds pool config from the DATABASE_URL connection string.
 * Neon requires TLS: `?sslmode=require` (or any *.neon.tech host) enables SSL.
 * `verify-full` / `verify-ca` keep certificate verification enabled.
 */
function buildPoolConfig(databaseUrl: string): pg.PoolConfig {
  const config: pg.PoolConfig = {
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
  };

  try {
    const url = new URL(databaseUrl);
    const sslmode = url.searchParams.get('sslmode');
    const isNeon = url.hostname.endsWith('.neon.tech');

    if (sslmode === 'disable') {
      config.ssl = false;
    } else if (sslmode === 'verify-full' || sslmode === 'verify-ca') {
      config.ssl = {};
    } else if (sslmode === 'require' || isNeon) {
      config.ssl = { rejectUnauthorized: false };
    }
  } catch {
    // Let pg parse malformed URLs and surface its own error.
  }

  return config;
}

class SweetyDatabase {
  private pool: pg.Pool | null = null;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;

    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error(
        'DATABASE_URL is not set. Add your Neon PostgreSQL connection string to .env, e.g. DATABASE_URL=postgresql://user:pass@ep-xxx.aws.neon.tech/neondb?sslmode=require'
      );
    }
    if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
      throw new Error(
        'DATABASE_URL must be a postgresql:// connection string (copy it from the Neon console).'
      );
    }

    const pool = new Pool(buildPoolConfig(databaseUrl));
    pool.on('error', (poolErr) => {
      console.error('PostgreSQL pool error:', poolErr.message);
    });

    // Apply the canonical schema (idempotent) on every start.
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'db/schema.sql'),
      'utf-8'
    );
    await pool.query(schemaSql);

    this.pool = pool;
    this.initialized = true;
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    await this.init();
    if (!this.pool) throw new Error('Database not initialized');
    const result = await this.pool.query(sql, params);
    return result.rows as T[];
  }

  async queryOne<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
    await this.init();
    if (!this.pool) throw new Error('Database not initialized');
    const result = await this.pool.query(sql, params);
    return { rowCount: result.rowCount ?? 0 };
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    this.initialized = false;
  }
}

export const db = new SweetyDatabase();
