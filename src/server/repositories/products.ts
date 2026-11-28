import { and, asc, eq } from "drizzle-orm";

import { db } from "@/db";
import { productImages, products, type Product } from "@/db/schema";

/**
 * Accès produits — TOUJOURS filtré par `shopId`.
 *
 * Règle du projet : aucune requête produit ne part d'un identifiant fourni par
 * le client. Le `shopId` provient uniquement de la session (voir
 * `requireShopContext`). Un produit d'une autre boutique est donc invisible :
 * la fonction renvoie `null`, et l'appelant répond 404.
 */

export async function listProductsForShop(shopId: string): Promise<Product[]> {
  return db
    .select()
    .from(products)
    .where(eq(products.shopId, shopId))
    .orderBy(asc(products.createdAt));
}

export async function getProductForShop(shopId: string, productId: string): Promise<Product | null> {
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.id, productId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function listProductImages(productId: string) {
  return db
    .select()
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .orderBy(asc(productImages.position));
}
