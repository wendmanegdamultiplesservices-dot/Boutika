import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, pool } from "@/db";
import { products, shops, users } from "@/db/schema";
import { getProductForShop, listProductsForShop } from "@/server/repositories/products";

/**
 * Preuve automatisée de l'isolation multi-tenant.
 * Deux commerçants, deux boutiques, un produit : B ne doit jamais voir le
 * produit de A, même en connaissant son UUID exact.
 */
const suffix = randomUUID().slice(0, 8);

let userAId: string;
let userBId: string;
let shopAId: string;
let shopBId: string;
let productAId: string;

beforeAll(async () => {
  const [userA] = await db
    .insert(users)
    .values({ email: `isolation-a-${suffix}@test.local`, passwordHash: "x", name: "A" })
    .returning();
  const [userB] = await db
    .insert(users)
    .values({ email: `isolation-b-${suffix}@test.local`, passwordHash: "x", name: "B" })
    .returning();

  userAId = userA.id;
  userBId = userB.id;

  const [shopA] = await db
    .insert(shops)
    .values({ ownerId: userAId, name: "Boutique A", slug: `boutique-a-${suffix}` })
    .returning();
  const [shopB] = await db
    .insert(shops)
    .values({ ownerId: userBId, name: "Boutique B", slug: `boutique-b-${suffix}` })
    .returning();

  shopAId = shopA.id;
  shopBId = shopB.id;

  const [productA] = await db
    .insert(products)
    .values({
      shopId: shopAId,
      name: "Sac en cuir",
      slug: "sac-en-cuir",
      price: 15_000,
      stock: 3,
    })
    .returning();

  productAId = productA.id;
});

afterAll(async () => {
  await db.delete(users).where(eq(users.id, userAId));
  await db.delete(users).where(eq(users.id, userBId));
  await pool.end();
});

describe("isolation multi-tenant", () => {
  it("le propriétaire retrouve son propre produit", async () => {
    const product = await getProductForShop(shopAId, productAId);
    expect(product?.id).toBe(productAId);
  });

  it("une autre boutique ne peut PAS lire le produit, même avec son UUID", async () => {
    const product = await getProductForShop(shopBId, productAId);
    expect(product).toBeNull();
  });

  it("la liste des produits d'une autre boutique est vide", async () => {
    const list = await listProductsForShop(shopBId);
    expect(list).toEqual([]);
  });

  it("la liste du propriétaire contient bien son produit", async () => {
    const list = await listProductsForShop(shopAId);
    expect(list.map((p) => p.id)).toContain(productAId);
  });

  it("la base refuse un prix négatif (contrainte CHECK, pas seulement du code)", async () => {
    await expect(
      db.insert(products).values({
        shopId: shopAId,
        name: "Produit invalide",
        slug: "produit-invalide",
        price: -100,
        stock: 0,
      }),
    ).rejects.toThrow();
  });

  it("la base refuse un prix barré inférieur ou égal au prix", async () => {
    await expect(
      db.insert(products).values({
        shopId: shopAId,
        name: "Promo invalide",
        slug: "promo-invalide",
        price: 5_000,
        compareAtPrice: 4_000,
        stock: 1,
      }),
    ).rejects.toThrow();
  });

  it("un compte ne peut posséder qu'une seule boutique en V1", async () => {
    await expect(
      db.insert(shops).values({ ownerId: userAId, name: "Doublon", slug: `doublon-${suffix}` }),
    ).rejects.toThrow();
  });
});

describe("vitrine publique", () => {
  it("ne liste que les produits actifs de la boutique demandée", async () => {
    const { updateProduct } = await import("@/server/repositories/products");
    const { getPublicProduct, listPublicProducts } = await import("@/server/repositories/products");

    // Produit actif + produit masqué dans la boutique A.
    const [hidden] = await db
      .insert(products)
      .values({
        shopId: shopAId,
        name: "Produit caché",
        slug: "produit-cache",
        price: 2_000,
        stock: 1,
        isActive: false,
      })
      .returning();

    const visible = await listPublicProducts(shopAId);
    expect(visible.map((p) => p.id)).toContain(productAId);
    expect(visible.map((p) => p.id)).not.toContain(hidden.id);

    // Un produit masqué est introuvable publiquement, même avec le bon slug.
    const shopSlug = `boutique-a-${suffix}`;
    await expect(getPublicProduct(shopSlug, "produit-cache")).resolves.toBeNull();

    // Une fois activé, il devient visible.
    await updateProduct(shopAId, hidden.id, {
      name: "Produit caché",
      description: undefined,
      price: 2_000,
      compareAtPrice: undefined,
      costPrice: undefined,
      stock: 1,
      isActive: true,
    });
    await expect(getPublicProduct(shopSlug, "produit-cache")).resolves.not.toBeNull();
  });

  it("n'expose jamais les produits d'une autre boutique via le slug", async () => {
    const { getPublicProduct } = await import("@/server/repositories/products");
    // Le slug de la boutique B + le slug produit de A → introuvable.
    await expect(getPublicProduct(`boutique-b-${suffix}`, "sac-en-cuir")).resolves.toBeNull();
  });
});

describe("gestion des photos", () => {
  it("refuse un fichier qui n'est pas une image (contenu réel, pas l'extension)", async () => {
    const { storeMedia } = await import("@/server/media");
    const result = await storeMedia(shopAId, {
      buffer: Buffer.from("<svg onload=alert(1)>"),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("BAD_FORMAT");
  });

  it("stocke une vraie image et la rattache au produit", async () => {
    const { attachImageToProduct, deleteMediaById, getPrimaryMediaId, storeMedia } = await import(
      "@/server/media"
    );

    const pngHeader = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(64, 1),
    ]);

    const stored = await storeMedia(shopAId, { buffer: pngHeader, width: 10, height: 10 });
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;

    await attachImageToProduct(productAId, stored.id, shopAId);
    await expect(getPrimaryMediaId(productAId)).resolves.toBe(stored.id);

    // Remplacer la photo supprime l'ancienne (pas de fuite de stockage).
    const second = await storeMedia(shopAId, { buffer: pngHeader, width: 10, height: 10 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    await attachImageToProduct(productAId, second.id, shopAId);

    const { db: testDb } = await import("@/db");
    const { media } = await import("@/db/schema");
    const remaining = await testDb.select({ id: media.id }).from(media);
    expect(remaining.map((row) => row.id)).not.toContain(stored.id);
    expect(remaining.map((row) => row.id)).toContain(second.id);

    await deleteMediaById(second.id, shopAId);
  });

  it("un autre commerçant ne peut pas supprimer la photo d'autrui", async () => {
    const { deleteMediaById, storeMedia } = await import("@/server/media");
    const { db: testDb } = await import("@/db");
    const { media } = await import("@/db/schema");

    const pngHeader = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(64, 2),
    ]);
    const stored = await storeMedia(shopAId, { buffer: pngHeader });
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;

    // shopB tente de supprimer la photo de shopA : aucun effet.
    await deleteMediaById(stored.id, shopBId);
    const rows = await testDb.select({ id: media.id }).from(media);
    expect(rows.map((row) => row.id)).toContain(stored.id);

    // Nettoyage par le vrai propriétaire.
    await deleteMediaById(stored.id, shopAId);
  });
});
