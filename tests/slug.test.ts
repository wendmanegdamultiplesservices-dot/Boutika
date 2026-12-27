import { describe, expect, it } from "vitest";

import { ensureUniqueSlug, slugify } from "@/lib/slug";

describe("slugify", () => {
  it("retire les accents et la casse", () => {
    expect(slugify("Chez Aminata")).toBe("chez-aminata");
    expect(slugify("Élégance Ouagadougou")).toBe("elegance-ouagadougou");
  });

  it("remplace les caractères spéciaux par des tirets", () => {
    expect(slugify("Mode & Beauté // 2026")).toBe("mode-beaute-2026");
  });

  it("supprime les tirets en début et fin", () => {
    expect(slugify("  --Chaussures--  ")).toBe("chaussures");
  });

  it("ne produit jamais de slug vide", () => {
    expect(slugify("   ")).toBe("boutique");
    expect(slugify("!!!")).toBe("boutique");
  });

  it("protège les mots réservés utilisés par les routes", () => {
    expect(slugify("dashboard")).toBe("dashboard-boutique");
    expect(slugify("API")).toBe("api-boutique");
    expect(slugify("boutique")).toBe("boutique-boutique");
  });

  it("respecte la longueur maximale", () => {
    const slug = slugify("a".repeat(120));
    expect(slug.length).toBeLessThanOrEqual(40);
  });
});

describe("ensureUniqueSlug", () => {
  it("garde le slug de base s'il est libre", async () => {
    const taken = new Set<string>();
    await expect(ensureUniqueSlug("Ma Boutique", async (c) => taken.has(c))).resolves.toBe(
      "ma-boutique",
    );
  });

  it("suffixe -2, -3… quand le slug est déjà pris", async () => {
    const taken = new Set(["ma-boutique", "ma-boutique-2"]);
    await expect(ensureUniqueSlug("Ma Boutique", async (c) => taken.has(c))).resolves.toBe(
      "ma-boutique-3",
    );
  });

  it("gère un grand nombre de collisions sans dépasser 40 caractères", async () => {
    const taken = new Set(Array.from({ length: 50 }, (_, i) => (i === 0 ? "x" : `x-${i + 1}`)));
    const slug = await ensureUniqueSlug("x", async (c) => taken.has(c));
    expect(taken.has(slug)).toBe(false);
    expect(slug.length).toBeLessThanOrEqual(40);
  });
});
