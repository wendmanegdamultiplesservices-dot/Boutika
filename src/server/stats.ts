import { and, count, desc, eq, gte, ne, sql } from "drizzle-orm";

import { db } from "@/db";
import { orderItems, orders, products } from "@/db/schema";
import { isUuid } from "@/lib/validation";

/**
 * Statistiques de la boutique, calculées à partir des vraies commandes.
 *
 * Règles :
 *  - les commandes ANNULÉES sont exclues du chiffre d'affaires ;
 *  - tout est borné au `shopId` de la session (aucune fuite entre boutiques) ;
 *  - la marge est une ESTIMATION : elle utilise le prix d'achat actuel du produit,
 *    car le prix d'achat n'est pas figé au moment de la vente.
 */

export type ShopStats = {
  monthRevenue: number;
  monthOrders: number;
  averageBasket: number;
  newOrders: number;
  deliveredRevenue: number;
  monthMargin: number;
  marginCoverageRate: number;
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
  last7Days: Array<{ date: string; label: string; revenue: number }>;
  lowStock: Array<{ id: string; name: string; stock: number }>;
  outOfStockCount: number;
  activeProducts: number;
};

function startOfMonthUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function startOfDayUtc(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function getShopStats(shopId: string): Promise<ShopStats> {
  const empty: ShopStats = {
    monthRevenue: 0,
    monthOrders: 0,
    averageBasket: 0,
    newOrders: 0,
    deliveredRevenue: 0,
    monthMargin: 0,
    marginCoverageRate: 0,
    topProducts: [],
    last7Days: [],
    lowStock: [],
    outOfStockCount: 0,
    activeProducts: 0,
  };

  if (!isUuid(shopId)) return empty;

  const monthStart = startOfMonthUtc();
  const notCancelled = ne(orders.status, "ANNULEE");

  const [monthTotals] = await db
    .select({
      revenue: sql<number>`coalesce(sum(${orders.total}), 0)::int`,
      orderCount: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), gte(orders.createdAt, monthStart), notCancelled));

  const [delivered] = await db
    .select({ revenue: sql<number>`coalesce(sum(${orders.total}), 0)::int` })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), eq(orders.status, "LIVREE")));

  const [newOrdersRow] = await db
    .select({ total: count() })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), eq(orders.status, "NOUVELLE")));

  const topRows = await db
    .select({
      name: orderItems.nameSnapshot,
      quantity: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
      revenue: sql<number>`coalesce(sum(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.shopId, shopId), notCancelled))
    .groupBy(orderItems.nameSnapshot)
    .orderBy(desc(sql`sum(${orderItems.quantity})`))
    .limit(5);

  // Chiffre d'affaires des 7 derniers jours (UTC / Afrique de l'Ouest UTC+0, jours vides inclus).
  const sevenDaysAgo = startOfDayUtc(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));
  const dayBucketExpr = sql`date_trunc('day', ${orders.createdAt} AT TIME ZONE 'UTC')`;
  const dailyRows = await db
    .select({
      day: sql<string>`to_char(${dayBucketExpr}, 'YYYY-MM-DD')`,
      revenue: sql<number>`coalesce(sum(${orders.total}), 0)::int`,
    })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), gte(orders.createdAt, sevenDaysAgo), notCancelled))
    .groupBy(dayBucketExpr);

  const dailyMap = new Map(dailyRows.map((row) => [row.day, Number(row.revenue)]));
  const last7Days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(sevenDaysAgo.getTime() + index * 24 * 60 * 60 * 1000);
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
    return {
      date: key,
      label: new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" }).format(date),
      revenue: dailyMap.get(key) ?? 0,
    };
  });

  const [activeCountRow] = await db
    .select({ total: count() })
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true)));

  const [outOfStockCountRow] = await db
    .select({ total: count() })
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true), eq(products.stock, 0)));

  const stockRows = await db
    .select({ id: products.id, name: products.name, stock: products.stock })
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true)))
    .orderBy(products.stock)
    .limit(20);

  // Marge estimée du mois : (prix de vente − prix d'achat) × quantité vendue.
  const marginRows = await db
    .select({
      revenue: sql<number>`coalesce(sum(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int`,
      cost: sql<number>`coalesce(sum(${orderItems.quantity} * coalesce(${products.costPrice}, ${orderItems.unitPrice})), 0)::int`,
      itemsWithCost: sql<number>`coalesce(sum(case when ${products.costPrice} is not null then ${orderItems.quantity} else 0 end), 0)::int`,
      itemsTotal: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(and(eq(orders.shopId, shopId), gte(orders.createdAt, monthStart), notCancelled));

  const margin = marginRows[0];
  const monthRevenue = Number(monthTotals?.revenue ?? 0);
  const monthOrders = Number(monthTotals?.orderCount ?? 0);

  return {
    monthRevenue,
    monthOrders,
    averageBasket: monthOrders > 0 ? Math.round(monthRevenue / monthOrders) : 0,
    newOrders: Number(newOrdersRow?.total ?? 0),
    deliveredRevenue: Number(delivered?.revenue ?? 0),
    monthMargin:
      Number(margin?.itemsWithCost ?? 0) > 0
        ? Number(margin?.revenue ?? 0) - Number(margin?.cost ?? 0)
        : 0,
    marginCoverageRate:
      Number(margin?.itemsTotal ?? 0) > 0
        ? Math.round((Number(margin?.itemsWithCost ?? 0) / Number(margin?.itemsTotal ?? 0)) * 100)
        : 0,
    topProducts: topRows.map((row) => ({
      name: row.name,
      quantity: Number(row.quantity),
      revenue: Number(row.revenue),
    })),
    last7Days,
    lowStock: stockRows.filter((row) => row.stock <= 2).slice(0, 5),
    outOfStockCount: Number(outOfStockCountRow?.total ?? 0),
    activeProducts: Number(activeCountRow?.total ?? 0),
  };
}

/** Compte exact des produits actifs (séparé de l'échantillon de stock). */
export async function countActiveProducts(shopId: string): Promise<number> {
  if (!isUuid(shopId)) return 0;
  const [row] = await db
    .select({ total: count() })
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true)));
  return Number(row?.total ?? 0);
}
