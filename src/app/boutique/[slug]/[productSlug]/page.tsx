import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatFcfa } from "@/lib/validation";
import { getPublicProduct } from "@/server/repositories/products";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ slug: string; productSlug: string }> };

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

export default async function PublicProductPage({ params }: PageProps) {
  const { slug, productSlug } = await params;
  const row = await getPublicProduct(slug, productSlug);
  if (!row) notFound();

  const { product, shop } = row;
  const promo = product.compareAtPrice && product.compareAtPrice > product.price;
  const pageUrl = `${process.env.APP_URL ?? ""}/boutique/${shop.slug}/${product.slug}`;
  const whatsappNumber = shop.whatsapp?.replace(/[^0-9]/g, "");

  const whatsappMessage = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Bonjour ${shop.name}, je suis intéressé(e) par « ${product.name} » (${formatFcfa(product.price)}) : ${pageUrl}`,
      )}`
    : null;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-5 py-6">
      <Link
        href={`/boutique/${shop.slug}`}
        className="text-sm text-muted underline underline-offset-2"
      >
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
            {product.stock > 0 ? (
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

          <div className="mt-6 space-y-3">
            {whatsappMessage && product.stock > 0 ? (
              <a
                href={whatsappMessage}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded-xl bg-forest px-4 py-3 text-center text-base font-semibold text-cream hover:bg-forest-soft"
              >
                Contacter la boutique sur WhatsApp
              </a>
            ) : null}

            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${product.name} — ${pageUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl border border-sand px-4 py-3 text-center text-base font-medium text-forest"
            >
              Partager ce produit
            </a>
          </div>

          <p className="mt-4 text-center text-xs text-muted">
            La commande en ligne arrive à la prochaine étape. Pour l&apos;instant, contacte
            directement la boutique.
          </p>
        </div>
      </div>
    </main>
  );
}
