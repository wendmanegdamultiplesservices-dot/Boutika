import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, pool } from "@/db";
import { products, shops, users } from "@/db/schema";
import { countActiveProducts, getShopStats } from "@/server/stats";
import { createOrder, updateOrderStatus } from "@/server/orders";

const suffix = randomUUID().slice(0, 8);

let userAId: string;
let userBId: string;
let shopAId: string;
let shopBId: string;
let slugA: string;
let slugB: string;
let productId: string;

beforeAll(async () => {
  const [userA] = await db
    .insert(users)
    .values({ email: `stats-a-${suffix}@test.local`, passwordHash: "x", name: "A" })
    .returning();
  const [userB] = await db
    .insert(users)
    .values({ email: `stats-b-${suffix}@test.local`, passwordHash: "x", name: "B" })
    .returning();

  userAId = userA.id;
  userBId = userB.id;

  slugA = `stats-a-${suffix}`;
  slugB = `stats-b-${suffix}`;

  const [shopA] = await db.insert(shops).values({ ownerId: userAId, name: "Stats A", slug: slugA }).returning();
  const [shopB] = await db.insert(shops).values({ ownerId: userBId, name: "Stats B", slug: slugB }).returning();

  shopAId = shopA.id;
  shopBId = shopB.id;

  const [product] = await db
    .insert(products)
    .values({
      shopId: shopAId,
      name: "Boubou brodé",
      slug: "boubou-brode",
      price: 20_000,
      costPrice: 12_000,
      stock: 20,
    })
    .returning();

  productId = product.id;
});

afterAll(async () => {
  await db.delete(users).where(eq(users.id, userAId));
  await db.delete(users).where(eq(users.id, userBId));
  await pool.end();
});

const orderInput = {
  productId: "",
  customerName: "Cliente Stats",
  customerPhone: "+22670000001",
  quantity: 1,
  city: undefined,
  address: undefined,
  note: undefined,
  website: undefined,
};

describe("statistiques de la boutique", () => {
  it("partent de zéro quand il n'y a aucune commande", async () => {
    const stats = await getShopStats(shopBId);
    expect(stats.monthRevenue).toBe(0);
    expect(stats.monthOrders).toBe(0);
    expect(stats.averageBasket).toBe(0);
    expect(stats.topProducts).toEqual([]);
  });

  it("reflètent les commandes réelles, hors annulations", async () => {
    const first = await createOrder(slugA, {
      ...orderInput,
      productId,
      quantity: 2,
      submissionToken: randomUUID(),
    });
    expect(first.ok).toBe(true);

    const second = await createOrder(slugA, {
      ...orderInput,
      productId,
      quantity: 1,
      submissionToken: randomUUID(),
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    // La seconde commande est annulée : elle doit sortir des statistiques.
    const cancelled = await updateOrderStatus(shopAId, second.order.id, "ANNULEE");
    expect(cancelled.ok).toBe(true);

    const stats = await getShopStats(shopAId);
    expect(stats.monthOrders).toBe(1);
    expect(stats.monthRevenue).toBe(40_000); // 20 000 × 2
    expect(stats.averageBasket).toBe(40_000);
    expect(stats.topProducts[0]).toMatchObject({ name: "Boubou brodé", quantity: 2, revenue: 40_000 });

    // Marge : (20 000 − 12 000) × 2
    expect(stats.monthMargin).toBe(16_000);
    expect(stats.marginCoverageRate).toBe(100);
  });

  it("ne mélangent jamais les commandes de deux boutiques", async () => {
    const stats = await getShopStats(shopBId);
    expect(stats.monthOrders).toBe(0);
    expect(stats.monthRevenue).toBe(0);
    expect(stats.topProducts).toEqual([]);
  });

  it("comptent les produits actifs et signalent les ruptures", async () => {
    await expect(countActiveProducts(shopAId)).resolves.toBe(1);

    await db
      .update(products)
      .set({ stock: 0 })
      .where(eq(products.id, productId));

    const stats = await getShopStats(shopAId);
    expect(stats.outOfStockCount).toBe(1);
    expect(stats.lowStock.map((item) => item.id)).toContain(productId);

    await db
      .update(products)
      .set({ stock: 20 })
      .where(eq(products.id, productId));
  });

  it("renvoient une série de 7 jours, même sans vente", async () => {
    const stats = await getShopStats(shopBId);
    expect(stats.last7Days).toHaveLength(7);
    expect(stats.last7Days.every((day) => day.revenue === 0)).toBe(true);
  });

  it("résistent à un identifiant de boutique invalide", async () => {
    const stats = await getShopStats("pas-un-uuid");
    expect(stats.monthRevenue).toBe(0);
  });
});
