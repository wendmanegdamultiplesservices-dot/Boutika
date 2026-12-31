import { randomUUID } from "node:crypto";

import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db, pool } from "@/db";
import { auditLogs, sessions, users } from "@/db/schema";
import { getShopForUser, loginUser, registerUser } from "@/server/auth";
import { findSession, hashSessionToken } from "@/server/session-store";

const suffix = randomUUID().slice(0, 8);
const createdEmails: string[] = [];

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${suffix}-${randomUUID().slice(0, 6)}@test.local`;
  createdEmails.push(email);
  return email;
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.entityId, createdEmails));
  }
  await db.delete(auditLogs).where(like(auditLogs.ip, `%${suffix}%`));
  await db.delete(auditLogs).where(eq(auditLogs.entityId, "inconnu@test.local"));
  for (const email of createdEmails) {
    await db.delete(users).where(eq(users.email, email));
  }
  // Nettoyage de sécurité si un email a été normalisé différemment.
  await db.delete(users).where(like(users.email, `%${suffix}%`));
  await pool.end();
});

describe("inscription", () => {
  it("crée l'utilisateur, sa boutique et une session", async () => {
    const email = uniqueEmail("register");
    const result = await registerUser(
      { name: "Aminata", email, password: "Boutika2026", shopName: "Chez Aminata" },
      { ip: "127.0.0.1" },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.user.email).toBe(email);
    expect(result.user.role).toBe("MERCHANT");
    expect(result.user.mustChangePassword).toBe(false);
    expect(result.user.passwordHash).not.toContain("Boutika2026");
    expect(result.shop.slug).toBe("chez-aminata");
    expect(result.shop.ownerId).toBe(result.user.id);

    // La session existe en base, et seul son HMAC y figure.
    const tokenHash = hashSessionToken(result.token);
    const rows = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash));
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(result.token);

    // Le jeton permet de retrouver la session.
    const found = await findSession(result.token);
    expect(found?.user.id).toBe(result.user.id);
  });

  it("refuse un email déjà utilisé, même avec une casse différente", async () => {
    const email = uniqueEmail("duplicate");
    const first = await registerUser({
      name: "A",
      email,
      password: "Boutika2026",
      shopName: "Boutique A",
    });
    expect(first.ok).toBe(true);

    const second = await registerUser({
      name: "B",
      email: email.toUpperCase(),
      password: "Boutika2027",
      shopName: "Boutique B",
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toBe("EMAIL_TAKEN");
  });

  it("attribue des slugs différents à deux boutiques homonymes", async () => {
    const first = await registerUser({
      name: "A",
      email: uniqueEmail("slug1"),
      password: "Boutika2026",
      shopName: "Même Nom",
    });
    const second = await registerUser({
      name: "B",
      email: uniqueEmail("slug2"),
      password: "Boutika2026",
      shopName: "Même Nom",
    });

    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.shop.slug).not.toBe(second.shop.slug);
      expect(second.shop.slug).toBe("meme-nom-2");
    }
  });
});

describe("connexion", () => {
  it("accepte le bon mot de passe et crée une nouvelle session", async () => {
    const email = uniqueEmail("login-ok");
    const registered = await registerUser({
      name: "Aminata",
      email,
      password: "Boutika2026",
      shopName: "Connexion OK",
    });
    expect(registered.ok).toBe(true);

    const login = await loginUser({ email, password: "Boutika2026" }, { ip: "10.0.0.1" });
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    const session = await findSession(login.token);
    expect(session?.user.email).toBe(email);
    const shop = await getShopForUser(login.user.id);
    expect(shop).not.toBeNull();
  });

  it("refuse un mauvais mot de passe sans révéler si l'email existe", async () => {
    const email = uniqueEmail("login-bad");
    await registerUser({ name: "A", email, password: "Boutika2026", shopName: "Login KO" });

    const wrongPassword = await loginUser({ email, password: "Mauvais2026" });
    const unknownEmail = await loginUser({ email: "inconnu@test.local", password: "Boutika2026" });

    expect(wrongPassword.ok).toBe(false);
    expect(unknownEmail.ok).toBe(false);
    if (!wrongPassword.ok && !unknownEmail.ok) {
      expect(wrongPassword.error).toBe("INVALID_CREDENTIALS");
      expect(unknownEmail.error).toBe("INVALID_CREDENTIALS");
    }
  });

  it("bloque après trop de tentatives échouées (limitation persistée en base)", async () => {
    const email = uniqueEmail("bruteforce");
    await registerUser({ name: "A", email, password: "Boutika2026", shopName: "Bruteforce" });

    // IP unique par exécution : sinon les exécutions répétées du test satureraient
    // la limite par IP et masqueraient celle par email.
    const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}-${suffix}`;

    const attempts = [];
    for (let i = 0; i < 9; i += 1) {
      attempts.push(await loginUser({ email, password: `Faux${i}2026` }, { ip: testIp }));
    }

    const blocked = attempts.filter((a) => !a.ok && a.error === "TOO_MANY_ATTEMPTS");
    expect(blocked.length).toBeGreaterThan(0);

    // Même le bon mot de passe est refusé pendant le blocage.
    const valid = await loginUser({ email, password: "Boutika2026" });
    expect(valid.ok).toBe(false);
    if (!valid.ok) expect(valid.error).toBe("TOO_MANY_ATTEMPTS");
  });
});

describe("sessions", () => {
  it("un jeton inventé ne donne aucune session", async () => {
    await expect(findSession("jeton-invente-de-plus-de-20-caracteres")).resolves.toBeNull();
    await expect(findSession(undefined)).resolves.toBeNull();
    await expect(findSession("")).resolves.toBeNull();
  });
});
