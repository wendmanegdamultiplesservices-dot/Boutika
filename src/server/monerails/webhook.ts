import { createHmac, timingSafeEqual } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { monerailsTransactions, monerailsWebhookEvents, orders } from "@/db/schema";
import { logAudit } from "@/server/audit";
import { loadMonerailsConfig, type MonerailsConfigOverrides } from "./config";
import { MonerailsWebhookSignatureError } from "./errors";
import type { MonerailsConfig, MonerailsWebhookEvent } from "./types";

export interface WebhookDeduplicationStore {
  acquire(params: {
    eventId: string;
    eventType: string;
    deliveryAttempt: number | null;
    signatureTimestamp: number;
    payload: string;
  }): Promise<"acquired" | "duplicate">;
  markProcessed(eventId: string, status: "processed" | "ignored"): Promise<void>;
  release(eventId: string): Promise<void>;
}

export class MemoryWebhookDeduplicationStore implements WebhookDeduplicationStore {
  private readonly events = new Map<string, { status: string }>();

  async acquire(params: { eventId: string }): Promise<"acquired" | "duplicate"> {
    if (this.events.has(params.eventId)) return "duplicate";
    this.events.set(params.eventId, { status: "processing" });
    return "acquired";
  }

  async markProcessed(eventId: string, status: "processed" | "ignored"): Promise<void> {
    this.events.set(eventId, { status });
  }

  async release(eventId: string): Promise<void> {
    this.events.delete(eventId);
  }
}

export class PostgresWebhookDeduplicationStore implements WebhookDeduplicationStore {
  async acquire(params: {
    eventId: string;
    eventType: string;
    deliveryAttempt: number | null;
    signatureTimestamp: number;
    payload: string;
  }): Promise<"acquired" | "duplicate"> {
    const inserted = await db
      .insert(monerailsWebhookEvents)
      .values({
        eventId: params.eventId,
        eventType: params.eventType,
        deliveryAttempt: params.deliveryAttempt,
        signatureTimestamp: params.signatureTimestamp,
        status: "processing",
        payload: params.payload,
      })
      .onConflictDoNothing()
      .returning({ eventId: monerailsWebhookEvents.eventId });

    return inserted.length > 0 ? "acquired" : "duplicate";
  }

  async markProcessed(eventId: string, status: "processed" | "ignored"): Promise<void> {
    await db
      .update(monerailsWebhookEvents)
      .set({ status, processedAt: new Date() })
      .where(eq(monerailsWebhookEvents.eventId, eventId));
  }

  async release(eventId: string): Promise<void> {
    await db.delete(monerailsWebhookEvents).where(eq(monerailsWebhookEvents.eventId, eventId));
  }
}

function getHeaderCaseInsensitive(
  headers: Headers | Record<string, string | undefined>,
  name: string,
): string | undefined {
  if (!name) return undefined;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, string | undefined>)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

export interface ParsedWebhookSignature {
  timestamp: number;
  timestampRaw: string;
  signatures: string[];
}

export function parseMonerailsSignature(
  signatureHeader: string | undefined,
  separateTimestampHeader?: string | undefined,
): ParsedWebhookSignature {
  if (!signatureHeader || !signatureHeader.trim()) {
    throw new MonerailsWebhookSignatureError(
      "missing_signature",
      "En-tête de signature webhook manquant.",
    );
  }

  let tsRaw = "";
  const signatures: string[] = [];

  for (const part of signatureHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t" && !tsRaw) tsRaw = val;
    if ((key === "v1" || key === "sha256") && val) signatures.push(val.toLowerCase());
  }

  // Prise en charge configurable si un environnement envoie un hex brut + un en-tête timestamp séparé.
  if (!tsRaw && separateTimestampHeader?.trim()) {
    tsRaw = separateTimestampHeader.trim();
  }
  if (signatures.length === 0 && /^[a-f0-9]{64}$/i.test(signatureHeader.trim())) {
    signatures.push(signatureHeader.trim().toLowerCase());
  }

  if (!/^\d{1,13}$/.test(tsRaw) || signatures.length === 0) {
    throw new MonerailsWebhookSignatureError(
      "malformed_signature",
      "Format de signature webhook invalide (t=<timestamp>,v1=<hex> attendu).",
    );
  }

  // Accepte secondes Unix (10 chiffres) ou millisecondes (13 chiffres) tout en normalisant en secondes.
  const numericTs = Number(tsRaw);
  const timestamp = tsRaw.length >= 13 ? Math.floor(numericTs / 1000) : numericTs;

  return { timestamp, timestampRaw: tsRaw, signatures };
}

/** Génère un en-tête `Monerail-Signature` valide (utile pour les tests et le mode MOCK). */
export function signMonerailsWebhookPayload(
  rawBody: Buffer | string,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000),
  format: MonerailsConfig["payload"]["signatureFormat"] = "timestamp_dot_body",
): { header: string; signature: string; timestamp: number } {
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8");
  const hmac = createHmac("sha256", secret);
  if (format === "timestamp_dot_body") {
    hmac.update(`${timestampSeconds}.`, "utf8");
  }
  hmac.update(bodyBuf);
  const signature = hmac.digest("hex");
  return {
    header: `t=${timestampSeconds},v1=${signature}`,
    signature,
    timestamp: timestampSeconds,
  };
}

export function verifyMonerailsWebhookSignature(params: {
  rawBody: Buffer;
  headers: Headers | Record<string, string | undefined>;
  config: MonerailsConfig;
  nowSeconds?: number;
}): ParsedWebhookSignature {
  const secret = params.config.webhookSecret;
  if (!secret) {
    throw new MonerailsWebhookSignatureError(
      "missing_secret",
      "MONERAILS_WEBHOOK_SECRET n'est pas configuré.",
    );
  }

  const sigHeader = getHeaderCaseInsensitive(params.headers, params.config.headers.webhookSignature);
  const tsHeader = params.config.headers.webhookTimestamp
    ? getHeaderCaseInsensitive(params.headers, params.config.headers.webhookTimestamp)
    : undefined;

  const parsed = parseMonerailsSignature(sigHeader, tsHeader);
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (Math.abs(now - parsed.timestamp) > params.config.webhookToleranceSeconds) {
    throw new MonerailsWebhookSignatureError(
      "expired_timestamp",
      `Timestamp webhook hors fenêtre de tolérance (±${params.config.webhookToleranceSeconds} s).`,
    );
  }

  const hmac = createHmac("sha256", secret);
  if (params.config.payload.signatureFormat === "timestamp_dot_body") {
    hmac.update(`${parsed.timestampRaw}.`, "utf8");
  }
  hmac.update(params.rawBody);
  const expected = hmac.digest();

  const matched = parsed.signatures.some((hexSig) => {
    if (!/^[a-f0-9]+$/i.test(hexSig) || hexSig.length % 2 !== 0) return false;
    const received = Buffer.from(hexSig, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  });

  if (!matched) {
    throw new MonerailsWebhookSignatureError(
      "invalid_signature",
      "Signature HMAC-SHA256 webhook invalide.",
    );
  }

  return parsed;
}

export type WebhookProcessResult = {
  statusCode: number;
  ok: boolean;
  duplicate?: boolean;
  eventId?: string;
  eventType?: string;
  handled?: boolean;
  error?: string;
};

export type WebhookEventHandler = (event: MonerailsWebhookEvent) => Promise<void>;

export async function defaultBoutikaWebhookHandler(event: MonerailsWebhookEvent): Promise<void> {
  const obj = event.data?.object;
  if (!obj || typeof obj !== "object") return;

  const externalId = typeof obj.id === "string" ? obj.id : undefined;
  const status = typeof obj.status === "string" ? obj.status : undefined;
  const clientReference =
    typeof obj.client_reference === "string" ? obj.client_reference : undefined;

  if (event.type.startsWith("collection.") && externalId) {
    const mappedPaymentStatus =
      event.type === "collection.succeeded" || status === "succeeded"
        ? "PAID"
        : event.type === "collection.failed" || status === "failed"
          ? "FAILED"
          : event.type === "collection.expired" || status === "expired"
            ? "EXPIRED"
            : "PENDING";

    await db
      .update(monerailsTransactions)
      .set({
        status: status ?? event.type.replace("collection.", ""),
        rawResponse: JSON.stringify(obj),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(monerailsTransactions.kind, "collection"),
          eq(monerailsTransactions.externalId, externalId),
        ),
      );

    // Synchronisation de la commande Boutika liée (via paymentReference ou client_reference).
    const orderRows = await db
      .select()
      .from(orders)
      .where(eq(orders.paymentReference, externalId))
      .limit(1);

    const linkedOrder =
      orderRows[0] ??
      (clientReference
        ? (
            await db
              .select()
              .from(orders)
              .where(eq(orders.number, clientReference))
              .limit(1)
          )[0]
        : undefined);

    if (linkedOrder) {
      const shouldConfirm = mappedPaymentStatus === "PAID" && linkedOrder.status === "NOUVELLE";
      await db
        .update(orders)
        .set({
          paymentStatus: mappedPaymentStatus,
          paymentReference: externalId,
          paymentNextAction: mappedPaymentStatus === "PAID" ? null : linkedOrder.paymentNextAction,
          status: shouldConfirm ? "CONFIRMEE" : linkedOrder.status,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, linkedOrder.id));

      await logAudit({
        action: `MONERAILS_${event.type.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`,
        shopId: linkedOrder.shopId,
        entity: "order",
        entityId: linkedOrder.id,
      });
    }
    return;
  }

  if (event.type.startsWith("payout.") && externalId && status) {
    await db
      .update(monerailsTransactions)
      .set({ status, rawResponse: JSON.stringify(obj), updatedAt: new Date() })
      .where(
        and(
          eq(monerailsTransactions.kind, "payout"),
          eq(monerailsTransactions.externalId, externalId),
        ),
      );
    return;
  }

  if (event.type.startsWith("card.") && externalId && status) {
    await db
      .update(monerailsTransactions)
      .set({ status, rawResponse: JSON.stringify(obj), updatedAt: new Date() })
      .where(
        and(
          eq(monerailsTransactions.kind, "card"),
          eq(monerailsTransactions.externalId, externalId),
        ),
      );
  }
}

export async function processMonerailsWebhook(params: {
  rawBody: Buffer;
  headers: Headers | Record<string, string | undefined>;
  configOverrides?: MonerailsConfigOverrides;
  dedupeStore?: WebhookDeduplicationStore;
  onEvent?: WebhookEventHandler;
  nowSeconds?: number;
}): Promise<WebhookProcessResult> {
  const config = loadMonerailsConfig(params.configOverrides);

  let verifiedSig: ParsedWebhookSignature;
  try {
    verifiedSig = verifyMonerailsWebhookSignature({
      rawBody: params.rawBody,
      headers: params.headers,
      config,
      nowSeconds: params.nowSeconds,
    });
  } catch (error) {
    if (error instanceof MonerailsWebhookSignatureError) {
      return { statusCode: 401, ok: false, error: error.message };
    }
    throw error;
  }

  const rawText = params.rawBody.toString("utf8");
  let parsedJson: Record<string, unknown>;
  try {
    const value = JSON.parse(rawText);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { statusCode: 400, ok: false, error: "Payload webhook JSON invalide." };
    }
    parsedJson = value as Record<string, unknown>;
  } catch {
    return { statusCode: 400, ok: false, error: "Corps JSON webhook illisible." };
  }

  const headerEventId = getHeaderCaseInsensitive(params.headers, config.headers.webhookEventId)?.trim();
  const bodyEventId =
    typeof parsedJson[config.payload.eventIdField] === "string"
      ? String(parsedJson[config.payload.eventIdField]).trim()
      : typeof parsedJson.event_id === "string"
        ? parsedJson.event_id.trim()
        : typeof parsedJson.id === "string"
          ? parsedJson.id.trim()
          : "";

  if (headerEventId && bodyEventId && headerEventId !== bodyEventId) {
    return {
      statusCode: 400,
      ok: false,
      error: "Incohérence entre l'en-tête event_id et le payload.",
    };
  }

  const eventId = bodyEventId || headerEventId || "";
  if (!eventId) {
    return { statusCode: 400, ok: false, error: "event_id manquant dans l'événement webhook." };
  }

  const headerEventType = getHeaderCaseInsensitive(
    params.headers,
    config.headers.webhookEventType,
  )?.trim();
  const bodyEventType =
    typeof parsedJson[config.payload.eventTypeField] === "string"
      ? String(parsedJson[config.payload.eventTypeField]).trim()
      : typeof parsedJson.type === "string"
        ? parsedJson.type.trim()
        : "";
  const eventType = bodyEventType || headerEventType || "unknown";

  const attemptHeader = getHeaderCaseInsensitive(
    params.headers,
    config.headers.webhookDeliveryAttempt,
  );
  const deliveryAttempt = attemptHeader && /^\d+$/.test(attemptHeader) ? Number(attemptHeader) : null;

  const dedupeStore =
    params.dedupeStore ??
    (config.persistToDatabase
      ? new PostgresWebhookDeduplicationStore()
      : new MemoryWebhookDeduplicationStore());

  const acquisition = await dedupeStore.acquire({
    eventId,
    eventType,
    deliveryAttempt,
    signatureTimestamp: verifiedSig.timestamp,
    payload: rawText,
  });

  if (acquisition === "duplicate") {
    return {
      statusCode: 200,
      ok: true,
      duplicate: true,
      handled: false,
      eventId,
      eventType,
    };
  }

  const event: MonerailsWebhookEvent = {
    id: eventId,
    object: typeof parsedJson.object === "string" ? parsedJson.object : "event",
    type: eventType,
    livemode: Boolean(parsedJson.livemode),
    created_at: typeof parsedJson.created_at === "string" ? parsedJson.created_at : undefined,
    data:
      typeof parsedJson.data === "object" && parsedJson.data !== null
        ? (parsedJson.data as MonerailsWebhookEvent["data"])
        : { object: {} },
  };

  try {
    const handler =
      params.onEvent ??
      (config.persistToDatabase ? defaultBoutikaWebhookHandler : async () => undefined);
    await handler(event);
    await dedupeStore.markProcessed(eventId, "processed");
    return {
      statusCode: 200,
      ok: true,
      duplicate: false,
      handled: true,
      eventId,
      eventType,
    };
  } catch (error) {
    // Libère la déduplication si le traitement a échoué afin d'autoriser le retry Monerails.
    await dedupeStore.release(eventId).catch(() => undefined);
    console.error("Erreur traitement webhook Monerails", eventId, error);
    return {
      statusCode: 500,
      ok: false,
      eventId,
      eventType,
      error: "Erreur interne de traitement webhook.",
    };
  }
}
