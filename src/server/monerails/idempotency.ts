import { createHash } from "node:crypto";

import { and, eq, lt } from "drizzle-orm";

import { db } from "@/db";
import { monerailsIdempotencyKeys } from "@/db/schema";

/**
 * Sérialisation JSON canonique (clés triées récursivement) afin que deux payloads
 * sémantiquement identiques produisent le même empreinte SHA-256, tandis qu'une
 * modification de champ ou de valeur déclenche une collision d'idempotence (422).
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(",")}}`;
}

export function computeRequestHash(method: string, path: string, body: unknown): string {
  const canonical = `${method.toUpperCase()}:${path}:${canonicalJson(body ?? null)}`;
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export type IdempotencyBeginOutcome =
  | { status: "acquired" }
  | { status: "replay"; statusCode: number; responseBody: unknown }
  | { status: "conflict"; reason: string }
  | { status: "in_progress" };

export interface IdempotencyStore {
  begin(params: {
    key: string;
    method: string;
    path: string;
    requestHash: string;
    ttlMs: number;
  }): Promise<IdempotencyBeginOutcome>;
  complete(key: string, statusCode: number, responseBody: unknown): Promise<void>;
  abort(key: string): Promise<void>;
}

interface MemoryRecord {
  method: string;
  path: string;
  requestHash: string;
  status: "in_progress" | "completed";
  statusCode: number | null;
  responseBody: unknown;
  expiresAt: number;
}

export class MemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, MemoryRecord>();

  async begin(params: {
    key: string;
    method: string;
    path: string;
    requestHash: string;
    ttlMs: number;
  }): Promise<IdempotencyBeginOutcome> {
    const now = Date.now();
    const existing = this.records.get(params.key);

    if (existing && existing.expiresAt <= now) {
      this.records.delete(params.key);
    } else if (existing) {
      if (
        existing.method !== params.method ||
        existing.path !== params.path ||
        existing.requestHash !== params.requestHash
      ) {
        return {
          status: "conflict",
          reason: `La clé "${params.key}" a déjà été utilisée pour ${existing.method} ${existing.path} avec un autre payload.`,
        };
      }
      if (existing.status === "in_progress") {
        return { status: "in_progress" };
      }
      return {
        status: "replay",
        statusCode: existing.statusCode ?? 200,
        responseBody: existing.responseBody,
      };
    }

    this.records.set(params.key, {
      method: params.method,
      path: params.path,
      requestHash: params.requestHash,
      status: "in_progress",
      statusCode: null,
      responseBody: null,
      expiresAt: now + params.ttlMs,
    });

    return { status: "acquired" };
  }

  async complete(key: string, statusCode: number, responseBody: unknown): Promise<void> {
    const existing = this.records.get(key);
    if (!existing) return;
    existing.status = "completed";
    existing.statusCode = statusCode;
    existing.responseBody = responseBody;
  }

  async abort(key: string): Promise<void> {
    this.records.delete(key);
  }
}

export class PostgresIdempotencyStore implements IdempotencyStore {
  async begin(params: {
    key: string;
    method: string;
    path: string;
    requestHash: string;
    ttlMs: number;
  }): Promise<IdempotencyBeginOutcome> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + params.ttlMs);

    // Purge opportuniste d'une clé expirée avant acquisition.
    await db
      .delete(monerailsIdempotencyKeys)
      .where(and(eq(monerailsIdempotencyKeys.key, params.key), lt(monerailsIdempotencyKeys.expiresAt, now)));

    const inserted = await db
      .insert(monerailsIdempotencyKeys)
      .values({
        key: params.key,
        method: params.method,
        path: params.path,
        requestHash: params.requestHash,
        status: "in_progress",
        expiresAt,
      })
      .onConflictDoNothing()
      .returning({ key: monerailsIdempotencyKeys.key });

    if (inserted.length > 0) {
      return { status: "acquired" };
    }

    const [existing] = await db
      .select()
      .from(monerailsIdempotencyKeys)
      .where(eq(monerailsIdempotencyKeys.key, params.key))
      .limit(1);

    if (!existing) {
      return { status: "in_progress" };
    }

    if (
      existing.method !== params.method ||
      existing.path !== params.path ||
      existing.requestHash !== params.requestHash
    ) {
      return {
        status: "conflict",
        reason: `La clé "${params.key}" a déjà été utilisée pour ${existing.method} ${existing.path} avec un autre payload.`,
      };
    }

    if (existing.status === "in_progress") {
      return { status: "in_progress" };
    }

    let parsedBody: unknown = null;
    if (existing.responseBody) {
      try {
        parsedBody = JSON.parse(existing.responseBody);
      } catch {
        parsedBody = existing.responseBody;
      }
    }

    return {
      status: "replay",
      statusCode: existing.statusCode ?? 200,
      responseBody: parsedBody,
    };
  }

  async complete(key: string, statusCode: number, responseBody: unknown): Promise<void> {
    await db
      .update(monerailsIdempotencyKeys)
      .set({
        status: "completed",
        statusCode,
        responseBody: JSON.stringify(responseBody),
      })
      .where(eq(monerailsIdempotencyKeys.key, key));
  }

  async abort(key: string): Promise<void> {
    await db.delete(monerailsIdempotencyKeys).where(eq(monerailsIdempotencyKeys.key, key));
  }
}
