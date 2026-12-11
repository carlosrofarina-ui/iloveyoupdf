import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

/** Accounts are optional: without DATABASE_URL the site works as before (no login, nothing stored). */
export const accountsEnabled = () => Boolean(process.env.DATABASE_URL);

const g = globalThis as unknown as { __ilypDb?: Db; __ilypSql?: ReturnType<typeof postgres> };

export function db(): Db {
  if (!g.__ilypDb) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL not set");
    g.__ilypSql = postgres(process.env.DATABASE_URL, { max: Number(process.env.DB_POOL ?? 5), idle_timeout: 30, onnotice: () => {} });
    g.__ilypDb = drizzle(g.__ilypSql, { schema });
  }
  return g.__ilypDb;
}

export async function closeDb() {
  await g.__ilypSql?.end();
  g.__ilypDb = undefined;
  g.__ilypSql = undefined;
}

/** Applies drizzle/ migrations (run once at server start, see src/instrumentation.ts). */
export async function migrateDb(folder = process.env.MIGRATIONS_DIR ?? "drizzle") {
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  await migrate(db(), { migrationsFolder: folder });
}

export { schema };
