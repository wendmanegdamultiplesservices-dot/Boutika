"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db } from "@/db";
import { shops } from "@/db/schema";
import { ensureUniqueSlug, isReservedSlug } from "@/lib/slug";
import {
  firstIssue,
  formDataToObject,
  normalizePhone,
  shopSettingsSchema,
  shopSlugSchema,
} from "@/lib/validation";
import { logAudit } from "@/server/audit";
import { getClientIp } from "@/server/session-cookie";
import { requireShopContext, requireUser } from "@/server/current-user";
import { getShopForUser } from "@/server/auth";

const createShopSchema = z.object({
  shopName: z
    .string()
    .trim()
    .min(2, "Le nom de la boutique doit contenir au moins 2 caractères")
    .max(60, "Le nom de la boutique est trop long"),
  whatsapp: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((value, ctx) => {
      if (!value) return null;
      const normalized = normalizePhone(value);
      if (!normalized) {
        ctx.addIssue({ code: "custom", message: "Numéro WhatsApp invalide" });
        return z.NEVER;
      }
      return normalized;
    }),
});

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

/**
 * Création de la boutique pour un compte qui n'en a pas encore
 * (cas du compte administrateur créé par le seed).
 */
export async function createShopAction(formData: FormData): Promise<void> {
  const { user } = await requireUser();

  if (user.mustChangePassword) redirect("/mot-de-passe");

  const existing = await getShopForUser(user.id);
  if (existing) redirect("/dashboard");

  const parsed = createShopSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(`/dashboard?erreur=${encodeURIComponent(firstIssue(parsed.error))}`);
  }

  const slug = await ensureUniqueSlug(parsed.data.shopName, async (candidate) => {
    const rows = await db.select({ id: shops.id }).from(shops).where(eq(shops.slug, candidate)).limit(1);
    return rows.length > 0;
  });

  const [shop] = await db
    .insert(shops)
    .values({
      ownerId: user.id,
      name: parsed.data.shopName,
      slug,
      whatsapp: parsed.data.whatsapp,
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    })
    .returning();

  await logAudit({
    action: "SHOP_CREATED",
    userId: user.id,
    shopId: shop.id,
    entity: "shop",
    entityId: shop.id,
    ip: await getClientIp(),
  });

  redirect("/dashboard");
}

export async function updateShopAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();

  const parsed = shopSettingsSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(`/dashboard/reglages?erreur=${encodeURIComponent(firstIssue(parsed.error))}`);
  }

  await db
    .update(shops)
    .set({
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      whatsapp: parsed.data.whatsapp ?? null,
      city: parsed.data.city ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(shops.id, shop.id), eq(shops.ownerId, user.id)));

  await logAudit({
    action: "SHOP_UPDATED",
    userId: user.id,
    shopId: shop.id,
    entity: "shop",
    entityId: shop.id,
    ip: await getClientIp(),
  });

  revalidatePath(`/boutique/${shop.slug}`);
  revalidatePath("/dashboard");
  redirect("/dashboard/reglages?ok=infos");
}

export async function updateSlugAction(formData: FormData): Promise<void> {
  const { user, shop } = await requireShopContext();

  const parsed = shopSlugSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) {
    redirect(`/dashboard/reglages?erreur=${encodeURIComponent(firstIssue(parsed.error))}`);
  }

  const slug = parsed.data.slug;

  if (isReservedSlug(slug)) {
    redirect(
      `/dashboard/reglages?erreur=${encodeURIComponent("Cette adresse est réservée par l'application.")}`,
    );
  }

  if (slug === shop.slug) {
    redirect("/dashboard/reglages?ok=adresse");
  }

  const taken = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.slug, slug))
    .limit(1);

  if (taken.length > 0) {
    redirect(
      `/dashboard/reglages?erreur=${encodeURIComponent("Cette adresse est déjà utilisée par une autre boutique.")}`,
    );
  }

  const previousSlug = shop.slug;

  try {
    await db
      .update(shops)
      .set({ slug, updatedAt: new Date() })
      .where(and(eq(shops.id, shop.id), eq(shops.ownerId, user.id)));
  } catch (error) {
    if (isUniqueViolation(error)) {
      redirect(
        `/dashboard/reglages?erreur=${encodeURIComponent("Cette adresse est déjà utilisée par une autre boutique.")}`,
      );
    }
    throw error;
  }

  await logAudit({
    action: "SHOP_SLUG_CHANGED",
    userId: user.id,
    shopId: shop.id,
    entity: "shop",
    entityId: shop.id,
    ip: await getClientIp(),
  });

  revalidatePath(`/boutique/${previousSlug}`);
  revalidatePath(`/boutique/${slug}`);
  redirect("/dashboard/reglages?ok=adresse");
}
