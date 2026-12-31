import { randomUUID } from "node:crypto";

import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { POST as monerailsWebhookRoute } from "@/app/webhooks/monerails/route";
import { db, pool } from "@/db";
import {
  auditLogs,
  monerailsIdempotencyKeys,
  monerailsTransactions,
  monerailsWebhookEvents,
  orders,
  products,
  shops,
  users,
} from "@/db/schema";
import {
  createMonerailsService,
  MemoryIdempotencyStore,
  MemoryWebhookDeduplicationStore,
  MonerailsError,
  MonerailsIdempotencyConflictError,
  MonerailsMockServer,
  PostgresIdempotencyStore,
  processMonerailsWebhook,
  signMonerailsWebhookPayload,
} from "@/server/monerails";
import { createOrder } from "@/server/orders";

const WEBHOOK_SECRET = "whsec_test_monerails_secret_key_32_chars";

describe("Monerails service — mode MOCK", () => {
  it("gère collections Mobile Money (normal + OTP + échec), payouts, cartes virtuelles et vérification de statut", async () => {
    const mockServer = new MonerailsMockServer();
    const monerails = createMonerailsService({
      config: { mode: "mock", persistToDatabase: false },
      idempotencyStore: new MemoryIdempotencyStore(),
      mockServer,
    });

    // Collection standard -> pending -> succeeded au checkStatus
    const col = await monerails.createCollection({
      amount: 15_000,
      phone: "+22670123456",
      operator: "ORANGE",
      client_reference: "cmd-101",
    });
    expect(col.data.status).toBe("pending");
    expect(col.data.currency).toBe("XOF");
    expect(col.data.country).toBe("BF");

    const colStatus = await monerails.checkStatus("collection", col.data.id);
    expect(colStatus.status).toBe("succeeded");
    expect(colStatus.isFinal).toBe(true);

    // Collection OTP (numéro se terminant par 0001)
    const otpCol = await monerails.createCollection({
      amount: 5_000,
      phone: "+22670000001",
      operator: "ORANGE",
    });
    expect(otpCol.data.status).toBe("requires_otp");

    await expect(
      monerails.authorizeCollectionOtp({ collectionId: otpCol.data.id, otp: "000000" }),
    ).rejects.toMatchObject({ statusCode: 402, code: "otp_invalid" });

    const authorized = await monerails.authorizeCollectionOtp({
      collectionId: otpCol.data.id,
      otp: "123456",
    });
    expect(authorized.data.status).toBe("succeeded");

    // Payout
    const payout = await monerails.createPayout({
      amount: 25_000,
      recipient: {
        type: "mobile_money",
        name: "Moussa K.",
        phone: "+22670112233",
        operator: "MOOV",
      },
      client_reference: "pay-101",
    });
    expect(payout.data.status).toBe("pending");
    const payoutStatus = await monerails.checkStatus("payout", payout.data.id);
    expect(payoutStatus.status).toBe("succeeded");
    expect(payoutStatus.isFinal).toBe(true);

    // Cartes virtuelles
    const ch = await monerails.createCardholder({
      type: "customer",
      first_name: "Awa",
      last_name: "Traoré",
      email: "awa@example.com",
      phone: "+22670123456",
      country: "BF",
      birth_date: "1992-01-10",
      id_document: "national_id",
      documents: { front: "data:image/jpeg;base64,/9j/4AAQ==" },
    });
    const verifiedCh = await monerails.verifyCardholder({
      cardholderId: ch.data.id,
      id_number: "BF123456",
      birth_date: "1992-01-10",
      place_of_birth: "Ouagadougou",
      address: { line1: "Rue 12", city: "Ouagadougou", state: "Kadiogo" },
    });
    expect(verifiedCh.data.verification?.status).toBe("verified");

    const card = await monerails.createCard({
      type: "customer",
      cardholder: ch.data.id,
      label: "Pub Meta",
      amount: 3_000,
    });
    expect(card.data.status).toBe("active");
    expect(card.data.balance).toBe(2_900);

    const funded = await monerails.fundCard({ cardId: card.data.id, amount: 1_100 });
    expect(funded.data.balance).toBe(4_000);

    const withdrawn = await monerails.withdrawFromCard({ cardId: card.data.id, amount: 500 });
    expect(withdrawn.data.balance).toBe(3_500);

    const frozen = await monerails.freezeCard(card.data.id);
    expect(frozen.data.status).toBe("frozen");

    const unfrozen = await monerails.unfreezeCard(card.data.id);
    expect(unfrozen.data.status).toBe("active");

    const cardStatus = await monerails.checkStatus("card", card.data.id);
    expect(cardStatus.status).toBe("active");
    expect(cardStatus.isFinal).toBe(true);

    const terminated = await monerails.terminateCard(card.data.id);
    expect(terminated.data.status).toBe("terminated");
  });
});

describe("Monerails — Idempotency-Key & contrôle de collision de payload", () => {
  it("rejoue la réponse si la clé et le payload sont identiques (même avec ordre de clés différent)", async () => {
    const mockServer = new MonerailsMockServer();
    const handleSpy = vi.spyOn(mockServer, "handle");

    const monerails = createMonerailsService({
      config: { mode: "mock", persistToDatabase: false },
      idempotencyStore: new MemoryIdempotencyStore(),
      mockServer,
    });

    const first = await monerails.createCollection(
      { amount: 10_000, phone: "+22670123456", operator: "ORANGE", metadata: { a: 1, b: 2 } },
      { idempotencyKey: "key-replay-1" },
    );
    const second = await monerails.createCollection(
      { operator: "ORANGE", phone: "+22670123456", amount: 10_000, metadata: { b: 2, a: 1 } },
      { idempotencyKey: "key-replay-1" },
    );

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.data.id).toBe(first.data.id);
    expect(handleSpy).toHaveBeenCalledTimes(1);
  });

  it("rejette (422) si une même Idempotency-Key est réutilisée avec un payload ou endpoint différent", async () => {
    const monerails = createMonerailsService({
      config: { mode: "mock", persistToDatabase: false },
      idempotencyStore: new MemoryIdempotencyStore(),
      mockServer: new MonerailsMockServer(),
    });

    await monerails.createCollection(
      { amount: 10_000, phone: "+22670123456", operator: "ORANGE" },
      { idempotencyKey: "key-collision-1" },
    );

    await expect(
      monerails.createCollection(
        { amount: 15_000, phone: "+22670123456", operator: "ORANGE" },
        { idempotencyKey: "key-collision-1" },
      ),
    ).rejects.toBeInstanceOf(MonerailsIdempotencyConflictError);

    await expect(
      monerails.createPayout(
        {
          amount: 10_000,
          recipient: { type: "mobile_money", name: "Awa", phone: "+22670123456", operator: "ORANGE" },
        },
        { idempotencyKey: "key-collision-1" },
      ),
    ).rejects.toBeInstanceOf(MonerailsIdempotencyConflictError);
  });
});

describe("Monerails — client REST HTTP (sandbox/live) & en-têtes/chemins configurables", () => {
  it("envoie Authorization Bearer, base URL et Idempotency-Key, et retry sur 503 avec la même clé", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (calls.length === 1) {
        return new Response(
          JSON.stringify({ error: { code: "temporarily_unavailable", message: "Retry" } }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: "col_remote_1",
          object: "collection",
          status: "pending",
          amount: 12000,
          currency: "XOF",
          phone: "+22670123456",
          operator: "ORANGE",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    };

    const monerails = createMonerailsService({
      config: {
        mode: "sandbox",
        apiKey: "mr_test_123456",
        persistToDatabase: false,
        maxRetries: 2,
        headers: { idempotencyKey: "X-Custom-Idempotency" },
        paths: { collections: "/custom/collections" },
      },
      idempotencyStore: new MemoryIdempotencyStore(),
      fetchImpl: fetchMock,
    });

    const res = await monerails.createCollection(
      { amount: 12_000, phone: "+22670123456", operator: "ORANGE" },
      { idempotencyKey: "idem-http-1" },
    );

    expect(res.data.id).toBe("col_remote_1");
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://api.monerails.com/v1/custom/collections");
    expect(calls[0].headers.Authorization).toBe("Bearer mr_test_123456");
    expect(calls[0].headers["X-Custom-Idempotency"]).toBe("idem-http-1");
    expect(calls[1].headers["X-Custom-Idempotency"]).toBe("idem-http-1");
  });

  it("refuse une clé mr_live_ lorsque MONERAILS_MODE=sandbox", async () => {
    const monerails = createMonerailsService({
      config: { mode: "sandbox", apiKey: "mr_live_danger", persistToDatabase: false },
      idempotencyStore: new MemoryIdempotencyStore(),
    });

    await expect(monerails.getBalance()).rejects.toMatchObject({
      code: "live_key_in_sandbox",
    } satisfies Partial<MonerailsError>);
  });
});

describe("Monerails — Webhook signature HMAC-SHA256, anti-rejeu & déduplication", () => {
  it("vérifie la signature sur rawBody (timingSafeEqual), rejette timestamp expiré et déduplique par event_id", async () => {
    const now = 1_790_000_000;
    const payload = JSON.stringify({
      id: "evt_unit_1",
      object: "event",
      type: "collection.succeeded",
      data: { object: { id: "col_1", status: "succeeded" } },
    });
    const rawBody = Buffer.from(payload, "utf8");
    const signed = signMonerailsWebhookPayload(rawBody, WEBHOOK_SECRET, now);

    const dedupeStore = new MemoryWebhookDeduplicationStore();
    const handledEvents: string[] = [];

    // 1. Rejette signature absente
    const missingSig = await processMonerailsWebhook({
      rawBody,
      headers: {},
      configOverrides: { webhookSecret: WEBHOOK_SECRET, persistToDatabase: false },
      dedupeStore,
      nowSeconds: now,
    });
    expect(missingSig.statusCode).toBe(401);

    // 2. Rejette rawBody altéré (même avec espace ajouté)
    const tampered = Buffer.from(`${payload} `, "utf8");
    const badSig = await processMonerailsWebhook({
      rawBody: tampered,
      headers: { "Monerail-Signature": signed.header },
      configOverrides: { webhookSecret: WEBHOOK_SECRET, persistToDatabase: false },
      dedupeStore,
      nowSeconds: now,
    });
    expect(badSig.statusCode).toBe(401);

    // 3. Rejette timestamp expiré (> 300s)
    const expired = await processMonerailsWebhook({
      rawBody,
      headers: { "Monerail-Signature": signed.header },
      configOverrides: {
        webhookSecret: WEBHOOK_SECRET,
        webhookToleranceSeconds: 300,
        persistToDatabase: false,
      },
      dedupeStore,
      nowSeconds: now + 301,
    });
    expect(expired.statusCode).toBe(401);

    // 4. Accepte double v1 pendant rotation + exécute le handler 1 seule fois
    const rotatedHeader = `t=${now},v1=0000000000000000000000000000000000000000000000000000000000000000,v1=${signed.signature}`;
    const first = await processMonerailsWebhook({
      rawBody,
      headers: { "Monerail-Signature": rotatedHeader, "Monerail-Event-Id": "evt_unit_1" },
      configOverrides: { webhookSecret: WEBHOOK_SECRET, persistToDatabase: false },
      dedupeStore,
      nowSeconds: now + 10,
      onEvent: async (evt) => {
        handledEvents.push(evt.id);
      },
    });
    expect(first.statusCode).toBe(200);
    expect(first.duplicate).toBe(false);
    expect(handledEvents).toEqual(["evt_unit_1"]);

    // 5. Deuxième livraison même event_id -> 200 duplicate: true, handler NON ré-exécuté
    const second = await processMonerailsWebhook({
      rawBody,
      headers: { "Monerail-Signature": rotatedHeader, "Monerail-Event-Id": "evt_unit_1" },
      configOverrides: { webhookSecret: WEBHOOK_SECRET, persistToDatabase: false },
      dedupeStore,
      nowSeconds: now + 20,
      onEvent: async (evt) => {
        handledEvents.push(evt.id);
      },
    });
    expect(second.statusCode).toBe(200);
    expect(second.duplicate).toBe(true);
    expect(handledEvents).toEqual(["evt_unit_1"]);
  });

  it("supporte les en-têtes et le format raw_body configurables", async () => {
    const now = 1_790_000_000;
    const rawBody = Buffer.from(
      JSON.stringify({ event_id: "evt_custom_1", event_type: "payout.succeeded", data: { object: {} } }),
      "utf8",
    );
    const signed = signMonerailsWebhookPayload(rawBody, WEBHOOK_SECRET, now, "raw_body");

    const res = await processMonerailsWebhook({
      rawBody,
      headers: {
        "X-Custom-Sig": signed.signature,
        "X-Custom-Ts": String(now),
      },
      configOverrides: {
        webhookSecret: WEBHOOK_SECRET,
        persistToDatabase: false,
        headers: {
          webhookSignature: "X-Custom-Sig",
          webhookTimestamp: "X-Custom-Ts",
        },
        payload: {
          signatureFormat: "raw_body",
          eventIdField: "event_id",
          eventTypeField: "event_type",
        },
      },
      dedupeStore: new MemoryWebhookDeduplicationStore(),
      nowSeconds: now + 5,
    });

    expect(res.statusCode).toBe(200);
    expect(res.eventId).toBe("evt_custom_1");
    expect(res.eventType).toBe("payout.succeeded");
  });
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("Monerails — intégration PostgreSQL & route POST /webhooks/monerails", () => {
  const suffix = randomUUID().slice(0, 8);
  let userId: string;
  let shopId: string;
  let shopSlug: string;
  let productId: string;
  const createdKeys: string[] = [];
  const createdEventIds: string[] = [];
  const createdExternalIds: string[] = [];

  beforeAll(async () => {
    const [user] = await db
      .insert(users)
      .values({ email: `monerails-${suffix}@test.local`, passwordHash: "x", name: "Monerails" })
      .returning();
    userId = user.id;
    shopSlug = `monerails-${suffix}`;
    const [shop] = await db
      .insert(shops)
      .values({ ownerId: userId, name: "Boutique Monerails", slug: shopSlug })
      .returning();
    shopId = shop.id;

    const [product] = await db
      .insert(products)
      .values({
        shopId,
        name: "Article Mobile Money",
        slug: "article-mobile-money",
        price: 10_000,
        stock: 10,
      })
      .returning();
    productId = product.id;
  });

  afterAll(async () => {
    for (const key of createdKeys) {
      await db.delete(monerailsIdempotencyKeys).where(eq(monerailsIdempotencyKeys.key, key));
    }
    for (const evtId of createdEventIds) {
      await db.delete(monerailsWebhookEvents).where(eq(monerailsWebhookEvents.eventId, evtId));
    }
    for (const extId of createdExternalIds) {
      await db.delete(monerailsTransactions).where(eq(monerailsTransactions.externalId, extId));
    }
    await db.delete(auditLogs).where(like(auditLogs.action, "MONERAILS_%"));
    await db.delete(users).where(eq(users.id, userId));
    await pool.end();
  });

  it("persiste les clés d'idempotence en base et bloque les collisions de payload", async () => {
    const key = `pg-idem-${suffix}`;
    createdKeys.push(key);

    const monerails = createMonerailsService({
      config: { mode: "mock", persistToDatabase: true },
      idempotencyStore: new PostgresIdempotencyStore(),
      mockServer: new MonerailsMockServer(),
    });

    const first = await monerails.createCollection(
      { amount: 8_000, phone: "+22670123456", operator: "ORANGE" },
      { idempotencyKey: key, shopId },
    );
    createdExternalIds.push(first.data.id);

    const replay = await monerails.createCollection(
      { amount: 8_000, phone: "+22670123456", operator: "ORANGE" },
      { idempotencyKey: key, shopId },
    );
    expect(replay.replayed).toBe(true);
    expect(replay.data.id).toBe(first.data.id);

    await expect(
      monerails.createCollection(
        { amount: 9_000, phone: "+22670123456", operator: "ORANGE" },
        { idempotencyKey: key, shopId },
      ),
    ).rejects.toBeInstanceOf(MonerailsIdempotencyConflictError);
  });

  it("synchronise une commande Boutika via POST /webhooks/monerails et ignore les doublons", async () => {
    const created = await createOrder(shopSlug, {
      productId,
      quantity: 1,
      customerName: "Fatimata",
      customerPhone: "+22670998877",
      submissionToken: randomUUID(),
      paymentMethod: "MOBILE_MONEY",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const idemKey = `order-pg-${created.order.id}`;
    createdKeys.push(idemKey);

    const monerails = createMonerailsService({
      config: { mode: "mock", persistToDatabase: true },
      idempotencyStore: new PostgresIdempotencyStore(),
      mockServer: new MonerailsMockServer(),
    });

    const collection = await monerails.createCollection(
      {
        amount: created.order.total,
        phone: created.order.customerPhone,
        operator: "ORANGE",
        client_reference: created.order.number,
      },
      { idempotencyKey: idemKey, shopId, orderId: created.order.id },
    );
    createdExternalIds.push(collection.data.id);

    await db
      .update(orders)
      .set({ paymentReference: collection.data.id })
      .where(eq(orders.id, created.order.id));

    const prevSecret = process.env.MONERAILS_WEBHOOK_SECRET;
    process.env.MONERAILS_WEBHOOK_SECRET = WEBHOOK_SECRET;

    try {
      const eventId = `evt_pg_${suffix}`;
      createdEventIds.push(eventId);
      const rawBody = JSON.stringify({
        id: eventId,
        object: "event",
        type: "collection.succeeded",
        livemode: false,
        data: {
          object: {
            id: collection.data.id,
            object: "collection",
            status: "succeeded",
            client_reference: created.order.number,
          },
        },
      });
      const signed = signMonerailsWebhookPayload(rawBody, WEBHOOK_SECRET);

      const req1 = new Request("http://localhost:3000/webhooks/monerails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Monerail-Signature": signed.header,
          "Monerail-Event-Id": eventId,
        },
        body: rawBody,
      });
      const res1 = await monerailsWebhookRoute(req1);
      expect(res1.status).toBe(200);
      const json1 = (await res1.json()) as { duplicate: boolean };
      expect(json1.duplicate).toBe(false);

      const [updatedOrder] = await db
        .select()
        .from(orders)
        .where(eq(orders.id, created.order.id));
      expect(updatedOrder.paymentStatus).toBe("PAID");
      expect(updatedOrder.status).toBe("CONFIRMEE");

      // Rejeu du même webhook -> duplicate: true
      const req2 = new Request("http://localhost:3000/webhooks/monerails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Monerail-Signature": signed.header,
          "Monerail-Event-Id": eventId,
        },
        body: rawBody,
      });
      const res2 = await monerailsWebhookRoute(req2);
      expect(res2.status).toBe(200);
      const json2 = (await res2.json()) as { duplicate: boolean };
      expect(json2.duplicate).toBe(true);
    } finally {
      if (prevSecret === undefined) delete process.env.MONERAILS_WEBHOOK_SECRET;
      else process.env.MONERAILS_WEBHOOK_SECRET = prevSecret;
    }
  });
});
