/**
 * Seed minimal et idempotent : crée (ou met à jour) le compte administrateur.
 *
 * Aucune donnée de démonstration n'est insérée ici : les commandes, produits et
 * statistiques doivent toujours provenir de la base réelle, jamais de valeurs
 * simulées. Les données de démo feront l'objet d'un script séparé, clairement
 * identifié, avant la livraison.
 *
 * Usage : npm run db:seed
 * Variables : ADMIN_EMAIL, ADMIN_PASSWORD (jamais committées).
 */
import "dotenv/config";

import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";

import { db, pool } from "../src/db";
import { users } from "../src/db/schema";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "wendmanegdamultiplesservices@gmail.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_NAME = process.env.ADMIN_NAME ?? "Administrateur Boutika";

async function main() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
    throw new Error(
      "ADMIN_PASSWORD est requis (8 caractères minimum) et ne doit jamais être committé.",
    );
  }

  const email = ADMIN_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(users)
      .set({
        passwordHash,
        role: "ADMIN",
        mustChangePassword: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing[0].id));
    console.log(`Compte administrateur mis à jour : ${email}`);
  } else {
    await db.insert(users).values({
      email,
      passwordHash,
      name: ADMIN_NAME,
      role: "ADMIN",
      mustChangePassword: true,
    });
    console.log(`Compte administrateur créé : ${email}`);
  }

  console.log("Mot de passe temporaire : défini par ADMIN_PASSWORD (changement forcé au login).");
}

main()
  .catch((error) => {
    console.error("Seed échoué :", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
