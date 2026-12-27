import { redirect } from "next/navigation";
import { cache } from "react";

import type { Shop, User } from "@/db/schema";
import { getShopForUser } from "./auth";
import { readSessionCookie } from "./session-cookie";
import { findSession } from "./session-store";

/**
 * Session courante, mémoïsée pour la durée d'une requête :
 * une seule requête SQL, même si plusieurs composants appellent `getSession()`.
 */
export const getSession = cache(async () => {
  const token = await readSessionCookie();
  return findSession(token);
});

/** Exige une session valide ; sinon redirige vers la connexion. */
export async function requireUser(): Promise<{ user: User; token: string }> {
  const token = await readSessionCookie();
  if (!token) redirect("/connexion");

  const session = await findSession(token);
  if (!session) redirect("/connexion");

  return { user: session.user, token };
}

export type ShopContext = { user: User; shop: Shop | null; token: string };

/**
 * Contexte du compte connecté, avec sa boutique éventuelle.
 * Le `shopId` ne vient JAMAIS du client : il est déduit de la session.
 */
export const getShopContext = cache(async (): Promise<ShopContext> => {
  const { user, token } = await requireUser();

  if (user.mustChangePassword) redirect("/mot-de-passe");

  const shop = await getShopForUser(user.id);
  return { user, shop, token };
});

/** Contexte exigeant une boutique ; sinon retour au tableau de bord (création). */
export async function requireShopContext(): Promise<ShopContext & { shop: Shop }> {
  const context = await getShopContext();
  if (!context.shop) redirect("/dashboard");
  return { ...context, shop: context.shop };
}
