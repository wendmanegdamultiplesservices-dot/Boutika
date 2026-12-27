import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { env } from "@/lib/env";
import * as schema from "./schema";

/**
 * Pool Postgres unique.
 * En développement, Next recharge les modules : on conserve le pool sur
 * `globalThis` pour ne pas épuiser les connexions de Neon.
 */
const globalForDb = globalThis as unknown as { __boutikaPool?: Pool };

const pool =
  globalForDb.__boutikaPool ??
  new Pool({
    connectionString: env.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Neon exige TLS ; en local (127.0.0.1) le socket n'est pas chiffré.
    ssl: /localhost|127\.0\.0\.1/.test(env.DATABASE_URL) ? undefined : { rejectUnauthorized: true },
  });

if (env.NODE_ENV !== "production") {
  globalForDb.__boutikaPool = pool;
}

export const db = drizzle(pool, { schema });
export { pool, schema };
