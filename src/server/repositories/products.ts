import { and, asc, desc, eq, ne, sql } from "drizzle-orm";

import { db } from "@/db";
import { productImages, products, shops, type Product } from "@/db/schema";
import { slugify } from "@/lib/slug";
import { isUuid, type ProductInput } from "@/lib/validation";

/**
 * Accès produits — TOUJOURS filtré par `shopId` pour l'espace commerçant.
 *
 * Règle du projet : aucune requête produit ne part d'un identifiant fourni par
 * le client. Le `shopId` provient uniquement de la session (voir
 * `requireShopContext`). Un produit d'une autre boutique est donc invisible :
 * la fonction renvoie `null`, et l'appelant répond 404.
 */

export type ProductWithImage = Product & { imageMediaId: string | null };

const withImageSelection = {
  id: products.id,
  shopId: products.shopId,
  name: products.name,
  slug: products.slug,
  description: products.description,
  price: products.price,
  compareAtPrice: products.compareAtPrice,
  costPrice: products.costPrice,
  stock: products.stock,
  isActive: products.isActive,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
  imageMediaId: productImages.mediaId,
};

export async function listProductsForShop(shopId: string): Promise<ProductWithImage[]> {
  return db
    .select(withImageSelection)
    .from(products)
    .leftJoin(productImages, eq(productImages.productId, products.id))
    .where(eq(products.shopId, shopId))
    .orderBy(desc(products.createdAt));
}

export async function getProductForShop(
  shopId: string,
  productId: string,
): Promise<ProductWithImage | null> {
  // Garde-fou : un identifiant absent ou mal formé ne doit jamais atteindre SQL.
  if (!isUuid(shopId) || !isUuid(productId)) return null;

  const rows = await db
    .select(withImageSelection)
    .from(products)
    .leftJoin(productImages, eq(productImages.productId, products.id))
    .where(and(eq(products.shopId, shopId), eq(products.id, productId)))
    .limit(1);

  return rows[0] ?? null;
}

/** Slug unique DANS la boutique (deux boutiques peuvent avoir « sac-en-cuir »). */
export async function ensureProductSlug(
  shopId: string,
  name: string,
  excludeProductId?: string,
): Promise<string> {
  const root = slugify(name, 60);
  let candidate = root;
  let suffix = 2;

  for (;;) {
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .where(
        excludeProductId
          ? and(
              eq(products.shopId, shopId),
              eq(products.slug, candidate),
              ne(products.id, excludeProductId),
            )
          : and(eq(products.shopId, shopId), eq(products.slug, candidate)),
      )
      .limit(1);

    if (rows.length === 0) return candidate;

    const suffixText = `-${suffix}`;
    candidate = `${root.slice(0, 60 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
}

export async function createProduct(shopId: string, input: ProductInput): Promise<Product> {
  const slug = await ensureProductSlug(shopId, input.name);

  const [product] = await db
    .insert(products)
    .values({
      shopId,
      name: input.name,
      slug,
      description: input.description ?? null,
      price: input.price,
      compareAtPrice: input.compareAtPrice ?? null,
      costPrice: input.costPrice ?? null,
      stock: input.stock,
      isActive: input.isActive,
    })
    .returning();

  return product;
}

export async function updateProduct(
  shopId: string,
  productId: string,
  input: ProductInput,
): Promise<Product | null> {
  if (!isUuid(shopId) || !isUuid(productId)) return null;

  const existing = await getProductForShop(shopId, productId);
  if (!existing) return null;

  const slug =
    existing.name === input.name
      ? existing.slug
      : await ensureProductSlug(shopId, input.name, productId);

  const [updated] = await db
    .update(products)
    .set({
      name: input.name,
      slug,
      description: input.description ?? null,
      price: input.price,
      compareAtPrice: input.compareAtPrice ?? null,
      costPrice: input.costPrice ?? null,
      stock: input.stock,
      isActive: input.isActive,
      updatedAt: new Date(),
    })
    .where(and(eq(products.shopId, shopId), eq(products.id, productId)))
    .returning();

  return updated ?? null;
}

export async function deleteProduct(shopId: string, productId: string): Promise<boolean> {
  if (!isUuid(shopId) || !isUuid(productId)) return false;

  const deleted = await db
    .delete(products)
    .where(and(eq(products.shopId, shopId), eq(products.id, productId)))
    .returning({ id: products.id });

  return deleted.length > 0;
}

/* ────────────────────────── Lecture publique ────────────────────────────── */

export async function getPublicShop(slug: string) {
  const rows = await db.select().from(shops).where(eq(shops.slug, slug)).limit(1);
  return rows[0] ?? null;
}

/** Vitrine publique : uniquement les produits actifs de CETTE boutique. */
export async function listPublicProducts(shopId: string): Promise<ProductWithImage[]> {
  return db
    .select(withImageSelection)
    .from(products)
    .leftJoin(productImages, eq(productImages.productId, products.id))
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true)))
    .orderBy(asc(products.createdAt));
}

/** Fiche produit publique : 404 si le produit est masqué, même avec le bon slug. */
export async function getPublicProduct(shopSlug: string, productSlug: string) {
  const rows = await db
    .select({
      shop: shops,
      product: withImageSelection,
    })
    .from(products)
    .innerJoin(shops, eq(shops.id, products.shopId))
    .leftJoin(productImages, eq(productImages.productId, products.id))
    .where(
      and(
        eq(shops.slug, shopSlug),
        eq(products.slug, productSlug),
        eq(products.isActive, true),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

/** Compte les produits actifs d'une boutique (vitrine vide ou non). */
export async function countPublicProducts(shopId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(products)
    .where(and(eq(products.shopId, shopId), eq(products.isActive, true)));
  return row?.total ?? 0;
}
