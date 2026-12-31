import { db } from "@/db";
import { monerailsTransactions } from "@/db/schema";
import { MonerailsClient, type MonerailsClientOptions } from "./client";
import type {
  AuthorizeCollectionInput,
  CardAmountInput,
  CreateCardholderInput,
  CreateCardInput,
  CreateCollectionInput,
  CreatePayoutInput,
  MonerailsApiResult,
  MonerailsCard,
  MonerailsCardholder,
  MonerailsCollection,
  MonerailsListResponse,
  MonerailsPayout,
  MonerailsRequestOptions,
  MonerailsResourceKind,
  MonerailsStatusResult,
  VerifyCardholderInput,
} from "./types";

const FINAL_COLLECTION_STATUSES = new Set(["succeeded", "failed", "expired"]);
const FINAL_PAYOUT_STATUSES = new Set(["succeeded", "failed"]);
const FINAL_CARD_STATUSES = new Set(["active", "frozen", "terminated", "failed"]);

function isFinalStatus(kind: MonerailsResourceKind, status: string): boolean {
  if (kind === "collection") return FINAL_COLLECTION_STATUSES.has(status);
  if (kind === "payout") return FINAL_PAYOUT_STATUSES.has(status);
  if (kind === "card") return FINAL_CARD_STATUSES.has(status);
  if (kind === "cardholder") return status === "verified" || status === "rejected";
  return true;
}

export class MonerailsService {
  readonly client: MonerailsClient;

  constructor(options: MonerailsClientOptions = {}) {
    this.client = new MonerailsClient(options);
  }

  private async recordTransaction(params: {
    kind: "collection" | "payout" | "card" | "cardholder";
    externalId: string;
    status: string;
    amount?: number;
    currency?: string;
    operator?: string;
    phone?: string;
    clientReference?: string;
    idempotencyKey?: string;
    rawResponse: unknown;
    options?: MonerailsRequestOptions;
  }): Promise<void> {
    if (!this.client.config.persistToDatabase) return;
    try {
      await db
        .insert(monerailsTransactions)
        .values({
          shopId: params.options?.shopId ?? null,
          orderId: params.options?.orderId ?? null,
          kind: params.kind,
          externalId: params.externalId,
          clientReference: params.clientReference ?? null,
          idempotencyKey: params.idempotencyKey ?? null,
          mode: this.client.config.mode,
          amount: params.amount ?? null,
          currency: params.currency ?? null,
          status: params.status,
          operator: params.operator ?? null,
          phone: params.phone ?? null,
          rawResponse: JSON.stringify(params.rawResponse),
        })
        .onConflictDoUpdate({
          target: [monerailsTransactions.kind, monerailsTransactions.externalId],
          set: {
            status: params.status,
            rawResponse: JSON.stringify(params.rawResponse),
            updatedAt: new Date(),
          },
        });
    } catch (error) {
      // Ne jamais casser une réponse API Monerails déjà validée si le journal local échoue.
      console.error("Erreur persistance monerails_transactions", error);
    }
  }

  /* ─────────────────────────── Collections Mobile Money ─────────────────────────── */

  async createCollection(
    input: CreateCollectionInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCollection>> {
    const { payload: defaults, paths } = this.client.config;
    const body: Record<string, unknown> = {
      amount: input.amount,
      currency: input.currency ?? defaults.defaultCurrency,
      country: input.country ?? defaults.defaultCountry,
      phone: input.phone,
      operator: input.operator,
      ...(input.client_reference ? { client_reference: input.client_reference } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
      ...input.extra,
    };

    const result = await this.client.request<MonerailsCollection>({
      method: "POST",
      path: paths.collections,
      body,
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "collection",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.amount,
      currency: result.data.currency,
      operator: result.data.operator,
      phone: result.data.phone,
      clientReference: result.data.client_reference ?? input.client_reference,
      idempotencyKey: result.idempotencyKey,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async authorizeCollectionOtp(
    input: AuthorizeCollectionInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCollection>> {
    const { paths } = this.client.config;
    const result = await this.client.request<MonerailsCollection>({
      method: "POST",
      path: `${paths.collections}/${encodeURIComponent(input.collectionId)}/authorize`,
      body: { otp: input.otp, ...input.extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "collection",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.amount,
      currency: result.data.currency,
      operator: result.data.operator,
      phone: result.data.phone,
      clientReference: result.data.client_reference,
      idempotencyKey: result.idempotencyKey,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async resendCollectionOtp(
    collectionId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCollection>> {
    const { paths } = this.client.config;
    return this.client.request<MonerailsCollection>({
      method: "POST",
      path: `${paths.collections}/${encodeURIComponent(collectionId)}/resend_otp`,
      body: {},
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async getCollection(
    collectionId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCollection>> {
    const { paths } = this.client.config;
    const result = await this.client.request<MonerailsCollection>({
      method: "GET",
      path: `${paths.collections}/${encodeURIComponent(collectionId)}`,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "collection",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.amount,
      currency: result.data.currency,
      operator: result.data.operator,
      phone: result.data.phone,
      clientReference: result.data.client_reference,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async listCollections(
    query: { client_reference?: string; limit?: number; cursor?: string } = {},
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsListResponse<MonerailsCollection>>> {
    return this.client.request<MonerailsListResponse<MonerailsCollection>>({
      method: "GET",
      path: this.client.config.paths.collections,
      query,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  /* ────────────────────────────────── Payouts ────────────────────────────────── */

  async createPayout(
    input: CreatePayoutInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsPayout>> {
    const { payload: defaults, paths } = this.client.config;
    const body: Record<string, unknown> = {
      amount: input.amount,
      currency: input.currency ?? defaults.defaultCurrency,
      ...(input.country ? { country: input.country } : {}),
      recipient: input.recipient,
      ...(input.client_reference ? { client_reference: input.client_reference } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
      ...input.extra,
    };

    const result = await this.client.request<MonerailsPayout>({
      method: "POST",
      path: paths.payouts,
      body,
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "payout",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.amount,
      currency: result.data.currency,
      operator: input.recipient.operator,
      phone: input.recipient.phone,
      clientReference: result.data.client_reference ?? input.client_reference,
      idempotencyKey: result.idempotencyKey,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async getPayout(
    payoutId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsPayout>> {
    const result = await this.client.request<MonerailsPayout>({
      method: "GET",
      path: `${this.client.config.paths.payouts}/${encodeURIComponent(payoutId)}`,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "payout",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.amount,
      currency: result.data.currency,
      clientReference: result.data.client_reference,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async listPayouts(
    query: { client_reference?: string; limit?: number; cursor?: string } = {},
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsListResponse<MonerailsPayout>>> {
    return this.client.request<MonerailsListResponse<MonerailsPayout>>({
      method: "GET",
      path: this.client.config.paths.payouts,
      query,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  /* ────────────────────────────── Cartes virtuelles ────────────────────────────── */

  async createCardholder(
    input: CreateCardholderInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCardholder>> {
    const { extra, ...rest } = input;
    const result = await this.client.request<MonerailsCardholder>({
      method: "POST",
      path: this.client.config.paths.cardholders,
      body: { ...rest, ...extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "cardholder",
      externalId: result.data.id,
      status: result.data.verification?.status ?? "pending",
      phone: result.data.phone,
      idempotencyKey: result.idempotencyKey,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async verifyCardholder(
    input: VerifyCardholderInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCardholder>> {
    const { cardholderId, extra, ...rest } = input;
    return this.client.request<MonerailsCardholder>({
      method: "POST",
      path: `${this.client.config.paths.cardholders}/${encodeURIComponent(cardholderId)}/verification`,
      body: { ...rest, ...extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async getCardholder(
    cardholderId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCardholder>> {
    return this.client.request<MonerailsCardholder>({
      method: "GET",
      path: `${this.client.config.paths.cardholders}/${encodeURIComponent(cardholderId)}`,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async createCard(
    input: CreateCardInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    const { extra, ...rest } = input;
    const result = await this.client.request<MonerailsCard>({
      method: "POST",
      path: this.client.config.paths.cards,
      body: { ...rest, ...extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "card",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.balance,
      currency: result.data.currency,
      idempotencyKey: result.idempotencyKey,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async getCard(
    cardId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    const result = await this.client.request<MonerailsCard>({
      method: "GET",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(cardId)}`,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });

    await this.recordTransaction({
      kind: "card",
      externalId: result.data.id,
      status: result.data.status,
      amount: result.data.balance,
      currency: result.data.currency,
      rawResponse: result.data,
      options,
    });

    return result;
  }

  async listCards(
    query: { cardholder?: string; status?: string; limit?: number; cursor?: string } = {},
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsListResponse<MonerailsCard>>> {
    return this.client.request<MonerailsListResponse<MonerailsCard>>({
      method: "GET",
      path: this.client.config.paths.cards,
      query,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async fundCard(
    input: CardAmountInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    return this.client.request<MonerailsCard>({
      method: "POST",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(input.cardId)}/fund`,
      body: { amount: input.amount, ...input.extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async withdrawFromCard(
    input: CardAmountInput,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    return this.client.request<MonerailsCard>({
      method: "POST",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(input.cardId)}/withdraw`,
      body: { amount: input.amount, ...input.extra },
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async freezeCard(
    cardId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    return this.client.request<MonerailsCard>({
      method: "POST",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(cardId)}/freeze`,
      body: {},
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async unfreezeCard(
    cardId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    return this.client.request<MonerailsCard>({
      method: "POST",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(cardId)}/unfreeze`,
      body: {},
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async terminateCard(
    cardId: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsApiResult<MonerailsCard>> {
    return this.client.request<MonerailsCard>({
      method: "POST",
      path: `${this.client.config.paths.cards}/${encodeURIComponent(cardId)}/terminate`,
      body: {},
      idempotencyKey: options.idempotencyKey,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  /* ─────────────────────────── Statuts & référence ─────────────────────────── */

  async checkStatus(
    kind: MonerailsResourceKind,
    id: string,
    options: MonerailsRequestOptions = {},
  ): Promise<MonerailsStatusResult> {
    if (kind === "collection") {
      const res = await this.getCollection(id, options);
      return {
        kind,
        id: res.data.id,
        status: res.data.status,
        isFinal: isFinalStatus(kind, res.data.status),
        data: res.data,
      };
    }

    if (kind === "payout") {
      const res = await this.getPayout(id, options);
      return {
        kind,
        id: res.data.id,
        status: res.data.status,
        isFinal: isFinalStatus(kind, res.data.status),
        data: res.data,
      };
    }

    if (kind === "card") {
      const res = await this.getCard(id, options);
      return {
        kind,
        id: res.data.id,
        status: res.data.status,
        isFinal: isFinalStatus(kind, res.data.status),
        data: res.data,
      };
    }

    if (kind === "cardholder") {
      const res = await this.getCardholder(id, options);
      const status = res.data.verification?.status ?? "pending";
      return {
        kind,
        id: res.data.id,
        status,
        isFinal: isFinalStatus(kind, status),
        data: res.data,
      };
    }

    const res = await this.getTransaction(id, options);
    const status = String(res.data.status ?? "unknown");
    return {
      kind: "transaction",
      id: String(res.data.id ?? id),
      status,
      isFinal: true,
      data: res.data,
    };
  }

  async getBalance(options: MonerailsRequestOptions = {}) {
    return this.client.request<Record<string, unknown>>({
      method: "GET",
      path: this.client.config.paths.balance,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async listOperators(
    query: { currency?: string; country?: string } = {},
    options: MonerailsRequestOptions = {},
  ) {
    const { payload: defaults, paths } = this.client.config;
    return this.client.request<MonerailsListResponse<Record<string, unknown>>>({
      method: "GET",
      path: paths.operators,
      query: {
        currency: query.currency ?? defaults.defaultCurrency,
        country: query.country ?? defaults.defaultCountry,
      },
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async getTransaction(transactionId: string, options: MonerailsRequestOptions = {}) {
    return this.client.request<Record<string, unknown>>({
      method: "GET",
      path: `${this.client.config.paths.transactions}/${encodeURIComponent(transactionId)}`,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }

  async listTransactions(
    query: { limit?: number; cursor?: string } = {},
    options: MonerailsRequestOptions = {},
  ) {
    return this.client.request<MonerailsListResponse<Record<string, unknown>>>({
      method: "GET",
      path: this.client.config.paths.transactions,
      query,
      headers: options.headers,
      timeoutMs: options.timeoutMs,
    });
  }
}

export function createMonerailsService(options: MonerailsClientOptions = {}): MonerailsService {
  return new MonerailsService(options);
}
