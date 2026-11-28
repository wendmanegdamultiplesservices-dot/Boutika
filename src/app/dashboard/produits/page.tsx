import type { Metadata } from "next";
import Link from "next/link";

import { Alert } from "@/components/form";
import { requireShopContext } from "@/server/current-user";
import { listProductsForShop } from "@/server/repositories/products";
import { formatFcfa } from "@/lib/validation";

export const metadata: Metadata = { title: "Mes produits" };
export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  cree: "Produit ajouté. Il est visible sur ta boutique publique.",
  modifie: "Produit mis à jour.",
  supprime: "Produit supprimé.",
};

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const { shop } = await requireShopContext();
  const { ok, erreur } = await searchParams;
  const products = await listProductsForShop(shop.id);
  const activeProducts = products.filter((product) => product.isActive);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mes produits</h1>
          <p className="mt-1 text-sm text-muted">
            {products.length} produit{products.length > 1 ? "s" : ""} ·{" "}
            {activeProducts.length} visible{activeProducts.length > 1 ? "s" : ""} sur la boutique
          </p>
        </div>
        <Link
          href="/dashboard/produits/nouveau"
          className="rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-cream hover:bg-forest-soft"
        >
          + Ajouter un produit
        </Link>
      </div>

      {ok && MESSAGES[ok] ? <Alert tone="success">{MESSAGES[ok]}</Alert> : null}
      {erreur ? <Alert>{erreur}</Alert> : null}

      {activeProducts.length > 0 ? (
        <p className="text-sm text-muted">
          Ta vitrine est en ligne :{" "}
          <Link
            href={`/boutique/${shop.slug}`}
            className="font-medium text-forest underline underline-offset-2"
          >
            /boutique/{shop.slug}
          </Link>
        </p>
      ) : null}

      {products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sand bg-white p-8 text-center">
          <p className="text-base font-medium">Aucun produit pour l&apos;instant</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Ajoute ton premier produit : il apparaîtra immédiatement sur ta boutique publique, avec
            son prix et sa photo.
          </p>
          <Link
            href="/dashboard/produits/nouveau"
            className="mt-4 inline-block rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-cream"
          >
            Ajouter mon premier produit
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {products.map((product) => (
            <li
              key={product.id}
              className="flex items-start gap-4 rounded-2xl border border-sand bg-white p-4"
            >
              <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-sand/40">
                {product.imageMediaId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/media/${product.imageMediaId}`}
                    alt=""
                    width={64}
                    height={64}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span aria-hidden className="text-xl">
                    🛍️
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold">{product.name}</p>
                  {product.isActive ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                      visible
                    </span>
                  ) : (
                    <span className="rounded-full bg-sand px-2 py-0.5 text-[11px] font-medium text-muted">
                      masqué
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm">
                  <span className="font-medium">{formatFcfa(product.price)}</span>
                  {product.compareAtPrice ? (
                    <span className="ml-2 text-xs text-muted line-through">
                      {formatFcfa(product.compareAtPrice)}
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Stock : {product.stock}
                  {product.stock === 0 ? " (rupture)" : ""}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-2">
                <Link
                  href={`/dashboard/produits/${product.id}`}
                  className="rounded-lg border border-sand px-3 py-1.5 text-xs font-medium text-forest hover:border-forest"
                >
                  Modifier
                </Link>
                {product.isActive ? (
                  <Link
                    href={`/boutique/${shop.slug}/${product.slug}`}
                    className="text-xs text-muted underline underline-offset-2"
                  >
                    Voir
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
