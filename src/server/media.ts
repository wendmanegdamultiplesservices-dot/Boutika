import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { media, productImages, products } from "@/db/schema";
import {
  detectImageMime,
  MAX_STORED_BYTES,
  MAX_UPLOAD_BYTES,
  parseDataUrl,
} from "@/lib/media-validation";
import { isUuid } from "@/lib/validation";

export { detectImageMime, MAX_STORED_BYTES, MAX_UPLOAD_BYTES, parseDataUrl };

export type MediaInput = {
  buffer: Buffer;
  width?: number | null;
  height?: number | null;
};

/** Valide puis enregistre une photo pour une boutique donnée. */
export async function storeMedia(
  shopId: string,
  input: MediaInput,
): Promise<{ ok: true; id: string } | { ok: false; error: "TOO_LARGE" | "BAD_FORMAT" }> {
  if (!isUuid(shopId)) return { ok: false, error: "BAD_FORMAT" };
  if (input.buffer.length > MAX_UPLOAD_BYTES || input.buffer.length > MAX_STORED_BYTES) {
    return { ok: false, error: "TOO_LARGE" };
  }

  const mimeType = detectImageMime(input.buffer);
  if (!mimeType) return { ok: false, error: "BAD_FORMAT" };

  const [row] = await db
    .insert(media)
    .values({
      shopId,
      mimeType,
      width: input.width ?? null,
      height: input.height ?? null,
      sizeBytes: input.buffer.length,
      data: input.buffer,
    })
    .returning({ id: media.id });

  return { ok: true, id: row.id };
}

/**
 * Associe une photo à un produit et supprime l'ancienne (pas de fuite de stockage).
 * `shopId` est vérifié pour qu'on ne puisse jamais effacer la photo d'une autre boutique.
 */
export async function attachImageToProduct(
  productId: string,
  mediaId: string,
  shopId: string,
): Promise<void> {
  if (!isUuid(productId) || !isUuid(mediaId) || !isUuid(shopId)) return;

  await db.transaction(async (tx) => {
    const previous = await tx
      .select({ mediaId: productImages.mediaId })
      .from(productImages)
      .where(eq(productImages.productId, productId));

    await tx.delete(productImages).where(eq(productImages.productId, productId));
    await tx.insert(productImages).values({ productId, mediaId, position: 0 });

    const obsolete = previous.map((row) => row.mediaId).filter((id) => id !== mediaId);
    if (obsolete.length > 0) {
      await tx.delete(media).where(and(inArray(media.id, obsolete), eq(media.shopId, shopId)));
    }
  });
}

/** Supprime la ou les photos rattachées à un produit de cette boutique. */
export async function removeProductImages(productId: string, shopId: string): Promise<void> {
  if (!isUuid(productId) || !isUuid(shopId)) return;

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ mediaId: productImages.mediaId })
      .from(productImages)
      .innerJoin(products, eq(products.id, productImages.productId))
      .where(and(eq(productImages.productId, productId), eq(products.shopId, shopId)));

    const mediaIds = rows.map((row) => row.mediaId);
    if (mediaIds.length === 0) return;

    await tx.delete(productImages).where(eq(productImages.productId, productId));
    await tx.delete(media).where(and(inArray(media.id, mediaIds), eq(media.shopId, shopId)));
  });
}

/** Supprime une photo précise, uniquement si elle appartient bien à la boutique. */
export async function deleteMediaById(mediaId: string, shopId: string): Promise<void> {
  if (!isUuid(mediaId) || !isUuid(shopId)) return;
  await db.delete(media).where(and(eq(media.id, mediaId), eq(media.shopId, shopId)));
}

export type ServableMedia = {
  mimeType: string;
  data: Buffer;
  isPublic: boolean;
  shopId: string;
};

/**
 * Récupère une photo avec sa règle d'accès :
 * - produit visible → publique ;
 * - produit masqué → réservée au propriétaire de la boutique.
 */
export async function getServableMedia(mediaId: string): Promise<ServableMedia | null> {
  if (!isUuid(mediaId)) return null;

  const rows = await db
    .select({
      mimeType: media.mimeType,
      data: media.data,
      shopId: media.shopId,
      isActive: products.isActive,
    })
    .from(media)
    .innerJoin(productImages, eq(productImages.mediaId, media.id))
    .innerJoin(products, eq(products.id, productImages.productId))
    .where(and(eq(media.id, mediaId)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    mimeType: row.mimeType,
    data: row.data,
    isPublic: row.isActive,
    shopId: row.shopId,
  };
}

export async function getPrimaryMediaId(productId: string): Promise<string | null> {
  if (!isUuid(productId)) return null;

  const rows = await db
    .select({ mediaId: productImages.mediaId })
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .limit(1);
  return rows[0]?.mediaId ?? null;
}
