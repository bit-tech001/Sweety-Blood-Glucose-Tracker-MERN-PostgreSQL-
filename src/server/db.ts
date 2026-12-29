import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const { Pool } = pg;

export type DbEngine = 'postgres' | 'sqlite';

interface QueryResultRow {
  [column: string]: unknown;
}

class SweetyDatabase {
  private pgPool: pg.Pool | null = null;
  private sqliteDb: DatabaseSync | null = null;
  private engine: DbEngine = 'sqlite';
  private initialized = false;

  getEngine(): DbEngine {
    return this.engine;
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    const databaseUrl = process.env.DATABASE_URL?.trim();
    const requirePostgres = process.env.REQUIRE_POSTGRES === 'true';

    if (databaseUrl) {
      let validPgUrl = false;
      try {
        const parsed = new URL(databaseUrl);
        validPgUrl =
          (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') &&
          Boolean(parsed.hostname);
      } catch {
        validPgUrl = false;
      }

      if (validPgUrl) {
        const pool = new Pool({
          connectionString: databaseUrl,
          connectionTimeoutMillis: 4000,
        });
        pool.on('error', (poolErr) => {
          console.error('PostgreSQL pool error:', poolErr.message);
        });

        try {
          const schemaSql = fs.readFileSync(
            path.resolve(process.cwd(), 'db/schema.sql'),
            'utf-8'
          );
          await pool.query(schemaSql);
          this.pgPool = pool;
          this.engine = 'postgres';
          this.initialized = true;
          return;
        } catch (pgErr) {
          await pool.end().catch(() => {});
          if (requirePostgres) {
            throw pgErr;
          }
          const msg = pgErr instanceof Error ? pgErr.message : String(pgErr);
          console.warn(
            `PostgreSQL connection failed (${msg}). Falling back to embedded SQLite at ./data/sweety.db.`
          );
        }
      } else {
        if (requirePostgres) {
          throw new Error('DATABASE_URL must be a valid postgresql:// connection string.');
        }
        console.warn(
          'DATABASE_URL is not a valid postgresql:// URL. Falling back to embedded SQLite at ./data/sweety.db.'
        );
      }
    }

    // Embedded persistent SQLite fallback when running without an external PostgreSQL server
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'sweety.db');
    this.sqliteDb = new DatabaseSync(dbPath);
    this.sqliteDb.exec('PRAGMA foreign_keys = ON;');
    this.sqliteDb.exec('PRAGMA journal_mode = WAL;');

    this.sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'patient' CHECK (role IN ('patient', 'doctor')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reading_date TEXT NOT NULL,
        slot TEXT NOT NULL CHECK (
          slot IN (
            'Morning (fasting)',
            'After breakfast',
            'After lunch',
            'After dinner'
          )
        ),
        value INTEGER NOT NULL CHECK (value BETWEEN 40 AND 600),
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, reading_date, slot)
      );

      CREATE INDEX IF NOT EXISTS idx_readings_user_date
        ON readings (user_id, reading_date DESC);

      CREATE TABLE IF NOT EXISTS doctor_patients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (doctor_id, patient_id),
        CHECK (doctor_id <> patient_id)
      );

      CREATE INDEX IF NOT EXISTS idx_doctor_patients_doctor
        ON doctor_patients (doctor_id);
    `);

    this.engine = 'sqlite';
    this.initialized = true;
  }

  /**
   * Converts PostgreSQL positional parameters ($1, $2, ...) to SQLite (?, ?, ...)
   * while preserving repeated parameter references in order.
   */
  private toSqliteQuery(
    sql: string,
    params: unknown[]
  ): { text: string; values: (string | number | null | bigint)[] } {
    const values: (string | number | null | bigint)[] = [];
    const text = sql.replace(/\$(\d+)/g, (_match, indexStr) => {
      const idx = Number(indexStr) - 1;
      const val = params[idx];
      if (val === undefined || val === null) {
        values.push(null);
      } else if (typeof val === 'boolean') {
        values.push(val ? 1 : 0);
      } else if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') {
        values.push(val);
      } else {
        values.push(String(val));
      }
      return '?';
    });
    return { text, values };
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    await this.init();
    if (this.engine === 'postgres' && this.pgPool) {
      const result = await this.pgPool.query(sql, params);
      return result.rows as T[];
    }
    if (!this.sqliteDb) throw new Error('Database not initialized');
    const { text, values } = this.toSqliteQuery(sql, params);
    const stmt = this.sqliteDb.prepare(text);
    const rows = stmt.all(...values) as T[];
    return rows;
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
    if (this.engine === 'postgres' && this.pgPool) {
      const result = await this.pgPool.query(sql, params);
      return { rowCount: result.rowCount ?? 0 };
    }
    if (!this.sqliteDb) throw new Error('Database not initialized');
    const { text, values } = this.toSqliteQuery(sql, params);
    const stmt = this.sqliteDb.prepare(text);
    const info = stmt.run(...values);
    return { rowCount: Number(info.changes ?? 0) };
  }

  async close(): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
    if (this.sqliteDb) {
      this.sqliteDb.close();
      this.sqliteDb = null;
    }
    this.initialized = false;
  }
}

export const db = new SweetyDatabase();
