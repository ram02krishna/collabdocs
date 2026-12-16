import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import * as schema from './schema.js';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbClient {
  db: Database;
  sql: Sql;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
}

export function createDb(url: string, options?: { max?: number }): DbClient {
  const sql = postgres(url, {
    max: options?.max ?? 10,
    onnotice: () => {
      // Suppress noisy Postgres NOTICE logs (e.g., IF NOT EXISTS).
    },
  });
  const db = drizzle(sql, { schema });
  return {
    db,
    sql,
    ping: async () => {
      await sql`SELECT 1`;
      return true;
    },
    close: async () => {
      await sql.end({ timeout: 5 });
    },
  };
}
