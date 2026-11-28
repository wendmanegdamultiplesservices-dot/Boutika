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
