"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db } from "@/db";
import { shops } from "@/db/schema";
import { ensureUniqueSlug } from "@/lib/slug";
import { firstIssue, formDataToObject } from "@/lib/validation";
import { logAudit } from "@/server/audit";
import { getClientIp } from "@/server/session-cookie";
import { requireUser } from "@/server/current-user";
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
    .transform((value) => (value ? value : null)),
});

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
