import { z } from "zod";

/**
 * Validation centralisée des variables d'environnement.
 * Objectif : échouer au démarrage (pas en production, à la première requête)
 * si une variable critique manque ou est mal formée.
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
  APP_URL: z.string().url().default("http://localhost:3000"),
  /** Compte administrateur créé par le script de seed. */
  ADMIN_EMAIL: z.string().email().default("wendmanegdamultiplesservices@gmail.com"),
  ADMIN_PASSWORD: z.string().min(8, "ADMIN_PASSWORD doit contenir au moins 8 caractères").optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Configuration d'environnement invalide :\n${details}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === "production";
