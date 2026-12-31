import { and, count, eq, gte, sql } from "drizzle-orm";

import { db } from "@/db";
import { auditLogs, sessions, shops, users, type Shop, type User } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import { ensureUniqueSlug } from "@/lib/slug";
import type { LoginInput, RegisterInput } from "@/lib/validation";
import { logAudit } from "./audit";
import { createSession, destroyOtherSessions } from "./session-store";

/** Fenêtre et seuil de limitation des tentatives de connexion. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Tentatives échouées autorisées par email avant blocage temporaire. */
export const LOGIN_MAX_ATTEMPTS = 8;
/**
 * Seuil par IP, volontairement plus haut : en Afrique de l'Ouest, des centaines
 * d'abonnés partagent la même IP publique (NAT des opérateurs mobiles). Un seuil
 * bas bloquerait tout un quartier au lieu d'un seul compte.
 */
export const LOGIN_MAX_ATTEMPTS_PER_IP = 100;

export type AuthFailure =
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS"
  | "TOO_MANY_ATTEMPTS"
  | "UNKNOWN";

export type RegisterResult =
  | { ok: true; user: User; shop: Shop; token: string; expiresAt: Date }
  | { ok: false; error: AuthFailure };

export type LoginResult =
  | { ok: true; user: User; token: string; expiresAt: Date }
  | { ok: false; error: AuthFailure };

/**
 * Limitation basée sur la base (et non sur la mémoire du processus) :
 * elle fonctionne donc aussi sur plusieurs instances serverless.
 */
export async function isLoginRateLimited(email: string, ip: string | null): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);

  const [byEmail] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, "LOGIN_FAILED"),
        eq(auditLogs.entityId, email),
        gte(auditLogs.createdAt, since),
      ),
    );

  if ((byEmail?.total ?? 0) >= LOGIN_MAX_ATTEMPTS) return true;

  if (ip) {
    const [byIp] = await db
      .select({ total: count() })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "LOGIN_FAILED"),
          eq(auditLogs.ip, ip),
          gte(auditLogs.createdAt, since),
        ),
      );
    if ((byIp?.total ?? 0) >= LOGIN_MAX_ATTEMPTS_PER_IP) return true;
  }

  return false;
}

export async function registerUser(
  input: RegisterInput,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<RegisterResult> {
  const email = input.email.toLowerCase();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (existing.length > 0) {
    return { ok: false, error: "EMAIL_TAKEN" };
  }

  const passwordHash = await hashPassword(input.password);

  let created: { user: User; shop: Shop };
  try {
    created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email,
          passwordHash,
          name: input.name,
          role: "MERCHANT",
        })
        .returning();

      const slug = await ensureUniqueSlug(input.shopName, async (candidate) => {
        const rows = await tx
          .select({ id: shops.id })
          .from(shops)
          .where(eq(shops.slug, candidate))
          .limit(1);
        return rows.length > 0;
      });

      const [shop] = await tx
        .insert(shops)
        .values({
          ownerId: user.id,
          name: input.shopName,
          slug,
          trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        })
        .returning();

      return { user, shop };
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      return { ok: false, error: "EMAIL_TAKEN" };
    }
    throw error;
  }

  const session = await createSession({
    userId: created.user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  await logAudit({
    action: "USER_REGISTERED",
    userId: created.user.id,
    shopId: created.shop.id,
    entity: "shop",
    entityId: created.shop.id,
    ip: meta.ip,
  });

  return { ok: true, ...created, token: session.token, expiresAt: session.expiresAt };
}

export async function loginUser(
  input: LoginInput,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<LoginResult> {
  const email = input.email.toLowerCase();

  if (await isLoginRateLimited(email, meta.ip ?? null)) {
    await logAudit({
      action: "LOGIN_BLOCKED",
      entity: "user",
      entityId: email,
      ip: meta.ip,
    });
    return { ok: false, error: "TOO_MANY_ATTEMPTS" };
  }

  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  const user = rows[0];
  const passwordOk = user ? await verifyPassword(input.password, user.passwordHash) : false;

  if (!user || !passwordOk) {
    await logAudit({
      action: "LOGIN_FAILED",
      userId: user?.id ?? null,
      entity: "user",
      entityId: email,
      ip: meta.ip,
    });
    // Message unique : ne révèle pas si l'email existe.
    return { ok: false, error: "INVALID_CREDENTIALS" };
  }

  const session = await createSession({
    userId: user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  await logAudit({
    action: "LOGIN_SUCCEEDED",
    userId: user.id,
    entity: "user",
    entityId: user.id,
    ip: meta.ip,
  });

  return { ok: true, user, token: session.token, expiresAt: session.expiresAt };
}

export type ChangePasswordFailure = "INVALID_CURRENT" | "SAME_PASSWORD";

export async function changePassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  currentToken: string;
  ip?: string | null;
}): Promise<{ ok: true } | { ok: false; error: ChangePasswordFailure }> {
  const rows = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  const user = rows[0];
  if (!user) return { ok: false, error: "INVALID_CURRENT" };

  const currentOk = await verifyPassword(params.currentPassword, user.passwordHash);
  if (!currentOk) {
    await logAudit({
      action: "PASSWORD_CHANGE_FAILED",
      userId: user.id,
      entity: "user",
      entityId: user.id,
      ip: params.ip,
    });
    return { ok: false, error: "INVALID_CURRENT" };
  }

  if (await verifyPassword(params.newPassword, user.passwordHash)) {
    return { ok: false, error: "SAME_PASSWORD" };
  }

  const passwordHash = await hashPassword(params.newPassword);
  await db
    .update(users)
    .set({ passwordHash, mustChangePassword: false, updatedAt: new Date() })
    .where(eq(users.id, user.id));

  // Les autres appareils sont déconnectés : un mot de passe volé ne survit pas.
  await destroyOtherSessions(user.id, params.currentToken);

  await logAudit({
    action: "PASSWORD_CHANGED",
    userId: user.id,
    entity: "user",
    entityId: user.id,
    ip: params.ip,
  });

  return { ok: true };
}

export async function getShopForUser(userId: string): Promise<Shop | null> {
  const rows = await db.select().from(shops).where(eq(shops.ownerId, userId)).limit(1);
  return rows[0] ?? null;
}

/** Nombre de sessions actives (utile aux tests et à l'écran de sécurité). */
export async function activeSessionCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return row?.total ?? 0;
}

/** Fenêtre et seuil de limitation de la création de comptes par IP. */
export const REGISTER_WINDOW_MS = 60 * 60 * 1000;
export const REGISTER_MAX_PER_IP = 10;

/** Empêche la création massive de comptes depuis une même connexion. */
export async function isRegisterRateLimited(ip: string | null): Promise<boolean> {
  if (!ip) return false;

  const since = new Date(Date.now() - REGISTER_WINDOW_MS);
  const [row] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, "USER_REGISTERED"),
        eq(auditLogs.ip, ip),
        gte(auditLogs.createdAt, since),
      ),
    );

  return (row?.total ?? 0) >= REGISTER_MAX_PER_IP;
}
