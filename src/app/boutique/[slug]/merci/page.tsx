import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getPublicShop } from "@/server/repositories/products";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Commande envoyée", robots: { index: false } };

const NUMBER_PATTERN = /^BOU-\d{4}-\d{6}$/;

export default async function ThankYouPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ commande?: string }>;
}) {
  const { slug } = await params;
  const { commande } = await searchParams;

  const shop = await getPublicShop(slug);
  if (!shop) notFound();

  // On n'affiche que ce qui correspond exactement au format d'un numéro :
  // impossible d'injecter du texte arbitraire dans la page.
  const number = commande && NUMBER_PATTERN.test(commande) ? commande : null;
  const whatsappNumber = shop.whatsapp?.replace(/[^0-9]/g, "");

  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-5 py-10">
      <div className="rounded-2xl border border-sand bg-white p-6 text-center">
        <div
          aria-hidden
          className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-50 text-2xl"
        >
          ✅
        </div>

        <h1 className="mt-4 text-xl font-bold tracking-tight">Commande envoyée</h1>

        {number ? (
          <p className="mt-2 text-sm text-muted">
            Ton numéro de commande :{" "}
            <span className="font-mono font-semibold text-ink">{number}</span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">Ta commande a bien été enregistrée.</p>
        )}

        <p className="mt-4 text-sm leading-relaxed text-muted">
          {shop.name} va te contacter sur le numéro indiqué pour confirmer la livraison. Le
          paiement se fait à la réception.
        </p>

        {whatsappNumber ? (
          <a
            href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
              number ? `Bonjour, je viens de commander (${number}).` : "Bonjour, je viens de passer une commande.",
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 block rounded-xl bg-forest px-4 py-3 text-base font-semibold text-cream"
          >
            Écrire à la boutique sur WhatsApp
          </a>
        ) : null}

        <Link
          href={`/boutique/${shop.slug}`}
          className="mt-3 block rounded-xl border border-sand px-4 py-3 text-base font-medium text-ink"
        >
          Retour à la boutique
        </Link>
      </div>
    </main>
  );
}
