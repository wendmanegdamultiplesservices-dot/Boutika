import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  checkOrderPaymentAction,
  retryOrderPaymentAction,
  updateOrderStatusAction,
} from "@/app/actions/orders";
import { Alert } from "@/components/form";
import { formatFcfa, isUuid } from "@/lib/validation";
import type { OrderStatus } from "@/db/schema";
import { requireShopContext } from "@/server/current-user";
import { ALLOWED_TRANSITIONS, getOrderForShop } from "@/server/orders";

export const metadata: Metadata = { title: "Commande" };
export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<OrderStatus, string> = {
  NOUVELLE: "Nouvelle",
  CONFIRMEE: "Confirmée",
  EXPEDIEE: "Expédiée",
  LIVREE: "Livrée",
  ANNULEE: "Annulée",
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: "Paiement à la livraison",
  PENDING: "Mobile Money en attente",
  PAID: "Mobile Money payé",
  FAILED: "Mobile Money échoué",
  EXPIRED: "Mobile Money expiré",
};

const NEXT_ACTIONS: Record<OrderStatus, Array<{ status: OrderStatus; label: string; tone: string }>> = {
  NOUVELLE: [
    { status: "CONFIRMEE", label: "Confirmer la commande", tone: "bg-forest text-cream" },
    { status: "ANNULEE", label: "Annuler", tone: "border border-red-200 text-red-800" },
  ],
  CONFIRMEE: [
    { status: "EXPEDIEE", label: "Marquer expédiée", tone: "bg-forest text-cream" },
    { status: "ANNULEE", label: "Annuler", tone: "border border-red-200 text-red-800" },
  ],
  EXPEDIEE: [
    { status: "LIVREE", label: "Marquer livrée", tone: "bg-forest text-cream" },
    { status: "ANNULEE", label: "Annuler", tone: "border border-red-200 text-red-800" },
  ],
  LIVREE: [],
  ANNULEE: [],
};

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const { shop } = await requireShopContext();
  const { id } = await params;
  const { ok, erreur } = await searchParams;

  if (!isUuid(id)) notFound();

  const data = await getOrderForShop(shop.id, id);
  if (!data) notFound();

  const { order, items } = data;
  const actions = NEXT_ACTIONS[order.status];
  const customerWhatsapp = order.customerPhone.replace(/[^0-9]/g, "");
  const whatsappText = encodeURIComponent(
    `Bonjour ${order.customerName}, votre commande ${order.number} chez ${shop.name} (${formatFcfa(order.total)}) est bien enregistrée. Nous vous contactons pour la livraison.`,
  );

  return (
    <div className="space-y-5">
      <Link href="/dashboard/commandes" className="text-sm text-muted underline underline-offset-2">
        ← Commandes
      </Link>

      {ok === "statut" ? <Alert tone="success">Statut mis à jour.</Alert> : null}
      {ok === "paiement" ? <Alert tone="success">Statut du paiement actualisé.</Alert> : null}
      {erreur ? <Alert>{erreur}</Alert> : null}

      <div className="rounded-2xl border border-sand bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-xs text-muted">{order.number}</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight">{order.customerName}</h1>
            <p className="mt-0.5 text-sm text-muted">{order.customerPhone}</p>
          </div>
          <span className="rounded-full bg-sand px-3 py-1 text-xs font-medium">
            {STATUS_LABELS[order.status]}
          </span>
        </div>

        <p className="mt-3 text-xs text-muted">Reçue le {formatDateTime(order.createdAt)}</p>

        <dl className="mt-4 space-y-2 text-sm">
          {order.city ? (
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-muted">Ville</dt>
              <dd>{order.city}</dd>
            </div>
          ) : null}
          {order.address ? (
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-muted">Adresse</dt>
              <dd>{order.address}</dd>
            </div>
          ) : null}
          {order.note ? (
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 text-muted">Précision</dt>
              <dd className="whitespace-pre-line">{order.note}</dd>
            </div>
          ) : null}
        </dl>

        {customerWhatsapp ? (
          <a
            href={`https://wa.me/${customerWhatsapp}?text=${whatsappText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 block rounded-xl border border-forest px-4 py-3 text-center text-sm font-semibold text-forest"
          >
            Contacter la cliente sur WhatsApp
          </a>
        ) : null}
      </div>

      <div className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Paiement ({order.paymentMethod === "MOBILE_MONEY" ? "Monerails" : "Livraison"})
        </h2>
        <p className="mt-2 text-sm font-medium text-ink">
          {PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}
        </p>
        {order.paymentReference ? (
          <p className="mt-1 font-mono text-xs text-muted">Réf. : {order.paymentReference}</p>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          {order.paymentReference ? (
            <form action={checkOrderPaymentAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button
                type="submit"
                className="rounded-xl border border-sand px-4 py-2 text-xs font-medium text-forest hover:border-forest"
              >
                Vérifier le statut Monerails
              </button>
            </form>
          ) : null}
          {order.paymentStatus !== "PAID" && order.status !== "ANNULEE" ? (
            <form action={retryOrderPaymentAction} className="flex items-center gap-2">
              <input type="hidden" name="orderId" value={order.id} />
              <select
                name="operator"
                defaultValue="ORANGE"
                aria-label="Opérateur Mobile Money"
                className="rounded-xl border border-sand bg-white px-3 py-2 text-xs"
              >
                <option value="ORANGE">Orange Money</option>
                <option value="MOOV">Moov Money</option>
                <option value="WAVE">Wave</option>
                <option value="MTN">MTN MoMo</option>
                <option value="TMONEY">TMoney</option>
              </select>
              <button
                type="submit"
                className="rounded-xl border border-forest px-4 py-2 text-xs font-medium text-forest"
              >
                Demander un paiement Mobile Money
              </button>
            </form>
          ) : null}
        </div>
      </div>

      <div className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Articles</h2>
        <ul className="mt-3 divide-y divide-sand">
          {items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
              <div>
                <p className="font-medium">{item.nameSnapshot}</p>
                <p className="text-xs text-muted">
                  {formatFcfa(item.unitPrice)} × {item.quantity}
                </p>
              </div>
              <p className="font-semibold">{formatFcfa(item.unitPrice * item.quantity)}</p>
            </li>
          ))}
        </ul>

        <dl className="mt-3 space-y-1 border-t border-sand pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Sous-total</dt>
            <dd>{formatFcfa(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Livraison</dt>
            <dd>{order.deliveryFee === 0 ? "À convenir" : formatFcfa(order.deliveryFee)}</dd>
          </div>
          <div className="flex justify-between text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatFcfa(order.total)}</dd>
          </div>
        </dl>
      </div>

      {actions.length > 0 ? (
        <div className="rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Faire avancer la commande
          </h2>
          <div className="mt-3 space-y-2">
            {actions.map((action) =>
              action.status === "ANNULEE" ? (
                <details key={action.status} className="rounded-xl border border-red-200 p-3">
                  <summary className="cursor-pointer list-none text-center text-sm font-semibold text-red-800">
                    Annuler la commande…
                  </summary>
                  <p className="mt-2 text-xs text-muted">
                    Cette action est définitive et remet les articles en stock.
                  </p>
                  <form action={updateOrderStatusAction} className="mt-2">
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="status" value="ANNULEE" />
                    <button
                      type="submit"
                      className="w-full rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white"
                    >
                      Oui, annuler définitivement
                    </button>
                  </form>
                </details>
              ) : (
                <form key={action.status} action={updateOrderStatusAction}>
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="status" value={action.status} />
                  <button
                    type="submit"
                    className={`w-full rounded-xl px-4 py-3 text-sm font-semibold ${action.tone}`}
                  >
                    {action.label}
                  </button>
                </form>
              ),
            )}
          </div>
          <p className="mt-3 text-xs text-muted">
            Prochaines étapes possibles :{" "}
            {ALLOWED_TRANSITIONS[order.status].map((status) => STATUS_LABELS[status]).join(", ") ||
              "aucune (commande terminée)"}
            . Une annulation remet le stock en boutique.
          </p>
        </div>
      ) : (
        <p className="rounded-2xl border border-sand bg-white p-4 text-sm text-muted">
          Cette commande est {order.status === "LIVREE" ? "livrée" : "annulée"} : elle ne peut
          plus changer de statut.
        </p>
      )}
    </div>
  );
}
