"use server";

import { and, count, eq, gte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db } from "@/db";
import { auditLogs, orders, type OrderStatus } from "@/db/schema";
import { firstIssue, formDataToObject, isUuid, orderSchema } from "@/lib/validation";
import { logAudit } from "@/server/audit";
import { requireShopContext } from "@/server/current-user";
import { createMonerailsService, MonerailsError } from "@/server/monerails";
import {
  createOrder,
  getOrderByNumberForShop,
  getOrderForShop,
  updateOrderPaymentState,
  updateOrderStatus,
} from "@/server/orders";
import { getPublicShop } from "@/server/repositories/products";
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

function mapCollectionStatus(
  status: string,
): "PENDING" | "PAID" | "FAILED" | "EXPIRED" {
  if (status === "succeeded") return "PAID";
  if (status === "failed") return "FAILED";
  if (status === "expired") return "EXPIRED";
  return "PENDING";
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

    // Paiement Mobile Money via Monerails si choisi par la cliente.
    if (parsed.data.paymentMethod === "MOBILE_MONEY" && !result.order.paymentReference) {
      const monerails = createMonerailsService();
      const operator = parsed.data.mobileMoneyOperator || "ORANGE";
      try {
        const res = await monerails.createCollection(
          {
            amount: result.order.total,
            currency: result.shop.currency === "FCFA" ? "XOF" : result.shop.currency,
            country: result.shop.country || "BF",
            phone: result.order.customerPhone,
            operator,
            client_reference: result.order.number,
            metadata: {
              orderId: result.order.id,
              shopId: result.shop.id,
              shopSlug: result.shop.slug,
            },
          },
          {
            idempotencyKey: `order-collection-${result.order.id}`,
            shopId: result.shop.id,
            orderId: result.order.id,
          },
        );

        await updateOrderPaymentState({
          orderId: result.order.id,
          shopId: result.shop.id,
          paymentStatus: mapCollectionStatus(res.data.status),
          paymentReference: res.data.id,
          paymentNextAction: res.data.next_action ? JSON.stringify(res.data.next_action) : null,
        });
      } catch (error) {
        const message =
          error instanceof MonerailsError
            ? error.message
            : "Impossible d'initier le paiement Mobile Money pour le moment.";
        await updateOrderPaymentState({
          orderId: result.order.id,
          shopId: result.shop.id,
          paymentStatus: "FAILED",
          paymentNextAction: JSON.stringify({ type: "error", message }),
        });
      }
    }

    revalidatePath(`/boutique/${result.shop.slug}`);
    revalidatePath("/dashboard/commandes");
    revalidatePath("/dashboard");
  }

  redirect(
    `/boutique/${result.shop.slug}/merci?commande=${encodeURIComponent(result.order.number)}`,
  );
}

/** Validation du code OTP Mobile Money depuis la page de confirmation publique. */
export async function authorizeOrderOtpAction(formData: FormData): Promise<void> {
  const shopSlug = String(formData.get("shopSlug") ?? "");
  const orderNumber = String(formData.get("orderNumber") ?? "");
  const otp = String(formData.get("otp") ?? "").trim();

  const merciBase = `/boutique/${encodeURIComponent(shopSlug)}/merci?commande=${encodeURIComponent(orderNumber)}`;

  if (!otp || otp.length < 4 || otp.length > 12) {
    redirect(`${merciBase}&erreur=${encodeURIComponent("Code OTP invalide.")}`);
  }

  const [shop, order] = await Promise.all([
    getPublicShop(shopSlug),
    getOrderByNumberForShop(shopSlug, orderNumber),
  ]);

  if (!shop || !order || !order.paymentReference) {
    redirect(`${merciBase}&erreur=${encodeURIComponent("Paiement introuvable.")}`);
  }

  const monerails = createMonerailsService();
  try {
    const res = await monerails.authorizeCollectionOtp(
      { collectionId: order.paymentReference, otp },
      {
        idempotencyKey: `order-otp-${order.id}-${otp}`,
        shopId: shop.id,
        orderId: order.id,
      },
    );

    await updateOrderPaymentState({
      orderId: order.id,
      shopId: shop.id,
      paymentStatus: mapCollectionStatus(res.data.status),
      paymentNextAction: res.data.next_action ? JSON.stringify(res.data.next_action) : null,
    });

    revalidatePath("/dashboard/commandes");
    revalidatePath(`/dashboard/commandes/${order.id}`);
    redirect(`${merciBase}&ok=otp`);
  } catch (error) {
    const message =
      error instanceof MonerailsError ? error.message : "Code OTP refusé. Réessaie.";
    redirect(`${merciBase}&erreur=${encodeURIComponent(message)}`);
  }
}

/** Changement de statut depuis le tableau de bord. */
export async function updateOrderStatusAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();

  const orderId = String(formData.get("orderId") ?? "");
  const nextStatus = String(formData.get("status") ?? "") as OrderStatus;

  if (!isUuid(orderId)) {
    redirect("/dashboard/commandes?erreur=Commande%20introuvable");
  }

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

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/produits");
  revalidatePath("/dashboard/commandes");
  revalidatePath(`/dashboard/commandes/${orderId}`);
  revalidatePath(`/boutique/${shop.slug}`);
  redirect(`/dashboard/commandes/${orderId}?ok=statut`);
}

/** Vérification manuelle du statut de paiement Monerails depuis le tableau de bord. */
export async function checkOrderPaymentAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();
  const orderId = String(formData.get("orderId") ?? "");

  if (!isUuid(orderId)) {
    redirect("/dashboard/commandes?erreur=Commande%20introuvable");
  }

  const data = await getOrderForShop(shop.id, orderId);
  if (!data) {
    redirect("/dashboard/commandes?erreur=Commande%20introuvable");
  }

  const { order } = data;
  if (!order.paymentReference) {
    redirect(`/dashboard/commandes/${orderId}?erreur=Aucune%20transaction%20Monerails%20associée`);
  }

  const monerails = createMonerailsService();
  try {
    const statusResult = await monerails.checkStatus("collection", order.paymentReference, {
      shopId: shop.id,
      orderId: order.id,
    });

    const mapped = mapCollectionStatus(statusResult.status);
    const nextAction =
      typeof statusResult.data.next_action === "object" && statusResult.data.next_action !== null
        ? JSON.stringify(statusResult.data.next_action)
        : null;

    await updateOrderPaymentState({
      orderId: order.id,
      shopId: shop.id,
      paymentStatus: mapped,
      paymentNextAction: mapped === "PAID" ? null : nextAction,
    });

    await logAudit({
      action: "ORDER_PAYMENT_CHECKED",
      userId: user.id,
      shopId: shop.id,
      entity: "order",
      entityId: orderId,
      ip: await getClientIp(),
    });

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/commandes");
    revalidatePath(`/dashboard/commandes/${orderId}`);
    redirect(`/dashboard/commandes/${orderId}?ok=paiement`);
  } catch (error) {
    const message =
      error instanceof MonerailsError ? error.message : "Vérification Monerails impossible.";
    redirect(`/dashboard/commandes/${orderId}?erreur=${encodeURIComponent(message)}`);
  }
}

/** Relance d'une collection Mobile Money pour une commande impayée ou échouée. */
export async function retryOrderPaymentAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();
  const orderId = String(formData.get("orderId") ?? "");
  const operator = String(formData.get("operator") ?? "ORANGE").trim().toUpperCase() || "ORANGE";

  if (!isUuid(orderId)) {
    redirect("/dashboard/commandes?erreur=Commande%20introuvable");
  }

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.shopId, shop.id)))
    .limit(1);

  if (!order) redirect("/dashboard/commandes?erreur=Commande%20introuvable");
  if (order.paymentStatus === "PAID") {
    redirect(`/dashboard/commandes/${orderId}?ok=paiement`);
  }

  const monerails = createMonerailsService();
  try {
    const res = await monerails.createCollection(
      {
        amount: order.total,
        currency: shop.currency === "FCFA" ? "XOF" : shop.currency,
        country: shop.country || "BF",
        phone: order.customerPhone,
        operator,
        client_reference: order.number,
        metadata: { orderId: order.id, shopId: shop.id },
      },
      {
        idempotencyKey: `order-collection-retry-${order.id}-${Date.now()}`,
        shopId: shop.id,
        orderId: order.id,
      },
    );

    await updateOrderPaymentState({
      orderId: order.id,
      shopId: shop.id,
      paymentStatus: mapCollectionStatus(res.data.status),
      paymentReference: res.data.id,
      paymentNextAction: res.data.next_action ? JSON.stringify(res.data.next_action) : null,
    });

    await logAudit({
      action: "ORDER_PAYMENT_RETRIED",
      userId: user.id,
      shopId: shop.id,
      entity: "order",
      entityId: orderId,
      ip: await getClientIp(),
    });

    revalidatePath("/dashboard/commandes");
    revalidatePath(`/dashboard/commandes/${orderId}`);
    redirect(`/dashboard/commandes/${orderId}?ok=paiement`);
  } catch (error) {
    const message =
      error instanceof MonerailsError ? error.message : "Relance Monerails impossible.";
    redirect(`/dashboard/commandes/${orderId}?erreur=${encodeURIComponent(message)}`);
  }
}
