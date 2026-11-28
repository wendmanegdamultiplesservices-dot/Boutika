"use server";

import { and, count, eq, gte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db } from "@/db";
import { auditLogs, type OrderStatus } from "@/db/schema";
import { firstIssue, formDataToObject, orderSchema } from "@/lib/validation";
import { logAudit } from "@/server/audit";
import { requireShopContext } from "@/server/current-user";
import { createOrder, updateOrderStatus } from "@/server/orders";
import { getClientIp } from "@/server/session-cookie";

const VALID_STATUSES: OrderStatus[] = [
  "NOUVELLE",
  "CONFIRMEE",
  "EXPEDIEE",
  "LIVREE",
  "ANNULEE",
];

/** Garde-fou anti-flood : 40 commandes par IP et par heure. */
const MAX_ORDERS_PER_IP_HOUR = 40;

async function isOrderRateLimited(ip: string | null): Promise<boolean> {
  if (!ip) return false;
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const [row] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, "ORDER_PLACED"),
        eq(auditLogs.ip, ip),
        gte(auditLogs.createdAt, since),
      ),
    );
  return (row?.total ?? 0) >= MAX_ORDERS_PER_IP_HOUR;
}

/** Commande passée depuis la boutique publique (visiteur non connecté). */
export async function placeOrderAction(formData: FormData): Promise<void> {
  const shopSlug = String(formData.get("shopSlug") ?? "");
  const productSlug = String(formData.get("productSlug") ?? "");
  const safeProductSlug = /^[a-z0-9-]+$/.test(productSlug) ? productSlug : null;
  const fallback = safeProductSlug
    ? `/boutique/${encodeURIComponent(shopSlug)}/${safeProductSlug}`
    : `/boutique/${encodeURIComponent(shopSlug)}`;

  const parsed = orderSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(`${fallback}?erreur=${encodeURIComponent(firstIssue(parsed.error))}`);
  }

  const ip = await getClientIp();

  if (await isOrderRateLimited(ip)) {
    redirect(
      `${fallback}?erreur=${encodeURIComponent(
        "Trop de commandes envoyées depuis cette connexion. Réessaie plus tard ou contacte la boutique sur WhatsApp.",
      )}`,
    );
  }

  const result = await createOrder(shopSlug, parsed.data);

  if (!result.ok) {
    const message =
      result.error === "OUT_OF_STOCK"
        ? "Ce produit vient d'être épuisé. Contacte la boutique pour connaître la disponibilité."
        : "Commande impossible pour le moment. Réessaie ou contacte la boutique.";
    redirect(`${fallback}?erreur=${encodeURIComponent(message)}`);
  }

  if (!result.duplicate) {
    await logAudit({
      action: "ORDER_PLACED",
      shopId: result.shop.id,
      entity: "order",
      entityId: result.order.id,
      ip,
    });
    revalidatePath(`/boutique/${result.shop.slug}`);
    revalidatePath("/dashboard/commandes");
  }

  redirect(
    `/boutique/${result.shop.slug}/merci?commande=${encodeURIComponent(result.order.number)}`,
  );
}

/** Changement de statut depuis le tableau de bord. */
export async function updateOrderStatusAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();

  const orderId = String(formData.get("orderId") ?? "");
  const nextStatus = String(formData.get("status") ?? "") as OrderStatus;

  if (!VALID_STATUSES.includes(nextStatus)) {
    redirect("/dashboard/commandes?erreur=Statut%20invalide");
  }

  const result = await updateOrderStatus(shop.id, orderId, nextStatus);

  if (!result.ok) {
    const message =
      result.error === "INVALID_TRANSITION"
        ? "Ce changement de statut n'est pas autorisé."
        : "Commande introuvable.";
    redirect(`/dashboard/commandes/${orderId}?erreur=${encodeURIComponent(message)}`);
  }

  await logAudit({
    action: "ORDER_STATUS_CHANGED",
    userId: user.id,
    shopId: shop.id,
    entity: "order",
    entityId: orderId,
    ip: await getClientIp(),
  });

  revalidatePath("/dashboard/commandes");
  revalidatePath(`/dashboard/commandes/${orderId}`);
  redirect(`/dashboard/commandes/${orderId}?ok=statut`);
}
