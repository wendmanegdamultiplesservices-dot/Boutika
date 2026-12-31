import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { placeOrderAction } from "@/app/actions/orders";
import { Alert, SubmitButton } from "@/components/form";
import { formatFcfa } from "@/lib/validation";
import { getPublicProduct } from "@/server/repositories/products";
import { resolvePublicBaseUrl } from "@/server/request-url";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string; productSlug: string }>;
  searchParams: Promise<{ erreur?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, productSlug } = await params;
  const row = await getPublicProduct(slug, productSlug);
  if (!row) return { title: "Produit introuvable" };

  return {
    title: `${row.product.name} — ${row.shop.name}`,
    description: row.product.description ?? `${row.product.name} disponible chez ${row.shop.name}.`,
    openGraph: {
      title: row.product.name,
      description: row.product.description ?? undefined,
      type: "website",
      url: `/boutique/${row.shop.slug}/${row.product.slug}`,
    },
    alternates: { canonical: `/boutique/${row.shop.slug}/${row.product.slug}` },
  };
}

export default async function PublicProductPage({ params, searchParams }: PageProps) {
  const { slug, productSlug } = await params;
  const { erreur } = await searchParams;

  const [row, baseUrl] = await Promise.all([
    getPublicProduct(slug, productSlug),
    resolvePublicBaseUrl(),
  ]);
  if (!row) notFound();

  const { product, shop } = row;
  const promo = product.compareAtPrice && product.compareAtPrice > product.price;
  const pageUrl = `${baseUrl}/boutique/${shop.slug}/${product.slug}`;
  const whatsappNumber = shop.whatsapp?.replace(/[^0-9]/g, "");
  const available = product.stock > 0;
  // Jeton unique par affichage : une double soumission ne crée qu'une commande.
  const submissionToken = crypto.randomUUID();

  const whatsappMessage = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Bonjour ${shop.name}, je suis intéressé(e) par « ${product.name} » (${formatFcfa(product.price)}) : ${pageUrl}`,
      )}`
    : null;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-5 py-6">
      <Link href={`/boutique/${shop.slug}`} className="text-sm text-muted underline underline-offset-2">
        ← {shop.name}
      </Link>

      <div className="mt-4 overflow-hidden rounded-2xl border border-sand bg-white">
        <div className="aspect-square w-full bg-sand/40">
          {product.imageMediaId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/media/${product.imageMediaId}`}
              alt={product.name}
              width={800}
              height={800}
              className="size-full object-cover"
              decoding="async"
            />
          ) : (
            <div className="grid size-full place-items-center text-5xl" aria-hidden>
              🛍️
            </div>
          )}
        </div>

        <div className="p-5">
          <h1 className="text-xl font-bold tracking-tight">{product.name}</h1>

          <p className="mt-2 flex flex-wrap items-baseline gap-2">
            <span className="text-2xl font-bold text-forest">{formatFcfa(product.price)}</span>
            {promo ? (
              <span className="text-sm text-muted line-through">
                {formatFcfa(product.compareAtPrice ?? 0)}
              </span>
            ) : null}
          </p>

          <p className="mt-2 text-sm">
            {available ? (
              <span className="text-emerald-800">En stock ({product.stock})</span>
            ) : (
              <span className="font-medium text-red-700">Rupture de stock</span>
            )}
          </p>

          {product.description ? (
            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-muted">
              {product.description}
            </p>
          ) : null}
        </div>
      </div>

      {erreur ? (
        <div className="mt-5">
          <Alert>{erreur}</Alert>
        </div>
      ) : null}

      {available ? (
        <section className="mt-5 rounded-2xl border border-sand bg-white p-5">
          <h2 className="text-lg font-semibold">Commander</h2>
          <p className="mt-1 text-sm text-muted">
            Choisis ton mode de paiement : à la livraison ou par Mobile Money.
          </p>

          <form action={placeOrderAction} className="mt-4 space-y-4">
            <input type="hidden" name="shopSlug" value={shop.slug} />
            <input type="hidden" name="productSlug" value={product.slug} />
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="submissionToken" value={submissionToken} />
            {/* Champ piège invisible : rempli uniquement par les robots. */}
            <div aria-hidden className="hidden">
              <label htmlFor="website">Ne pas remplir</label>
              <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
            </div>

            <div>
              <label htmlFor="quantity" className="block text-sm font-medium text-ink">
                Quantité
              </label>
              <input
                id="quantity"
                name="quantity"
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.min(50, product.stock)}
                defaultValue={1}
                required
                className="mt-1.5 w-24 rounded-xl border border-sand bg-white px-4 py-3 text-base
                           focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
              />
            </div>

            <FormInput label="Ton nom" name="customerName" autoComplete="name" placeholder="Aminata O." />
            <FormInput
              label="Téléphone (WhatsApp / Mobile Money)"
              name="customerPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="70 12 34 56"
              hint="Sert à te joindre pour la livraison et pour le paiement Mobile Money si sélectionné."
            />

            <fieldset className="space-y-2 rounded-xl border border-sand p-3.5">
              <legend className="px-1 text-sm font-medium text-ink">Mode de paiement</legend>
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="CASH_ON_DELIVERY"
                  defaultChecked
                  className="mt-1 size-4 text-forest focus:ring-forest"
                />
                <span>
                  <span className="font-medium">Paiement à la livraison</span>
                  <span className="block text-xs text-muted">Tu paies à la réception du colis.</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="MOBILE_MONEY"
                  className="mt-1 size-4 text-forest focus:ring-forest"
                />
                <span>
                  <span className="font-medium">Mobile Money (via Monerails)</span>
                  <span className="block text-xs text-muted">
                    Orange Money, Moov Money, Wave ou MTN selon l&apos;opérateur choisi.
                  </span>
                </span>
              </label>

              <div className="pt-1 pl-6">
                <label htmlFor="mobileMoneyOperator" className="block text-xs font-medium text-muted">
                  Opérateur (si paiement Mobile Money)
                </label>
                <select
                  id="mobileMoneyOperator"
                  name="mobileMoneyOperator"
                  defaultValue="ORANGE"
                  className="mt-1 w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm
                             focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
                >
                  <option value="ORANGE">Orange Money</option>
                  <option value="MOOV">Moov Money</option>
                  <option value="WAVE">Wave</option>
                  <option value="MTN">MTN MoMo</option>
                  <option value="TMONEY">TMoney</option>
                </select>
              </div>
            </fieldset>

            <FormInput
              label="Ville (optionnel)"
              name="city"
              required={false}
              autoComplete="address-level2"
              placeholder="Ouagadougou"
            />
            <FormInput
              label="Adresse / repère (optionnel)"
              name="address"
              required={false}
              autoComplete="street-address"
              placeholder="Quartier, rue, repère…"
            />

            <div>
              <label htmlFor="note" className="block text-sm font-medium text-ink">
                Précision (optionnel)
              </label>
              <textarea
                id="note"
                name="note"
                rows={2}
                maxLength={500}
                placeholder="Taille, couleur, heure de livraison…"
                className="mt-1.5 w-full rounded-xl border border-sand bg-white px-4 py-3 text-base
                           placeholder:text-muted/60 focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
              />
            </div>

            <SubmitButton>Envoyer ma commande</SubmitButton>
          </form>

          <p className="mt-3 text-center text-xs text-muted">
            Commande sécurisée et suivie directement par la boutique.
          </p>
        </section>
      ) : null}

      <div className="mt-5 space-y-3">
        {whatsappMessage ? (
          <a
            href={whatsappMessage}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-xl border border-forest px-4 py-3 text-center text-base font-medium text-forest"
          >
            Poser une question sur WhatsApp
          </a>
        ) : null}

        <a
          href={`https://wa.me/?text=${encodeURIComponent(`${product.name} — ${pageUrl}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-xl border border-sand px-4 py-3 text-center text-base font-medium text-muted"
        >
          Partager ce produit
        </a>
      </div>
    </main>
  );
}

function FormInput({
  label,
  name,
  type = "text",
  required = true,
  placeholder,
  autoComplete,
  inputMode,
  hint,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "tel" | "numeric" | "email";
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        aria-describedby={hint ? `${name}-hint` : undefined}
        className="mt-1.5 w-full rounded-xl border border-sand bg-white px-4 py-3 text-base
                   placeholder:text-muted/60 focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
      />
      {hint ? (
        <p id={`${name}-hint`} className="mt-1.5 text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
