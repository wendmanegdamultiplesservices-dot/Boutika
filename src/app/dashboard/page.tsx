import type { Metadata } from "next";
import Link from "next/link";

import { createShopAction } from "@/app/actions/shop";
import { Alert, Field, SubmitButton } from "@/components/form";
import { formatFcfa } from "@/lib/validation";
import { activeSessionCount } from "@/server/auth";
import { getShopContext } from "@/server/current-user";
import { listOrdersForShop } from "@/server/orders";
import { getShopStats } from "@/server/stats";

export const metadata: Metadata = { title: "Tableau de bord" };
export const dynamic = "force-dynamic";

function formatDate(date: Date | null): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatShortDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default async function DashboardHome({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const { user, shop } = await getShopContext();
  const { ok, erreur } = await searchParams;
  const firstName = user.name.split(" ")[0] || user.name;
  const sessions = await activeSessionCount(user.id);

  if (!shop) {
    return (
      <div className="space-y-5">
        {erreur ? <Alert>{erreur}</Alert> : null}
        <section>
          <h1 className="text-2xl font-bold tracking-tight">Bonjour, {firstName}</h1>
          <p className="mt-1 text-sm text-muted">
            Compte créé le {formatDate(user.createdAt)}.
          </p>
        </section>

        <section className="rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-lg font-semibold">Crée ta boutique</h2>
          <p className="mt-1 text-sm text-muted">
            Ce compte n&apos;a pas encore de boutique. Renseigne son nom : l&apos;adresse publique
            sera générée automatiquement.
          </p>
          <form action={createShopAction} className="mt-4 space-y-4">
            <Field label="Nom de la boutique" name="shopName" placeholder="Chez Aminata" />
            <Field
              label="Numéro WhatsApp (optionnel)"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required={false}
              placeholder="+226 70 00 00 00"
            />
            <SubmitButton>Créer ma boutique</SubmitButton>
          </form>
        </section>
      </div>
    );
  }

  const [stats, recentOrders] = await Promise.all([
    getShopStats(shop.id),
    listOrdersForShop(shop.id).then((orders) => orders.slice(0, 5)),
  ]);

  const maxDaily = Math.max(...stats.last7Days.map((day) => day.revenue), 1);

  const cards = [
    { label: "CA du mois", value: formatFcfa(stats.monthRevenue), hint: "hors commandes annulées" },
    { label: "Commandes du mois", value: String(stats.monthOrders), hint: `${stats.newOrders} à traiter` },
    { label: "Panier moyen", value: formatFcfa(stats.averageBasket), hint: "sur le mois" },
    { label: "Produits actifs", value: String(stats.activeProducts), hint: `${stats.outOfStockCount} en rupture` },
  ];

  return (
    <div className="space-y-5">
      {ok === "mot-de-passe" ? (
        <Alert tone="success">Mot de passe mis à jour. Les autres appareils ont été déconnectés.</Alert>
      ) : null}
      {erreur ? <Alert>{erreur}</Alert> : null}

      <section className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Bonjour, {firstName}</h1>
          <p className="mt-1 text-sm text-muted">
            {shop.name} · essai jusqu&apos;au {formatDate(shop.trialEndsAt)}
          </p>
        </div>
        <Link
          href={`/boutique/${shop.slug}`}
          className="rounded-xl border border-sand bg-white px-4 py-2.5 text-sm font-medium text-forest hover:border-forest"
        >
          Voir ma boutique
        </Link>
      </section>

      <section className="grid grid-cols-2 gap-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-sand bg-white p-4">
            <p className="text-xs text-muted">{card.label}</p>
            <p className="mt-1 text-lg font-bold tracking-tight">{card.value}</p>
            <p className="mt-0.5 text-[11px] text-muted">{card.hint}</p>
          </div>
        ))}
      </section>

      {stats.monthOrders > 0 ||
      stats.deliveredRevenue > 0 ||
      stats.last7Days.some((day) => day.revenue > 0) ? (
        <section className="rounded-2xl border border-sand bg-white p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
              7 derniers jours
            </h2>
            <p className="text-xs text-muted">encaissé (livré) : {formatFcfa(stats.deliveredRevenue)}</p>
          </div>
          <ul className="mt-4 flex items-end justify-between gap-2" aria-hidden>
            {stats.last7Days.map((day) => (
              <li key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="text-[10px] text-muted">
                  {day.revenue > 0 ? formatFcfa(day.revenue).replace(" FCFA", "") : ""}
                </span>
                <span
                  className="w-full rounded-t bg-forest/80"
                  style={{ height: `${Math.max(4, Math.round((day.revenue / maxDaily) * 80))}px` }}
                />
                <span className="text-[10px] text-muted">{day.label}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Total 7 jours :{" "}
            {formatFcfa(stats.last7Days.reduce((sum, day) => sum + day.revenue, 0))}
          </p>
        </section>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Meilleures ventes
          </h2>
          {stats.topProducts.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Aucune vente enregistrée pour l&apos;instant.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {stats.topProducts.map((product) => (
                <li key={product.name} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{product.name}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {product.quantity} × · {formatFcfa(product.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Marge estimée du mois
          </h2>
          {stats.marginCoverageRate === 0 ? (
            <p className="mt-2 text-sm text-muted">
              Renseigne le prix d&apos;achat de tes produits pour connaître ta marge réelle.
            </p>
          ) : (
            <>
              <p className="mt-2 text-lg font-bold text-forest">{formatFcfa(stats.monthMargin)}</p>
              <p className="mt-1 text-xs text-muted">
                Estimation sur {stats.marginCoverageRate} % des articles vendus (ceux dont le prix
                d&apos;achat est renseigné).
              </p>
            </>
          )}
          <Link
            href="/dashboard/produits"
            className="mt-3 inline-block text-sm font-semibold text-forest underline underline-offset-2"
          >
            Gérer mes produits
          </Link>
        </div>
      </section>

      {stats.lowStock.length > 0 ? (
        <section className="rounded-2xl border border-amber/40 bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Stock à surveiller
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            {stats.lowStock.map((product) => (
              <li key={product.id} className="flex items-center justify-between gap-2">
                <Link
                  href={`/dashboard/produits/${product.id}`}
                  className="truncate text-forest underline underline-offset-2"
                >
                  {product.name}
                </Link>
                <span className={product.stock === 0 ? "text-xs font-medium text-red-700" : "text-xs text-muted"}>
                  {product.stock === 0 ? "rupture" : `${product.stock} restant`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-2xl border border-sand bg-white p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            Dernières commandes
          </h2>
          <Link
            href="/dashboard/commandes"
            className="text-xs font-medium text-forest underline underline-offset-2"
          >
            Tout voir
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            Aucune commande encore. Partage le lien de ta boutique sur WhatsApp pour commencer.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-sand">
            {recentOrders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/dashboard/commandes/${order.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{order.customerName}</span>
                    <span className="block font-mono text-[11px] text-muted">{order.number}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold">{formatFcfa(order.total)}</span>
                    <span className="block text-[11px] text-muted">
                      {formatShortDate(order.createdAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Sécurité</h2>
        <p className="mt-2 text-sm text-muted">
          {sessions} session{sessions > 1 ? "s" : ""} active{sessions > 1 ? "s" : ""} · rôle{" "}
          <span className="font-medium text-ink">{user.role}</span>
        </p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <Link href="/mot-de-passe" className="font-semibold text-forest underline underline-offset-2">
            Changer mon mot de passe
          </Link>
          <Link href="/dashboard/reglages" className="font-semibold text-forest underline underline-offset-2">
            Réglages de la boutique
          </Link>
        </div>
      </section>
    </div>
  );
}
