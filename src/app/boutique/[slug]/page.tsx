import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatFcfa } from "@/lib/validation";
import { getPublicShop, listPublicProducts } from "@/server/repositories/products";
import { resolvePublicBaseUrl } from "@/server/request-url";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const shop = await getPublicShop(slug);
  if (!shop) return { title: "Boutique introuvable" };

  return {
    title: shop.name,
    description: shop.description ?? `Découvrez les produits de ${shop.name} sur Boutika.`,
    openGraph: {
      title: shop.name,
      description: shop.description ?? `Découvrez les produits de ${shop.name}.`,
      url: `/boutique/${shop.slug}`,
      type: "website",
    },
    alternates: { canonical: `/boutique/${shop.slug}` },
  };
}

export default async function PublicShopPage({ params }: PageProps) {
  const { slug } = await params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();

  const [products, baseUrl] = await Promise.all([
    listPublicProducts(shop.id),
    resolvePublicBaseUrl(),
  ]);
  const shopUrl = `${baseUrl}/boutique/${shop.slug}`;
  const whatsappShare = `https://wa.me/?text=${encodeURIComponent(`Découvre ma boutique ${shop.name} : ${shopUrl}`)}`;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-5 py-8">
      <header className="rounded-2xl bg-forest p-6 text-cream">
        <p className="text-xs font-semibold uppercase tracking-wider text-cream/70">Boutique</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{shop.name}</h1>
        {shop.description ? (
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-cream/85">{shop.description}</p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href={whatsappShare}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-cream px-4 py-2 text-sm font-semibold text-forest"
          >
            Partager sur WhatsApp
          </a>
          {shop.whatsapp ? (
            <a
              href={`https://wa.me/${shop.whatsapp.replace(/[^0-9]/g, "")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-cream/40 px-4 py-2 text-sm font-medium text-cream"
            >
              Écrire à la boutique
            </a>
          ) : null}
        </div>
      </header>

      <section className="mt-6">
        {products.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sand bg-white p-8 text-center">
            <p className="text-base font-medium">La boutique prépare ses produits</p>
            <p className="mt-1 text-sm text-muted">Reviens bientôt pour découvrir les articles.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {products.map((product) => {
              const promo = product.compareAtPrice && product.compareAtPrice > product.price;
              return (
                <li key={product.id}>
                  <Link
                    href={`/boutique/${shop.slug}/${product.slug}`}
                    className="block h-full overflow-hidden rounded-2xl border border-sand bg-white"
                  >
                    <div className="aspect-square w-full bg-sand/40">
                      {product.imageMediaId ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/media/${product.imageMediaId}`}
                          alt={product.name}
                          width={400}
                          height={400}
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="grid size-full place-items-center text-3xl" aria-hidden>
                          🛍️
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-2 text-sm font-medium leading-snug">{product.name}</p>
                      <p className="mt-1.5 text-sm font-semibold text-forest">
                        {formatFcfa(product.price)}
                      </p>
                      {promo ? (
                        <p className="text-xs text-muted line-through">
                          {formatFcfa(product.compareAtPrice ?? 0)}
                        </p>
                      ) : null}
                      {product.stock === 0 ? (
                        <p className="mt-1 text-xs font-medium text-red-700">Rupture de stock</p>
                      ) : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <footer className="mt-10 border-t border-sand pt-5 text-xs text-muted">
        Boutique propulsée par Boutika · {shop.city ?? "Burkina Faso"}
      </footer>
    </main>
  );
}
