import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { authorizeOrderOtpAction } from "@/app/actions/orders";
import { Alert, Field, SubmitButton } from "@/components/form";
import { getOrderByNumberForShop } from "@/server/orders";
import { getPublicShop } from "@/server/repositories/products";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Commande envoyée", robots: { index: false } };

const NUMBER_PATTERN = /^BOU-\d{4}-\d{6}$/;

type NextActionInfo = {
  type?: string;
  message?: string;
  ussd_code?: string;
};

function parseNextAction(raw: string | null): NextActionInfo | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as NextActionInfo;
  } catch {
    return null;
  }
}

export default async function ThankYouPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ commande?: string; ok?: string; erreur?: string }>;
}) {
  const { slug } = await params;
  const { commande, ok, erreur } = await searchParams;

  const shop = await getPublicShop(slug);
  if (!shop) notFound();

  // On n'affiche que ce qui correspond exactement au format d'un numéro :
  // impossible d'injecter du texte arbitraire dans la page.
  const number = commande && NUMBER_PATTERN.test(commande) ? commande : null;
  const order = number ? await getOrderByNumberForShop(shop.slug, number) : null;
  const nextAction = order ? parseNextAction(order.paymentNextAction) : null;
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

        {ok === "otp" ? (
          <div className="mt-4 text-left">
            <Alert tone="success">Code vérifié. Statut du paiement mis à jour.</Alert>
          </div>
        ) : null}

        {erreur ? (
          <div className="mt-4 text-left">
            <Alert>{erreur}</Alert>
          </div>
        ) : null}

        {order?.paymentMethod === "MOBILE_MONEY" ? (
          <div className="mt-4 rounded-xl border border-sand bg-cream/60 p-4 text-left text-sm">
            <p className="font-semibold text-ink">
              Paiement Mobile Money :{" "}
              {order.paymentStatus === "PAID"
                ? "Confirmé"
                : order.paymentStatus === "FAILED"
                  ? "Échoué (paiement à la livraison possible)"
                  : order.paymentStatus === "EXPIRED"
                    ? "Expiré"
                    : "En attente de validation"}
            </p>
            {nextAction?.message ? (
              <p className="mt-1 text-xs text-muted">{nextAction.message}</p>
            ) : null}
            {nextAction?.ussd_code ? (
              <p className="mt-1 font-mono text-xs text-forest">
                Code USSD : {nextAction.ussd_code}
              </p>
            ) : null}

            {order.paymentStatus === "PENDING" && nextAction?.type === "otp" ? (
              <form action={authorizeOrderOtpAction} className="mt-3 space-y-3">
                <input type="hidden" name="shopSlug" value={shop.slug} />
                <input type="hidden" name="orderNumber" value={order.number} />
                <Field
                  label="Code OTP reçu par SMS"
                  name="otp"
                  inputMode="numeric"
                  placeholder="123456"
                />
                <SubmitButton>Valider le paiement</SubmitButton>
              </form>
            ) : null}
          </div>
        ) : (
          <p className="mt-4 text-sm leading-relaxed text-muted">
            {shop.name} va te contacter sur le numéro indiqué pour confirmer la livraison. Le
            paiement se fait à la réception.
          </p>
        )}

        {whatsappNumber ? (
          <a
            href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
              number
                ? `Bonjour, je viens de commander (${number}).`
                : "Bonjour, je viens de passer une commande.",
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
