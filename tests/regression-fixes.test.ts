import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, pool } from "@/db";
import { products, shops, users } from "@/db/schema";
import { escapeCsvCell } from "@/lib/csv";
import { detectImageMime } from "@/lib/media-validation";
import { normalizePhone, productSchema, shopSettingsSchema } from "@/lib/validation";
import { getServableMedia } from "@/server/media";
import { getShopStats } from "@/server/stats";

describe("correctifs unitaires du diagnostic", () => {
  it("rejette un fichier RIFF/WAVE déguisé en WebP", () => {
    const fakeWave = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "binary");
    expect(detectImageMime(fakeWave)).toBeNull();
  });

  it("normalise le préfixe 00 pour tous les pays d'Afrique de l'Ouest", () => {
    expect(normalizePhone("0022670123456")).toBe("+22670123456");
    expect(normalizePhone("002250701020304")).toBe("+2250701020304");
    expect(normalizePhone("00221771234567")).toBe("+221771234567");
    expect(normalizePhone("70 12 34 56")).toBe("+22670123456");
  });

  it("refuse un numéro WhatsApp invalide dans shopSettingsSchema au lieu de l'effacer", () => {
    const invalid = shopSettingsSchema.safeParse({
      name: "Ma Boutique",
      whatsapp: "123",
    });
    expect(invalid.success).toBe(false);

    const validEmpty = shopSettingsSchema.safeParse({
      name: "Ma Boutique",
      whatsapp: "",
    });
    expect(validEmpty.success).toBe(true);
    if (validEmpty.success) expect(validEmpty.data.whatsapp).toBeUndefined();
  });

  it("refuse compareAtPrice=0 dans productSchema (évite l'erreur CHECK SQL 500)", () => {
    const res = productSchema.safeParse({
      name: "Robe Wax",
      price: "15000",
      compareAtPrice: "0",
      stock: "5",
      isActive: "on",
    });
    expect(res.success).toBe(false);
  });

  it("neutralise les formules CSV +/- suivies de chiffres tout en préservant les numéros", () => {
    expect(escapeCsvCell("+22670123456")).toBe("+22670123456");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("+1+cmd|'/C calc'!A0")).toBe("'+1+cmd|'/C calc'!A0");
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
  });
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("correctifs base de données (media UUID + ruptures > 20)", () => {
  const suffix = randomUUID().slice(0, 8);
  let userId: string;
  let shopId: string;

  beforeAll(async () => {
    const [user] = await db
      .insert(users)
      .values({ email: `reg-${suffix}@test.local`, passwordHash: "x", name: "Reg" })
      .returning();
    userId = user.id;

    const [shop] = await db
      .insert(shops)
      .values({ ownerId: userId, name: "Boutique Reg", slug: `reg-${suffix}` })
      .returning();
    shopId = shop.id;

    // 23 produits actifs en rupture de stock (> limite 20)
    await db.insert(products).values(
      Array.from({ length: 23 }, (_, idx) => ({
        shopId,
        name: `Produit rupture ${idx + 1}`,
        slug: `produit-rupture-${idx + 1}`,
        price: 5_000,
        stock: 0,
        isActive: true,
      })),
    );
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, userId));
    await pool.end();
  });

  it("renvoie null sur getServableMedia avec un ID non-UUID sans erreur SQL", async () => {
    await expect(getServableMedia("pas-un-uuid")).resolves.toBeNull();
    await expect(getServableMedia("")).resolves.toBeNull();
  });

  it("compte exactement les produits en rupture même au-delà de 20", async () => {
    const stats = await getShopStats(shopId);
    expect(stats.activeProducts).toBe(23);
    expect(stats.outOfStockCount).toBe(23);
    expect(stats.lowStock).toHaveLength(5);
  });
});
