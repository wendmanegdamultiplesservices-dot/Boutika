/**
 * Charge .env (DATABASE_URL, SESSION_SECRET) avant l'exécution des tests.
 * En CI, ces variables viennent de l'environnement du job.
 */
import "dotenv/config";

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
}
