import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { getEnv } from "@/lib/env";
import * as schema from "./schema";

/**
 * Pool Postgres unique (initialisé à la demande).
 * En développement, Next recharge les modules : on conserve le pool sur
 * `globalThis` pour ne pas épuiser les connexions de Neon.
 */
const globalForDb = globalThis as unknown as {
  __boutikaPool?: Pool;
  __boutikaDb?: NodePgDatabase<typeof schema>;
};

function resolveSslOption(connectionString: string) {
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") return undefined;
    if (sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca") {
      return { rejectUnauthorized: true };
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || !host.includes(".")) {
      return undefined;
    }
    return { rejectUnauthorized: true };
  } catch {
    return /localhost|127\.0\.0\.1/.test(connectionString)
      ? undefined
      : { rejectUnauthorized: true };
  }
}

export function getPool(): Pool {
  if (globalForDb.__boutikaPool) return globalForDb.__boutikaPool;

  const { DATABASE_URL } = getEnv();
  const created = new Pool({
    connectionString: DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: resolveSslOption(DATABASE_URL),
  });

  globalForDb.__boutikaPool = created;
  return created;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (globalForDb.__boutikaDb) return globalForDb.__boutikaDb;
  const created = drizzle(getPool(), { schema });
  globalForDb.__boutikaDb = created;
  return created;
}

export const pool: Pool = new Proxy({} as Pool, {
  get(_target, prop) {
    if (prop === "end" && !globalForDb.__boutikaPool) {
      return async () => undefined;
    }
    const activePool = getPool();
    const value = Reflect.get(activePool, prop, activePool);
    return typeof value === "function" ? value.bind(activePool) : value;
  },
});

export const db: NodePgDatabase<typeof schema> = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop) {
    const activeDb = getDb();
    const value = Reflect.get(activeDb, prop, activeDb);
    return typeof value === "function" ? value.bind(activeDb) : value;
  },
});

export { schema };
