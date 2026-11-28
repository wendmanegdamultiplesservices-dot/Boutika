import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { deleteProductAction } from "@/app/actions/products";
import { requireShopContext } from "@/server/current-user";
import { getProductForShop } from "@/server/repositories/products";

export const metadata: Metadata = { title: "Supprimer un produit" };

/**
 * Confirmation en deux étapes (et non un simple bouton « Supprimer ») :
 * une suppression ne doit jamais partir d'un clic accidentel, et cette page
 * fonctionne sans JavaScript.
 */
export default async function DeleteProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { shop } = await requireShopContext();
  const { id } = await params;

  const product = await getProductForShop(shop.id, id);
  if (!product) notFound();

  return (
    <div className="mx-auto max-w-md space-y-5">
      <Link
        href={`/dashboard/produits/${product.id}`}
        className="text-sm text-muted underline underline-offset-2"
      >
        ← Annuler
      </Link>

      <div className="rounded-2xl border border-red-200 bg-white p-5">
        <h1 className="text-lg font-bold text-red-900">Supprimer « {product.name} » ?</h1>
        <p className="mt-2 text-sm text-muted">
          Cette action est définitive. Le produit disparaîtra immédiatement de ta boutique
          publique, ainsi que sa photo.
        </p>

        <form action={deleteProductAction} className="mt-5 space-y-3">
          <input type="hidden" name="productId" value={product.id} />
          <button
            type="submit"
            className="w-full rounded-xl bg-red-700 px-4 py-3 text-base font-semibold text-white hover:bg-red-800"
          >
            Oui, supprimer définitivement
          </button>
        </form>

        <Link
          href={`/dashboard/produits/${product.id}`}
          className="mt-3 block rounded-xl border border-sand px-4 py-3 text-center text-base font-medium text-ink"
        >
          Non, conserver le produit
        </Link>
      </div>
    </div>
  );
}
