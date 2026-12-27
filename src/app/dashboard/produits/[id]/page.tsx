import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { updateProductAction } from "@/app/actions/products";
import { Alert } from "@/components/form";
import { ProductForm } from "@/components/product-form";
import { requireShopContext } from "@/server/current-user";
import { getProductForShop } from "@/server/repositories/products";
import { formatFcfa } from "@/lib/validation";

export const metadata: Metadata = { title: "Modifier un produit" };

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { shop } = await requireShopContext();
  const { id } = await params;
  const { erreur } = await searchParams;

  // Le produit est cherché DANS la boutique de la session : un produit
  // appartenant à un autre commerçant renvoie 404.
  const product = await getProductForShop(shop.id, id);
  if (!product) notFound();

  const margin =
    product.costPrice !== null ? product.price - product.costPrice : null;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/dashboard/produits" className="text-sm text-muted underline underline-offset-2">
          ← Mes produits
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Modifier le produit</h1>
      </div>

      {erreur ? <Alert>{erreur}</Alert> : null}

      {margin !== null ? (
        <div className="rounded-xl border border-sand bg-white px-4 py-3 text-sm">
          Marge unitaire :{" "}
          <span className={margin >= 0 ? "font-semibold text-forest" : "font-semibold text-red-700"}>
            {formatFcfa(margin)}
          </span>
          <span className="text-muted">
            {" "}
            (prix d&apos;achat {formatFcfa(product.costPrice ?? 0)})
          </span>
        </div>
      ) : null}

      <div className="rounded-2xl border border-sand bg-white p-5">
        <ProductForm
          action={updateProductAction}
          product={product}
          submitLabel="Enregistrer les modifications"
          photoUrl={product.imageMediaId ? `/api/media/${product.imageMediaId}` : null}
        />
      </div>

      <div className="rounded-2xl border border-red-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-red-800">Supprimer ce produit</h2>
        <p className="mt-1 text-xs text-muted">
          Le produit et sa photo seront définitivement supprimés de ta boutique.
        </p>
        <Link
          href={`/dashboard/produits/${product.id}/supprimer`}
          className="mt-3 inline-block rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-800 hover:bg-red-50"
        >
          Supprimer…
        </Link>
      </div>
    </div>
  );
}
