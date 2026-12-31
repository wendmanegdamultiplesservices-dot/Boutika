"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { firstIssue, formDataToObject, isUuid, productSchema } from "@/lib/validation";
import { logAudit } from "@/server/audit";
import {
  createProduct,
  deleteProduct,
  getProductForShop,
  updateProduct,
} from "@/server/repositories/products";
import {
  attachImageToProduct,
  deleteMediaById,
  getPrimaryMediaId,
  parseDataUrl,
  removeProductImages,
  storeMedia,
} from "@/server/media";
import { requireShopContext } from "@/server/current-user";
import { getClientIp } from "@/server/session-cookie";

const PHOTO_ERRORS: Record<string, string> = {
  TOO_LARGE: "Photo trop lourde (700 Ko maximum après compression). Reprends une photo plus légère.",
  BAD_FORMAT: "Format non reconnu. Utilise une image JPEG, PNG ou WebP.",
};

const PHOTO_INVALID =
  "Photo illisible ou trop lourde (2 Mo maximum). Réessaie avec une autre image.";

/**
 * Récupère la photo du formulaire, soit :
 *  - `photo` : data URL WebP/JPEG déjà compressée par le navigateur (chemin normal) ;
 *  - `photoFile` : fichier brut (parcours sans JavaScript).
 * Renvoie un identifiant média, `null` si aucune photo, ou un message d'erreur.
 */
async function savePhoto(
  shopId: string,
  formData: FormData,
): Promise<{ mediaId: string | null } | { error: string }> {
  const width = Number(formData.get("photoWidth")) || null;
  const height = Number(formData.get("photoHeight")) || null;

  const dataUrl = formData.get("photo");
  if (typeof dataUrl === "string" && dataUrl.length > 0) {
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) return { error: PHOTO_INVALID };

    const stored = await storeMedia(shopId, { buffer: parsed.buffer, width, height });
    if (!stored.ok) return { error: PHOTO_ERRORS[stored.error] };
    return { mediaId: stored.id };
  }

  const file = formData.get("photoFile");
  if (file instanceof File && file.size > 0) {
    if (file.size > 2 * 1024 * 1024) return { error: PHOTO_ERRORS.TOO_LARGE };
    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await storeMedia(shopId, { buffer, width, height });
    if (!stored.ok) return { error: PHOTO_ERRORS[stored.error] };
    return { mediaId: stored.id };
  }

  return { mediaId: null };
}

export async function createProductAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();

  const parsed = productSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(`/dashboard/produits/nouveau?erreur=${encodeURIComponent(firstIssue(parsed.error))}`);
  }

  const photo = await savePhoto(shop.id, formData);
  if ("error" in photo) {
    redirect(`/dashboard/produits/nouveau?erreur=${encodeURIComponent(photo.error)}`);
  }

  const product = await createProduct(shop.id, parsed.data);
  if (photo.mediaId) await attachImageToProduct(product.id, photo.mediaId, shop.id);

  await logAudit({
    action: "PRODUCT_CREATED",
    userId: user.id,
    shopId: shop.id,
    entity: "product",
    entityId: product.id,
    ip: await getClientIp(),
  });

  revalidatePath(`/boutique/${shop.slug}`);
  redirect("/dashboard/produits?ok=cree");
}

export async function updateProductAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();
  const productId = String(formData.get("productId") ?? "");
  if (!isUuid(productId)) redirect("/dashboard/produits?erreur=Produit%20introuvable");

  const existing = await getProductForShop(shop.id, productId);
  if (!existing) redirect("/dashboard/produits?erreur=Produit%20introuvable");

  const parsed = productSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(
      `/dashboard/produits/${productId}?erreur=${encodeURIComponent(firstIssue(parsed.error))}`,
    );
  }

  const removePhotoFlag = formData.get("removePhoto");
  const shouldRemovePhoto = removePhotoFlag === "on" || removePhotoFlag === "true";

  const photo = await savePhoto(shop.id, formData);
  if ("error" in photo) {
    redirect(`/dashboard/produits/${productId}?erreur=${encodeURIComponent(photo.error)}`);
  }

  const updated = await updateProduct(shop.id, productId, parsed.data);
  if (!updated) redirect("/dashboard/produits?erreur=Produit%20introuvable");

  if (photo.mediaId) {
    await attachImageToProduct(productId, photo.mediaId, shop.id);
  } else if (shouldRemovePhoto) {
    await removeProductImages(productId, shop.id);
  }

  await logAudit({
    action: "PRODUCT_UPDATED",
    userId: user.id,
    shopId: shop.id,
    entity: "product",
    entityId: productId,
    ip: await getClientIp(),
  });

  revalidatePath(`/boutique/${shop.slug}`);
  redirect("/dashboard/produits?ok=modifie");
}

export async function deleteProductAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();
  const productId = String(formData.get("productId") ?? "");
  if (!isUuid(productId)) redirect("/dashboard/produits?erreur=Produit%20introuvable");

  // La photo doit être supprimée explicitement : la cascade n'efface que le lien
  // produit→photo, pas la photo elle-même (sinon fuite de stockage).
  const mediaId = await getPrimaryMediaId(productId);
  const deleted = await deleteProduct(shop.id, productId);
  if (deleted && mediaId) await deleteMediaById(mediaId, shop.id);
  if (!deleted) redirect("/dashboard/produits?erreur=Produit%20introuvable");

  await logAudit({
    action: "PRODUCT_DELETED",
    userId: user.id,
    shopId: shop.id,
    entity: "product",
    entityId: productId,
    ip: await getClientIp(),
  });

  revalidatePath(`/boutique/${shop.slug}`);
  redirect("/dashboard/produits?ok=supprime");
}
