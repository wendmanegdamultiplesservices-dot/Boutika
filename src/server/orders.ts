import { and, count, desc, eq, gte, ilike, or, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  orderItems,
  orders,
  products,
  shops,
  type Order,
  type OrderStatus,
  type Shop,
} from "@/db/schema";
import { isUuid } from "@/lib/validation";
import { getPublicShop } from "./repositories/products";

/**
 * Commandes.
 *
 * Règles appliquées ici, et testées :
 *  - la commande appartient à la boutique du produit commandé (jamais au client) ;
 *  - le stock est décrémenté de façon atomique : impossible de vendre à découvert ;
 *  - un jeton de soumission empêche la double commande au double-clic ;
 *  - les numéros de commande sont séquentiels par boutique et par année.
 */

export type CreateOrderFailure = "SHOP_NOT_FOUND" | "PRODUCT_UNAVAILABLE" | "OUT_OF_STOCK";

export type CreateOrderResult =
  | { ok: true; order: Order; shop: Shop; duplicate: boolean }
  | { ok: false; error: CreateOrderFailure };

export function formatOrderNumber(year: number, sequence: number): string {
  return `BOU-${year}-${String(sequence).padStart(6, "0")}`;
}

export type CreateOrderInput = {
  productId: string;
  submissionToken: string;
  quantity: number;
  customerName: string;
  customerPhone: string;
  city?: string;
  address?: string;
  note?: string;
  website?: string;
  paymentMethod?: "CASH_ON_DELIVERY" | "MOBILE_MONEY";
};

export async function createOrder(
  shopSlug: string,
  input: CreateOrderInput,
): Promise<CreateOrderResult> {
  const shop = await getPublicShop(shopSlug);
  if (!shop) return { ok: false, error: "SHOP_NOT_FOUND" };

  return db.transaction(async (tx) => {
    // Sérialise les créations de commandes d'une même boutique : le numéro
    // séquentiel reste unique même si deux clientes commandent en même temps.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${shop.id}))`);

    // Double soumission : on renvoie la commande déjà créée.
    const existing = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.shopId, shop.id), eq(orders.submissionToken, input.submissionToken)))
      .limit(1);

    if (existing[0]) {
      return { ok: true, order: existing[0], shop, duplicate: true };
    }

    // Décrément atomique : la condition `stock >= quantité` est dans le WHERE.
    const updatedProducts = await tx
      .update(products)
      .set({ stock: sql`${products.stock} - ${input.quantity}`, updatedAt: new Date() })
      .where(
        and(
          eq(products.id, input.productId),
          eq(products.shopId, shop.id),
          eq(products.isActive, true),
          gte(products.stock, input.quantity),
        ),
      )
      .returning({ id: products.id, name: products.name, price: products.price });

    const product = updatedProducts[0];
    if (!product) return { ok: false, error: "OUT_OF_STOCK" };

    const year = new Date().getFullYear();
    const prefix = `BOU-${year}-`;
    const [maxRow] = await tx
      .select({ maxNumber: sql<string | null>`max(${orders.number})` })
      .from(orders)
      .where(and(eq(orders.shopId, shop.id), ilike(orders.number, `${prefix}%`)));

    const lastSeq = maxRow?.maxNumber?.startsWith(prefix)
      ? Number(maxRow.maxNumber.slice(prefix.length)) || 0
      : 0;
    const number = formatOrderNumber(year, lastSeq + 1);
    const subtotal = product.price * input.quantity;
    const deliveryFee = 0;
    const paymentMethod = input.paymentMethod ?? "CASH_ON_DELIVERY";

    const [order] = await tx
      .insert(orders)
      .values({
        shopId: shop.id,
        number,
        submissionToken: input.submissionToken,
        paymentMethod,
        paymentStatus: paymentMethod === "MOBILE_MONEY" ? "PENDING" : "UNPAID",
        paymentProvider: paymentMethod === "MOBILE_MONEY" ? "monerails" : null,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        city: input.city ?? null,
        address: input.address ?? null,
        note: input.note ?? null,
        subtotal,
        deliveryFee,
        total: subtotal + deliveryFee,
        status: "NOUVELLE",
      })
      .returning();

    await tx.insert(orderItems).values({
      orderId: order.id,
      productId: product.id,
      nameSnapshot: product.name,
      unitPrice: product.price,
      quantity: input.quantity,
    });

    return { ok: true, order, shop, duplicate: false };
  });
}

export async function updateOrderPaymentState(params: {
  orderId: string;
  shopId: string;
  paymentStatus: "UNPAID" | "PENDING" | "PAID" | "FAILED" | "EXPIRED";
  paymentReference?: string | null;
  paymentNextAction?: string | null;
}): Promise<Order | null> {
  if (!isUuid(params.orderId) || !isUuid(params.shopId)) return null;

  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
    .limit(1);

  if (!existing) return null;

  const nextStatus =
    params.paymentStatus === "PAID" && existing.status === "NOUVELLE"
      ? "CONFIRMEE"
      : existing.status;

  const [updated] = await db
    .update(orders)
    .set({
      paymentStatus: params.paymentStatus,
      paymentProvider: "monerails",
      paymentReference:
        params.paymentReference !== undefined ? params.paymentReference : existing.paymentReference,
      paymentNextAction:
        params.paymentNextAction !== undefined
          ? params.paymentNextAction
          : existing.paymentNextAction,
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
    .returning();

  return updated ?? null;
}

export async function getOrderByNumberForShop(shopSlug: string, orderNumber: string) {
  const shop = await getPublicShop(shopSlug);
  if (!shop) return null;

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.shopId, shop.id), eq(orders.number, orderNumber)))
    .limit(1);

  return order ?? null;
}

/* ─────────────────────────── Espace commerçant ──────────────────────────── */

export type OrderListItem = Order & { itemCount: number };

export async function listOrdersForShop(
  shopId: string,
  filters: { status?: OrderStatus; search?: string } = {},
): Promise<OrderListItem[]> {
  if (!isUuid(shopId)) return [];

  const conditions = [eq(orders.shopId, shopId)];

  if (filters.status) conditions.push(eq(orders.status, filters.status));
  if (filters.search && filters.search.trim().length > 0) {
    const term = `%${filters.search.trim()}%`;
    const searchCondition = or(
      ilike(orders.number, term),
      ilike(orders.customerName, term),
      ilike(orders.customerPhone, term),
    );
    if (searchCondition) conditions.push(searchCondition);
  }

  return db
    .select({
      id: orders.id,
      shopId: orders.shopId,
      number: orders.number,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      city: orders.city,
      address: orders.address,
      note: orders.note,
      submissionToken: orders.submissionToken,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      paymentProvider: orders.paymentProvider,
      paymentReference: orders.paymentReference,
      paymentNextAction: orders.paymentNextAction,
      deliveryFee: orders.deliveryFee,
      subtotal: orders.subtotal,
      total: orders.total,
      status: orders.status,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
      itemCount: sql<number>`(
        select coalesce(sum(${orderItems.quantity}), 0)::int
        from ${orderItems}
        where ${orderItems.orderId} = ${orders.id}
      )`,
    })
    .from(orders)
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt))
    .limit(200);
}

export async function getOrderForShop(shopId: string, orderId: string) {
  if (!isUuid(shopId) || !isUuid(orderId)) return null;

  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.shopId, shopId), eq(orders.id, orderId)))
    .limit(1);

  const order = rows[0];
  if (!order) return null;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));

  return { order, items };
}

export async function countOrdersByStatus(shopId: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: orders.status, total: count() })
    .from(orders)
    .where(eq(orders.shopId, shopId))
    .groupBy(orders.status);

  return Object.fromEntries(rows.map((row) => [row.status, Number(row.total)]));
}

/** Transitions autorisées : une commande livrée ou annulée est figée. */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NOUVELLE: ["CONFIRMEE", "ANNULEE"],
  CONFIRMEE: ["EXPEDIEE", "ANNULEE"],
  EXPEDIEE: ["LIVREE", "ANNULEE"],
  LIVREE: [],
  ANNULEE: [],
};

export type UpdateStatusFailure = "NOT_FOUND" | "INVALID_TRANSITION";

export async function updateOrderStatus(
  shopId: string,
  orderId: string,
  nextStatus: OrderStatus,
): Promise<{ ok: true; order: Order } | { ok: false; error: UpdateStatusFailure }> {
  // Un identifiant mal formé ne doit jamais atteindre Postgres (erreur 500).
  if (!isUuid(shopId) || !isUuid(orderId)) {
    return { ok: false, error: "NOT_FOUND" };
  }

  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.shopId, shopId), eq(orders.id, orderId)))
      .limit(1);

    const current = rows[0];
    if (!current) return { ok: false as const, error: "NOT_FOUND" as const };

    if (!ALLOWED_TRANSITIONS[current.status].includes(nextStatus)) {
      return { ok: false as const, error: "INVALID_TRANSITION" as const };
    }

    // Annulation : le stock revient dans la boutique.
    if (nextStatus === "ANNULEE") {
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      for (const item of items) {
        if (!item.productId) continue;
        await tx
          .update(products)
          .set({ stock: sql`${products.stock} + ${item.quantity}`, updatedAt: new Date() })
          .where(and(eq(products.id, item.productId), eq(products.shopId, shopId)));
      }
    }

    const [updated] = await tx
      .update(orders)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(and(eq(orders.shopId, shopId), eq(orders.id, orderId)))
      .returning();

    return { ok: true as const, order: updated };
  });
}

/** Ligne de commande pour l'export CSV (une ligne par article). */
export async function listOrdersForExport(shopId: string, status?: OrderStatus) {
  const conditions = [eq(orders.shopId, shopId)];
  if (status) conditions.push(eq(orders.status, status));

  return db
    .select({
      number: orders.number,
      createdAt: orders.createdAt,
      status: orders.status,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      city: orders.city,
      address: orders.address,
      note: orders.note,
      productName: orderItems.nameSnapshot,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
      subtotal: orders.subtotal,
      deliveryFee: orders.deliveryFee,
      total: orders.total,
    })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt));
}

export async function getShopById(shopId: string) {
  const rows = await db.select().from(shops).where(eq(shops.id, shopId)).limit(1);
  return rows[0] ?? null;
}
