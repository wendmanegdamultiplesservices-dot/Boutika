import type { Metadata } from "next";
import Link from "next/link";

import { Alert } from "@/components/form";
import { formatFcfa } from "@/lib/validation";
import { requireShopContext } from "@/server/current-user";
import { countOrdersByStatus, listOrdersForShop } from "@/server/orders";
import type { OrderStatus } from "@/db/schema";

export const metadata: Metadata = { title: "Commandes" };
export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<OrderStatus, string> = {
  NOUVELLE: "Nouvelle",
  CONFIRMEE: "Confirmée",
  EXPEDIEE: "Expédiée",
  LIVREE: "Livrée",
  ANNULEE: "Annulée",
};

const STATUS_STYLES: Record<OrderStatus, string> = {
  NOUVELLE: "bg-amber/15 text-amber-900",
  CONFIRMEE: "bg-blue-50 text-blue-800",
  EXPEDIEE: "bg-indigo-50 text-indigo-800",
  LIVREE: "bg-emerald-50 text-emerald-800",
  ANNULEE: "bg-sand text-muted",
};

const FILTERS: Array<{ value: OrderStatus | "TOUTES"; label: string }> = [
  { value: "TOUTES", label: "Toutes" },
  { value: "NOUVELLE", label: "Nouvelles" },
  { value: "CONFIRMEE", label: "Confirmées" },
  { value: "EXPEDIEE", label: "Expédiées" },
  { value: "LIVREE", label: "Livrées" },
  { value: "ANNULEE", label: "Annulées" },
];

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string; q?: string; erreur?: string }>;
}) {
  const { shop } = await requireShopContext();
  const { statut, q, erreur } = await searchParams;

  const status = FILTERS.some((filter) => filter.value === statut)
    ? (statut as OrderStatus | "TOUTES")
    : "TOUTES";

  const orders = await listOrdersForShop(shop.id, {
    status: status === "TOUTES" ? undefined : status,
    search: q,
  });
  const counts = await countOrdersByStatus(shop.id);
  const totalRevenue = orders
    .filter((order) => order.status !== "ANNULEE")
    .reduce((sum, order) => sum + order.total, 0);

  const exportParams = new URLSearchParams();
  if (status !== "TOUTES") exportParams.set("statut", status);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Commandes</h1>
          <p className="mt-1 text-sm text-muted">
            {counts.NOUVELLE ?? 0} nouvelle{(counts.NOUVELLE ?? 0) > 1 ? "s" : ""} ·{" "}
            {orders.length} affichée{orders.length > 1 ? "s" : ""} ·{" "}
            {formatFcfa(totalRevenue)} sur la sélection
          </p>
        </div>
        <a
          href={`/dashboard/commandes/export${exportParams.toString() ? `?${exportParams.toString()}` : ""}`}
          className="rounded-xl border border-sand bg-white px-4 py-2.5 text-sm font-medium text-forest hover:border-forest"
        >
          Exporter en CSV
        </a>
      </div>

      {erreur ? <Alert>{erreur}</Alert> : null}

      <div className="-mx-1 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((filter) => {
          const active = filter.value === status;
          const params = new URLSearchParams();
          if (filter.value !== "TOUTES") params.set("statut", filter.value);
          if (q) params.set("q", q);
          const href = `/dashboard/commandes${params.toString() ? `?${params.toString()}` : ""}`;

          return (
            <Link
              key={filter.value}
              href={href}
              className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-medium ${
                active
                  ? "bg-forest text-cream"
                  : "border border-sand bg-white text-muted hover:text-forest"
              }`}
            >
              {filter.label}
              {filter.value !== "TOUTES" && counts[filter.value]
                ? ` (${counts[filter.value]})`
                : ""}
            </Link>
          );
        })}
      </div>

      <form method="get" className="flex gap-2">
        {status !== "TOUTES" ? <input type="hidden" name="statut" value={status} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Numéro, nom ou téléphone…"
          className="w-full rounded-xl border border-sand bg-white px-4 py-3 text-base
                     placeholder:text-muted/60 focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl border border-sand bg-white px-4 py-3 text-sm font-medium text-forest"
        >
          Chercher
        </button>
      </form>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sand bg-white p-8 text-center">
          <p className="text-base font-medium">Aucune commande</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Partage le lien de ta boutique : les commandes envoyées par tes clientes
            apparaîtront ici, immédiatement.
          </p>
          <Link
            href={`/boutique/${shop.slug}`}
            className="mt-4 inline-block rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-cream"
          >
            Voir ma boutique
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/dashboard/commandes/${order.id}`}
                className="block rounded-2xl border border-sand bg-white p-4 hover:border-forest/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-muted">{order.number}</p>
                    <p className="mt-0.5 truncate text-sm font-semibold">{order.customerName}</p>
                    <p className="text-xs text-muted">{order.customerPhone}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[order.status]}`}
                    >
                      {STATUS_LABELS[order.status]}
                    </span>
                    <p className="mt-1.5 text-sm font-semibold">{formatFcfa(order.total)}</p>
                  </div>
                </div>
                <p className="mt-2 text-xs text-muted">
                  {formatDate(order.createdAt)} · {order.itemCount} article
                  {order.itemCount > 1 ? "s" : ""}
                  {order.paymentMethod === "MOBILE_MONEY"
                    ? ` · Mobile Money (${
                        order.paymentStatus === "PAID"
                          ? "payée"
                          : order.paymentStatus === "FAILED"
                            ? "échouée"
                            : order.paymentStatus === "EXPIRED"
                              ? "expirée"
                              : "en attente"
                      })`
                    : ""}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
