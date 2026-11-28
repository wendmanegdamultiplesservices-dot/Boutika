import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, pool } from "@/db";
import { orders, products, shops, users } from "@/db/schema";
import {
  createOrder,
  getOrderForShop,
  listOrdersForShop,
  updateOrderStatus,
} from "@/server/orders";

/**
 * Tests d'intégration des commandes sur une vraie base :
 * stock, double soumission, numérotation, isolation et transitions.
 */
const suffix = randomUUID().slice(0, 8);

let shopAId: string;
let shopBId: string;
let userAId: string;
let userBId: string;
let productAId: string;
let shopASlug: string;

beforeAll(async () => {
  const [userA] = await db
    .insert(users)
    .values({ email: `orders-a-${suffix}@test.local`, passwordHash: "x", name: "A" })
    .returning();
  const [userB] = await db
    .insert(users)
    .values({ email: `orders-b-${suffix}@test.local`, passwordHash: "x", name: "B" })
    .returning();

  userAId = userA.id;
  userBId = userB.id;
  shopASlug = `commandes-a-${suffix}`;

  const [shopA] = await db
    .insert(shops)
    .values({ ownerId: userAId, name: "Boutique Commandes A", slug: shopASlug })
    .returning();
  const [shopB] = await db
    .insert(shops)
    .values({ ownerId: userBId, name: "Boutique Commandes B", slug: `commandes-b-${suffix}` })
    .returning();

  shopAId = shopA.id;
  shopBId = shopB.id;

  const [product] = await db
    .insert(products)
    .values({
      shopId: shopAId,
      name: "Sac de commande",
      slug: "sac-de-commande",
      price: 12_000,
      stock: 50,
    })
    .returning();

  productAId = product.id;
});

afterAll(async () => {
  await db.delete(users).where(eq(users.id, userAId));
  await db.delete(users).where(eq(users.id, userBId));
  await pool.end();
});

const baseOrder = {
  productId: "",
  quantity: 2,
  customerName: "Awa Traoré",
  customerPhone: "+22670123456",
  city: "Ouagadougou",
  address: "Quartier Dassasgho",
  note: undefined,
  website: undefined,
};

async function stockOf(productId: string): Promise<number> {
  const rows = await db.select({ stock: products.stock }).from(products).where(eq(products.id, productId));
  return rows[0].stock;
}

describe("création de commande", () => {
  it("enregistre la commande et décrémente le stock", async () => {
    const before = await stockOf(productAId);

    const result = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      submissionToken: randomUUID(),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.order.number).toMatch(/^BOU-\d{4}-\d{6}$/);
    expect(result.order.total).toBe(24_000);
    expect(result.order.status).toBe("NOUVELLE");
    expect(result.shop.name).toBe("Boutique Commandes A");
    await expect(stockOf(productAId)).resolves.toBe(before - 2);
  });

  it("refuse une quantité supérieure au stock (jamais de vente à découvert)", async () => {
    const result = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 999,
      submissionToken: randomUUID(),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("OUT_OF_STOCK");
  });

  it("ne crée qu'une commande pour un même jeton (double clic)", async () => {
    const token = randomUUID();
    const before = await stockOf(productAId);

    const first = await createOrder(shopASlug, { ...baseOrder, productId: productAId, quantity: 1, submissionToken: token });
    const second = await createOrder(shopASlug, { ...baseOrder, productId: productAId, quantity: 1, submissionToken: token });

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(second.duplicate).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    // Une seule décrémentation.
    await expect(stockOf(productAId)).resolves.toBe(before - 1);
  });

  it("refuse un produit d'une autre boutique", async () => {
    const result = await createOrder(`commandes-b-${suffix}`, {
      ...baseOrder,
      productId: productAId,
      submissionToken: randomUUID(),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("OUT_OF_STOCK");
  });

  it("refuse une boutique inexistante", async () => {
    const result = await createOrder("boutique-qui-nexiste-pas", {
      ...baseOrder,
      productId: productAId,
      submissionToken: randomUUID(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("SHOP_NOT_FOUND");
  });

  it("produit des numéros séquentiels", async () => {
    const one = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 1,
      submissionToken: randomUUID(),
    });
    const two = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 1,
      submissionToken: randomUUID(),
    });

    expect(one.ok && two.ok).toBe(true);
    if (!one.ok || !two.ok) return;

    const n1 = Number(one.order.number.split("-")[2]);
    const n2 = Number(two.order.number.split("-")[2]);
    expect(n2).toBe(n1 + 1);
  });
});

describe("isolation des commandes", () => {
  it("une boutique ne voit jamais les commandes d'une autre", async () => {
    const created = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 1,
      submissionToken: randomUUID(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const ordersOfA = await listOrdersForShop(shopAId);
    const ordersOfB = await listOrdersForShop(shopBId);

    expect(ordersOfA.map((order) => order.id)).toContain(created.order.id);
    expect(ordersOfB.map((order) => order.id)).not.toContain(created.order.id);

    // Accès direct par identifiant depuis une autre boutique → introuvable.
    await expect(getOrderForShop(shopBId, created.order.id)).resolves.toBeNull();
    await expect(getOrderForShop(shopAId, created.order.id)).resolves.not.toBeNull();
  });

  it("refuse un identifiant mal formé sans planter", async () => {
    await expect(getOrderForShop(shopAId, "pas-un-uuid")).resolves.toBeNull();
    await expect(getOrderForShop(shopAId, "")).resolves.toBeNull();
  });
});

describe("cycle de vie", () => {
  it("suit les transitions autorisées et remet le stock en cas d'annulation", async () => {
    const before = await stockOf(productAId);

    const created = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 3,
      submissionToken: randomUUID(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const orderId = created.order.id;

    await expect(stockOf(productAId)).resolves.toBe(before - 3);

    const confirmed = await updateOrderStatus(shopAId, orderId, "CONFIRMEE");
    expect(confirmed.ok).toBe(true);

    const shipped = await updateOrderStatus(shopAId, orderId, "EXPEDIEE");
    expect(shipped.ok).toBe(true);

    const delivered = await updateOrderStatus(shopAId, orderId, "LIVREE");
    expect(delivered.ok).toBe(true);

    // Une commande livrée est figée.
    const invalid = await updateOrderStatus(shopAId, orderId, "ANNULEE");
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toBe("INVALID_TRANSITION");

    // Annulation d'une commande encore modifiable : le stock revient.
    const second = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 4,
      submissionToken: randomUUID(),
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const afterOrder = await stockOf(productAId);
    const cancelled = await updateOrderStatus(shopAId, second.order.id, "ANNULEE");
    expect(cancelled.ok).toBe(true);
    await expect(stockOf(productAId)).resolves.toBe(afterOrder + 4);
  });

  it("ne permet jamais de changer le statut d'une commande d'une autre boutique", async () => {
    const created = await createOrder(shopASlug, {
      ...baseOrder,
      productId: productAId,
      quantity: 1,
      submissionToken: randomUUID(),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = await updateOrderStatus(shopBId, created.order.id, "ANNULEE");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("NOT_FOUND");

    const stillThere = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(stillThere[0].status).toBe("NOUVELLE");
  });
});
