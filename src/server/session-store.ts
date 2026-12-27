import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { and, eq, lt, ne } from "drizzle-orm";

import { db } from "@/db";
import { sessions, users, type User } from "@/db/schema";
import { env } from "@/lib/env";

/**
 * Sessions côté serveur.
 *
 * Le jeton aléatoire n'existe que dans le cookie du navigateur ; la base ne
 * conserve que son HMAC-SHA256. Une fuite de la base ne permet donc pas de
 * rejouer une session.
 *
 * Ce module ne touche pas aux cookies (aucun import de `next/headers`) : il est
 * directement testable.
 */

export const SESSION_COOKIE = "boutika_session";
export const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30; // 30 jours

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHmac("sha256", env.SESSION_SECRET).update(token).digest("hex");
}

/** Comparaison à temps constant (évite de fuiter le hash par timing). */
export function safeEqualHex(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "hex");
  const bufferB = Buffer.from(b, "hex");
  if (bufferA.length !== bufferB.length || bufferA.length === 0) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export type SessionContext = {
  user: User;
  sessionId: string;
  expiresAt: Date;
};

export async function createSession(input: {
  userId: string;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.insert(sessions).values({
    userId: input.userId,
    tokenHash: hashSessionToken(token),
    expiresAt,
    ip: input.ip ?? null,
    userAgent: input.userAgent?.slice(0, 300) ?? null,
  });

  return { token, expiresAt };
}

/** Retourne la session valide associée au jeton, ou null. */
export async function findSession(token: string | undefined | null): Promise<SessionContext | null> {
  if (!token || token.length < 20) return null;

  const tokenHash = hashSessionToken(token);
  const rows = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  if (row.expiresAt.getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }

  return { user: row.user, sessionId: row.sessionId, expiresAt: row.expiresAt };
}

export async function destroySessionByToken(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
}

/** Déconnecte toutes les autres sessions (après changement de mot de passe). */
export async function destroyOtherSessions(userId: string, keepToken: string): Promise<void> {
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashSessionToken(keepToken))));
}

/** Purge les sessions expirées (appelée par le seed ou une tâche planifiée). */
export async function purgeExpiredSessions(): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

/** Vérifie qu'aucune session valide n'est orpheline (utile en test). */
export async function countActiveSessions(userId: string): Promise<number> {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  return rows.length;
}
