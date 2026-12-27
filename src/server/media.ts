import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { media, productImages, products } from "@/db/schema";

/**
 * Stockage des photos.
 *
 * V1 : les octets sont stockés en base (`media.data`). Avantages : aucune
 * dépendance externe, testable, déployable sans compte de stockage.
 * Inconvénient : la base grossit (~100 Ko par photo compressée).
 * Le jour où l'on passe à Vercel Blob ou Cloudflare R2, SEUL ce module change.
 */

/** Refus au-delà de 2 Mo (filet de sécurité pour le parcours sans JavaScript). */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Taille maximale enregistrée : une photo compressée doit tenir largement dessous. */
export const MAX_STORED_BYTES = 700 * 1024;

const MIME_SIGNATURES: Array<{ mime: string; signature: number[] }> = [
  { mime: "image/webp", signature: [0x52, 0x49, 0x46, 0x46] }, // RIFF
  { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  { mime: "image/png", signature: [0x89, 0x50, 0x4e, 0x47] },
];

/** Détecte le vrai type d'image à partir des octets, sans faire confiance au client. */
export function detectImageMime(buffer: Buffer): string | null {
  for (const { mime, signature } of MIME_SIGNATURES) {
    if (signature.every((byte, index) => buffer[index] === byte)) return mime;
  }
  return null;
}

/** Décode une data URL (`data:image/webp;base64,...`) envoyée par le navigateur. */
export function parseDataUrl(input: string): { mime: string; buffer: Buffer } | null {
  const match = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(input.trim());
  if (!match) return null;

  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) return null;

  return { mime: match[1], buffer };
}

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
  const previous = await db
    .select({ mediaId: productImages.mediaId })
    .from(productImages)
    .where(eq(productImages.productId, productId));

  await db.delete(productImages).where(eq(productImages.productId, productId));
  await db.insert(productImages).values({ productId, mediaId, position: 0 });

  const obsolete = previous.map((row) => row.mediaId).filter((id) => id !== mediaId);
  if (obsolete.length > 0) {
    await db.delete(media).where(and(inArray(media.id, obsolete), eq(media.shopId, shopId)));
  }
}

/** Supprime une photo précise, uniquement si elle appartient bien à la boutique. */
export async function deleteMediaById(mediaId: string, shopId: string): Promise<void> {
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
  const rows = await db
    .select({ mediaId: productImages.mediaId })
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .limit(1);
  return rows[0]?.mediaId ?? null;
}
