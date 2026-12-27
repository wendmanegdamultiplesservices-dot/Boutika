import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/lib/password";

describe("mots de passe", () => {
  it("ne stocke jamais le mot de passe en clair", async () => {
    const hash = await hashPassword("Boutika2026");
    expect(hash).not.toContain("Boutika2026");
    expect(hash.startsWith("$2")).toBe(true);
  });

  it("vérifie correctement le bon mot de passe", async () => {
    const hash = await hashPassword("Boutika2026");
    await expect(verifyPassword("Boutika2026", hash)).resolves.toBe(true);
  });

  it("refuse un mauvais mot de passe", async () => {
    const hash = await hashPassword("Boutika2026");
    await expect(verifyPassword("boutika2026", hash)).resolves.toBe(false);
    await expect(verifyPassword("", hash)).resolves.toBe(false);
  });

  it("produit deux hachages différents pour le même mot de passe (sel aléatoire)", async () => {
    const [a, b] = await Promise.all([hashPassword("Boutika2026"), hashPassword("Boutika2026")]);
    expect(a).not.toBe(b);
  });

  it("refuse les mots de passe de plus de 72 octets (limite bcrypt)", async () => {
    await expect(hashPassword("a".repeat(73))).rejects.toThrow();
    const hash = await hashPassword("Boutika2026");
    await expect(verifyPassword("a".repeat(73), hash)).resolves.toBe(false);
  });

  it("ne plante pas sur un hash corrompu", async () => {
    await expect(verifyPassword("Boutika2026", "hash-invalide")).resolves.toBe(false);
  });
});
