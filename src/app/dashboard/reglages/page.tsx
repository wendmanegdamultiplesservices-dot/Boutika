import type { Metadata } from "next";
import Link from "next/link";

import { updateShopAction, updateSlugAction } from "@/app/actions/shop";
import { Alert, Field, SubmitButton } from "@/components/form";
import { requireShopContext } from "@/server/current-user";

export const metadata: Metadata = { title: "Réglages de la boutique" };

export default async function ShopSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const { shop } = await requireShopContext();
  const { ok, erreur } = await searchParams;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Réglages de la boutique</h1>
        <p className="mt-1 text-sm text-muted">
          Adresse publique actuelle :{" "}
          <Link
            href={`/boutique/${shop.slug}`}
            className="font-mono text-forest underline underline-offset-2"
          >
            /boutique/{shop.slug}
          </Link>
        </p>
      </div>

      {ok === "infos" ? <Alert tone="success">Informations de la boutique enregistrées.</Alert> : null}
      {ok === "adresse" ? <Alert tone="success">Adresse publique mise à jour.</Alert> : null}
      {erreur ? <Alert>{erreur}</Alert> : null}

      <section className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Informations visibles par les clientes
        </h2>

        <form action={updateShopAction} className="mt-4 space-y-4">
          <Field label="Nom de la boutique" name="name" defaultValue={shop.name} />
          <div>
            <label htmlFor="field-description" className="block text-sm font-medium text-ink">
              Description (optionnelle)
            </label>
            <textarea
              id="field-description"
              name="description"
              rows={3}
              maxLength={400}
              defaultValue={shop.description ?? ""}
              placeholder="Ce que tu vends, ta zone de livraison…"
              className="mt-1.5 w-full rounded-xl border border-sand bg-white px-4 py-3 text-base
                         placeholder:text-muted/60 focus:border-forest focus:outline-none
                         focus:ring-2 focus:ring-forest/20"
            />
          </div>
          <Field
            label="Numéro WhatsApp (optionnel)"
            name="whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required={false}
            defaultValue={shop.whatsapp ?? ""}
            placeholder="70 12 34 56"
            hint="Affiche un bouton « Contacter la boutique » sur ta vitrine et sur les fiches produit."
          />
          <Field
            label="Ville (optionnelle)"
            name="city"
            required={false}
            defaultValue={shop.city ?? ""}
            placeholder="Ouagadougou"
          />
          <SubmitButton>Enregistrer</SubmitButton>
        </form>
      </section>

      <section className="rounded-2xl border border-sand bg-white p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Adresse publique
        </h2>
        <p className="mt-2 text-sm text-muted">
          Attention : si tu changes cette adresse, <strong>tous les liens déjà partagés
          cesseront de fonctionner</strong> (WhatsApp, réseaux sociaux, QR codes imprimés).
        </p>

        <form action={updateSlugAction} className="mt-4 space-y-4">
          <div>
            <label htmlFor="field-slug" className="block text-sm font-medium text-ink">
              Nouvelle adresse
            </label>
            <div className="mt-1.5 flex items-center gap-1 rounded-xl border border-sand bg-white px-3">
              <span className="shrink-0 text-sm text-muted">/boutique/</span>
              <input
                id="field-slug"
                name="slug"
                defaultValue={shop.slug}
                required
                pattern="[a-z0-9](?:[a-z0-9-]*[a-z0-9])"
                minLength={3}
                maxLength={40}
                className="w-full border-0 bg-transparent py-3 text-base focus:outline-none"
              />
            </div>
            <p className="mt-1.5 text-xs text-muted">
              Lettres minuscules, chiffres et tirets.
            </p>
          </div>
          <SubmitButton>Changer l&apos;adresse</SubmitButton>
        </form>
      </section>
    </div>
  );
}
