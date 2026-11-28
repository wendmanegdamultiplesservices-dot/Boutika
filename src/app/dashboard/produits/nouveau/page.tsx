import type { Metadata } from "next";
import Link from "next/link";

import { createProductAction } from "@/app/actions/products";
import { Alert } from "@/components/form";
import { ProductForm } from "@/components/product-form";
import { requireShopContext } from "@/server/current-user";

export const metadata: Metadata = { title: "Nouveau produit" };

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  await requireShopContext();
  const { erreur } = await searchParams;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/dashboard/produits" className="text-sm text-muted underline underline-offset-2">
          ← Mes produits
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Nouveau produit</h1>
      </div>

      {erreur ? <Alert>{erreur}</Alert> : null}

      <div className="rounded-2xl border border-sand bg-white p-5">
        <ProductForm action={createProductAction} submitLabel="Ajouter le produit" />
      </div>
    </div>
  );
}
