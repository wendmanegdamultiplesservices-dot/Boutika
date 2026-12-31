import { z } from "zod";

/**
 * Validation centralisée des variables d'environnement.
 *
 * Validation paresseuse : l'import du module pendant `next build` (ou dans un
 * test unitaire pur qui n'accède pas à la base) ne plante plus, tandis que
 * l'accès effectif à une variable critique manquante ou invalide à l'exécution
 * lève immédiatement une erreur explicite.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL est requis (Postgres / Neon)")
    .refine(
      (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
      "DATABASE_URL doit être une URL Postgres",
    ),
  /** Secret utilisé pour HMAC-SHA256 des jetons de session (32+ caractères). */
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET doit contenir au moins 32 caractères"),
  /** URL publique utilisée pour construire les liens de boutique. */
  APP_URL: z
    .string()
    .trim()
    .default("http://localhost:3000")
    .transform((value) => (value ? value.replace(/\/+$/, "") : "http://localhost:3000"))
    .refine((value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    }, "APP_URL doit être une URL valide"),
  /** Compte administrateur créé par le script de seed. */
  ADMIN_EMAIL: z.string().email().default("wendmanegdamultiplesservices@gmail.com"),
  ADMIN_PASSWORD: z.string().min(8, "ADMIN_PASSWORD doit contenir au moins 8 caractères").optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function getEnv(): AppEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Configuration d'environnement invalide :\n${details}`);
  }
  return parsed.data;
}

export function getAppUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (!raw) return "http://localhost:3000";
  try {
    return new URL(raw).toString().replace(/\/+$/, "");
  } catch {
    return "http://localhost:3000";
  }
}

export const env: AppEnv = new Proxy({} as AppEnv, {
  get(_target, prop) {
    if (prop === "NODE_ENV") {
      const nodeEnv = process.env.NODE_ENV;
      return nodeEnv === "production" || nodeEnv === "test" ? nodeEnv : "development";
    }
    if (prop === "APP_URL") {
      return getAppUrl();
    }
    return getEnv()[prop as keyof AppEnv];
  },
});

export const isProduction = process.env.NODE_ENV === "production";
