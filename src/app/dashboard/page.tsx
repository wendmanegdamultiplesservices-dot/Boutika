import type { Metadata } from "next";

import { createShopAction } from "@/app/actions/shop";
import { Alert, Field, SubmitButton } from "@/components/form";
import { activeSessionCount } from "@/server/auth";
import { getShopContext } from "@/server/current-user";

export const metadata: Metadata = { title: "Tableau de bord" };

function formatDate(date: Date | null): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default async function DashboardHome({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const { user, shop } = await getShopContext();
  const { ok, erreur } = await searchParams;
  const sessions = await activeSessionCount(user.id);
  const firstName = user.name.split(" ")[0] || user.name;

  return (
    <div className="space-y-5">
      {ok === "mot-de-passe" ? (
        <Alert tone="success">Mot de passe mis à jour. Les autres appareils ont été déconnectés.</Alert>
      ) : null}
      {erreur ? <Alert>{erreur}</Alert> : null}

      <section>
        <h1 className="text-2xl font-bold tracking-tight">Bonjour, {firstName}</h1>
        <p className="mt-1 text-sm text-muted">
          Compte créé le {formatDate(user.createdAt)}
          {shop?.trialEndsAt ? ` · Essai jusqu'au ${formatDate(shop.trialEndsAt)}` : null}.
        </p>
      </section>

      {!shop ? (
        <section className="rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-lg font-semibold">Crée ta boutique</h2>
          <p className="mt-1 text-sm text-muted">
            Ce compte n&apos;a pas encore de boutique. Renseigne son nom : l&apos;adresse
            publique sera générée automatiquement.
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
              hint="Utilisé plus tard pour les confirmations de commande."
            />
            <SubmitButton>Créer ma boutique</SubmitButton>
          </form>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-sand bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Ma boutique</h2>
            <p className="mt-2 text-lg font-semibold">{shop.name}</p>
            <p className="mt-1 text-sm text-muted">
              Adresse publique prévue :{" "}
              <span className="font-mono text-ink">/boutique/{shop.slug}</span>
            </p>
            <a
              href={`/boutique/${shop.slug}`}
              className="mt-3 inline-block text-sm font-semibold text-forest underline underline-offset-2"
            >
              Voir ma boutique publique
            </a>
          </div>

          <div className="rounded-2xl border border-sand bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Sécurité</h2>
            <p className="mt-2 text-sm text-muted">
              {sessions} session{sessions > 1 ? "s" : ""} active{sessions > 1 ? "s" : ""} sur ce compte.
            </p>
            <p className="mt-1 text-sm text-muted">
              Rôle : <span className="font-medium text-ink">{user.role}</span>
            </p>
            <a
              href="/mot-de-passe"
              className="mt-3 inline-block text-sm font-semibold text-forest underline underline-offset-2"
            >
              Changer mon mot de passe
            </a>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Où en est la construction
        </h2>
        <ul className="mt-3 space-y-2 text-sm">
          <li className="flex gap-3">
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-forest" />
            <span>Comptes, connexion et sessions sécurisées — opérationnel</span>
          </li>
          <li className="flex gap-3">
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-forest" />
            <span>Isolation entre boutiques — opérationnel et testé</span>
          </li>
          <li className="flex gap-3">
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-forest" />
            <span>Produits, photos compressées et boutique publique — opérationnel</span>
          </li>
          <li className="flex gap-3">
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-forest" />
            <span>Commandes, statuts et export CSV — opérationnel</span>
          </li>
          <li className="flex gap-3">
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-amber" />
            <span>Statistiques et réglages — phase 4</span>
          </li>
        </ul>
      </section>
    </div>
  );
}
