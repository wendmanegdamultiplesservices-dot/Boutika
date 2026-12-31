import { randomUUID } from "node:crypto";

import type {
  MonerailsCard,
  MonerailsCardholder,
  MonerailsCollection,
  MonerailsConfig,
  MonerailsPayout,
} from "./types";

interface MockState {
  collections: Map<string, MonerailsCollection>;
  collectionPollCount: Map<string, number>;
  payouts: Map<string, MonerailsPayout>;
  payoutPollCount: Map<string, number>;
  cardholders: Map<string, MonerailsCardholder>;
  cards: Map<string, MonerailsCard>;
  transactions: Array<Record<string, unknown>>;
  xofBalance: number;
  usdCardsBalance: number;
}

const DEFAULT_OPERATORS: Record<string, Array<{ code: string; name: string; authorization: string }>> = {
  BF: [
    { code: "ORANGE", name: "Orange Money Burkina", authorization: "pin" },
    { code: "MOOV", name: "Moov Money Burkina", authorization: "pin" },
  ],
  CI: [
    { code: "ORANGE", name: "Orange Money Côte d'Ivoire", authorization: "otp" },
    { code: "MTN", name: "MTN MoMo Côte d'Ivoire", authorization: "pin" },
    { code: "MOOV", name: "Moov Money Côte d'Ivoire", authorization: "pin" },
    { code: "WAVE", name: "Wave Côte d'Ivoire", authorization: "pin" },
  ],
  SN: [
    { code: "ORANGE", name: "Orange Money Sénégal", authorization: "otp" },
    { code: "WAVE", name: "Wave Sénégal", authorization: "pin" },
    { code: "FREE", name: "Free Money Sénégal", authorization: "pin" },
  ],
  TG: [
    { code: "TMONEY", name: "Mixx by Yas (TMoney)", authorization: "pin" },
    { code: "MOOV", name: "Moov Money Togo", authorization: "pin" },
  ],
  BJ: [
    { code: "MTN", name: "MTN MoMo Bénin", authorization: "pin" },
    { code: "MOOV", name: "Moov Money Bénin", authorization: "pin" },
  ],
};

function createInitialState(): MockState {
  return {
    collections: new Map(),
    collectionPollCount: new Map(),
    payouts: new Map(),
    payoutPollCount: new Map(),
    cardholders: new Map(),
    cards: new Map(),
    transactions: [],
    xofBalance: 500_000,
    usdCardsBalance: 50_000, // 500.00 USD en cents
  };
}

function errorResponse(statusCode: number, code: string, message: string, param?: string) {
  return {
    statusCode,
    body: {
      error: {
        type: statusCode === 402 ? "payment_error" : "invalid_request_error",
        code,
        message,
        ...(param ? { param } : {}),
      },
    },
  };
}

function stripBasePrefix(fullPath: string, configuredBase: string): string {
  const normalizedBase = configuredBase.replace(/\/+$/, "");
  if (fullPath === normalizedBase) return "";
  if (fullPath.startsWith(`${normalizedBase}/`)) return fullPath.slice(normalizedBase.length);
  return fullPath;
}

export class MonerailsMockServer {
  private state: MockState = createInitialState();

  reset(): void {
    this.state = createInitialState();
  }

  async handle(params: {
    method: string;
    pathWithQuery: string;
    body?: unknown;
    config: MonerailsConfig;
  }): Promise<{ statusCode: number; body: unknown }> {
    const method = params.method.toUpperCase();
    const [rawPath, rawQuery = ""] = params.pathWithQuery.split("?");
    const query = new URLSearchParams(rawQuery);
    const body = (params.body ?? {}) as Record<string, unknown>;
    const { paths, payload: payloadDefaults } = params.config;

    // 1. Balance
    if (method === "GET" && rawPath === paths.balance) {
      return {
        statusCode: 200,
        body: {
          object: "balance",
          livemode: false,
          available: [
            { currency: payloadDefaults.defaultCurrency, amount: this.state.xofBalance },
            { currency: "USD", amount: this.state.usdCardsBalance },
          ],
        },
      };
    }

    // 2. Operators
    if (method === "GET" && rawPath === paths.operators) {
      const country = (query.get("country") ?? payloadDefaults.defaultCountry).toUpperCase();
      const currency = (query.get("currency") ?? payloadDefaults.defaultCurrency).toUpperCase();
      const ops = DEFAULT_OPERATORS[country] ?? DEFAULT_OPERATORS.BF;
      return {
        statusCode: 200,
        body: {
          object: "list",
          data: ops.map((op) => ({ ...op, country, currency })),
          has_more: false,
        },
      };
    }

    // 3. Collections
    if (rawPath === paths.collections || rawPath.startsWith(`${paths.collections}/`)) {
      const tail = stripBasePrefix(rawPath, paths.collections);

      if (method === "POST" && tail === "") {
        const amount = Number(body.amount);
        const phone = String(body.phone ?? "").trim();
        const operator = String(body.operator ?? "").trim().toUpperCase();
        const currency = String(body.currency ?? payloadDefaults.defaultCurrency).toUpperCase();
        const country = String(body.country ?? payloadDefaults.defaultCountry).toUpperCase();

        if (!Number.isInteger(amount) || amount <= 0) {
          return errorResponse(400, "parameter_invalid", "amount doit être un entier positif", "amount");
        }
        if (!phone) {
          return errorResponse(400, "parameter_missing", "phone est requis", "phone");
        }
        if (!operator) {
          return errorResponse(400, "parameter_missing", "operator est requis", "operator");
        }

        const id = randomUUID();
        const digits = phone.replace(/\D/g, "");
        const now = new Date().toISOString();

        // Scénarios déterministes en mode MOCK selon la fin du numéro
        let status: MonerailsCollection["status"] = "pending";
        let nextAction: MonerailsCollection["next_action"] = {
          type: "customer_approval",
          message: `Validez le paiement de ${amount} ${currency} sur votre téléphone (${operator}).`,
          ussd_code: operator === "ORANGE" ? "*144#" : "*555#",
        };
        let failureCode: string | null = null;
        let failureMessage: string | null = null;

        if (digits.endsWith("0000")) {
          status = "failed";
          nextAction = null;
          failureCode = "failed";
          failureMessage = "Paiement refusé par l'opérateur (simulation mock).";
        } else if (digits.endsWith("0001")) {
          status = "requires_otp";
          nextAction = {
            type: "otp",
            message: "Saisissez le code SMS reçu (code mock : 123456).",
          };
        } else if (digits.endsWith("0002")) {
          status = "expired";
          nextAction = null;
          failureCode = "expired";
          failureMessage = "Délai d'approbation expiré (simulation mock).";
        }

        const collection: MonerailsCollection = {
          id,
          object: "collection",
          status,
          amount,
          currency,
          country,
          phone,
          operator,
          client_reference:
            typeof body.client_reference === "string" ? body.client_reference : undefined,
          metadata:
            typeof body.metadata === "object" && body.metadata !== null
              ? (body.metadata as Record<string, unknown>)
              : undefined,
          next_action: nextAction,
          failure_code: failureCode,
          failure_message: failureMessage,
          livemode: false,
          created_at: now,
        };

        this.state.collections.set(id, collection);
        this.state.collectionPollCount.set(id, 0);
        return { statusCode: 201, body: collection };
      }

      if (method === "GET" && tail === "") {
        const ref = query.get("client_reference");
        const items = Array.from(this.state.collections.values()).filter((item) =>
          ref ? item.client_reference === ref : true,
        );
        return { statusCode: 200, body: { object: "list", data: items, has_more: false } };
      }

      const authorizeMatch = /^\/([^/]+)\/authorize$/.exec(tail);
      if (method === "POST" && authorizeMatch) {
        const item = this.state.collections.get(authorizeMatch[1]);
        if (!item) return errorResponse(404, "resource_missing", "Collection introuvable");
        const otp = String(body.otp ?? "").trim();
        if (otp !== "123456") {
          return errorResponse(402, "otp_invalid", "Code OTP invalide (attendu en mock : 123456)", "otp");
        }
        const fee = Math.round(item.amount * 0.025);
        const updated: MonerailsCollection = {
          ...item,
          status: "succeeded",
          fee,
          net: item.amount - fee,
          next_action: null,
        };
        this.state.collections.set(item.id, updated);
        this.state.xofBalance += updated.net ?? item.amount;
        return { statusCode: 200, body: updated };
      }

      const resendMatch = /^\/([^/]+)\/resend_otp$/.exec(tail);
      if (method === "POST" && resendMatch) {
        const item = this.state.collections.get(resendMatch[1]);
        if (!item) return errorResponse(404, "resource_missing", "Collection introuvable");
        return { statusCode: 200, body: item };
      }

      const idMatch = /^\/([^/]+)$/.exec(tail);
      if (method === "GET" && idMatch) {
        const item = this.state.collections.get(idMatch[1]);
        if (!item) return errorResponse(404, "resource_missing", "Collection introuvable");

        // En mode MOCK, une collection "pending" passe automatiquement à "succeeded" au suivi.
        const polls = (this.state.collectionPollCount.get(item.id) ?? 0) + 1;
        this.state.collectionPollCount.set(item.id, polls);
        if (item.status === "pending" && polls >= 1) {
          const fee = Math.round(item.amount * 0.025);
          const succeeded: MonerailsCollection = {
            ...item,
            status: "succeeded",
            fee,
            net: item.amount - fee,
            next_action: null,
          };
          this.state.collections.set(item.id, succeeded);
          this.state.xofBalance += succeeded.net ?? item.amount;
          return { statusCode: 200, body: succeeded };
        }
        return { statusCode: 200, body: item };
      }
    }

    // 4. Payouts
    if (rawPath === paths.payouts || rawPath.startsWith(`${paths.payouts}/`)) {
      const tail = stripBasePrefix(rawPath, paths.payouts);

      if (method === "POST" && tail === "") {
        const amount = Number(body.amount);
        const currency = String(body.currency ?? payloadDefaults.defaultCurrency).toUpperCase();
        const recipient = body.recipient as MonerailsPayout["recipient"] | undefined;
        if (!Number.isInteger(amount) || amount <= 0) {
          return errorResponse(400, "parameter_invalid", "amount doit être un entier positif", "amount");
        }
        if (!recipient || !recipient.name) {
          return errorResponse(400, "parameter_missing", "recipient.name est requis", "recipient");
        }

        const id = randomUUID();
        const phoneDigits = String(recipient.phone ?? "").replace(/\D/g, "");
        const failed = phoneDigits.endsWith("0000");

        const payout: MonerailsPayout = {
          id,
          object: "payout",
          status: failed ? "failed" : "pending",
          amount,
          fee: Math.round(amount * 0.015),
          currency,
          country: typeof body.country === "string" ? body.country : payloadDefaults.defaultCountry,
          recipient,
          client_reference:
            typeof body.client_reference === "string" ? body.client_reference : undefined,
          failure_code: failed ? "failed" : null,
          failure_message: failed ? "Transfert refusé par l'opérateur (simulation mock)." : null,
          metadata:
            typeof body.metadata === "object" && body.metadata !== null
              ? (body.metadata as Record<string, unknown>)
              : undefined,
          livemode: false,
          created_at: new Date().toISOString(),
        };

        this.state.payouts.set(id, payout);
        this.state.payoutPollCount.set(id, 0);
        return { statusCode: 201, body: payout };
      }

      if (method === "GET" && tail === "") {
        const ref = query.get("client_reference");
        const items = Array.from(this.state.payouts.values()).filter((item) =>
          ref ? item.client_reference === ref : true,
        );
        return { statusCode: 200, body: { object: "list", data: items, has_more: false } };
      }

      const idMatch = /^\/([^/]+)$/.exec(tail);
      if (method === "GET" && idMatch) {
        const item = this.state.payouts.get(idMatch[1]);
        if (!item) return errorResponse(404, "resource_missing", "Payout introuvable");
        const polls = (this.state.payoutPollCount.get(item.id) ?? 0) + 1;
        this.state.payoutPollCount.set(item.id, polls);
        if (item.status === "pending" && polls >= 1) {
          const succeeded: MonerailsPayout = { ...item, status: "succeeded" };
          this.state.payouts.set(item.id, succeeded);
          return { statusCode: 200, body: succeeded };
        }
        return { statusCode: 200, body: item };
      }
    }

    // 5. Cardholders
    if (rawPath === paths.cardholders || rawPath.startsWith(`${paths.cardholders}/`)) {
      const tail = stripBasePrefix(rawPath, paths.cardholders);

      if (method === "POST" && tail === "") {
        if (!body.first_name || !body.last_name || !body.email) {
          return errorResponse(400, "parameter_missing", "first_name, last_name et email sont requis");
        }
        const id = randomUUID();
        const cardholder: MonerailsCardholder = {
          id,
          object: "cardholder",
          type: String(body.type ?? "customer"),
          first_name: String(body.first_name),
          last_name: String(body.last_name),
          email: String(body.email),
          phone: String(body.phone ?? ""),
          country: String(body.country ?? payloadDefaults.defaultCountry),
          verification: { status: "pending", documents_on_file: Boolean(body.documents) },
          livemode: false,
          created_at: new Date().toISOString(),
        };
        this.state.cardholders.set(id, cardholder);
        return { statusCode: 201, body: cardholder };
      }

      const verifyMatch = /^\/([^/]+)\/verification$/.exec(tail);
      if (method === "POST" && verifyMatch) {
        const ch = this.state.cardholders.get(verifyMatch[1]);
        if (!ch) return errorResponse(404, "resource_missing", "Cardholder introuvable");
        const updated: MonerailsCardholder = {
          ...ch,
          verification: { status: "verified", documents_on_file: true },
        };
        this.state.cardholders.set(ch.id, updated);
        return { statusCode: 200, body: updated };
      }

      const idMatch = /^\/([^/]+)$/.exec(tail);
      if (method === "GET" && idMatch) {
        const ch = this.state.cardholders.get(idMatch[1]);
        if (!ch) return errorResponse(404, "resource_missing", "Cardholder introuvable");
        return { statusCode: 200, body: ch };
      }

      if (method === "GET" && tail === "") {
        return {
          statusCode: 200,
          body: { object: "list", data: Array.from(this.state.cardholders.values()), has_more: false },
        };
      }
    }

    // 6. Cards
    if (rawPath === paths.cards || rawPath.startsWith(`${paths.cards}/`)) {
      const tail = stripBasePrefix(rawPath, paths.cards);

      if (method === "POST" && tail === "") {
        const amount = Number(body.amount);
        if (!Number.isInteger(amount) || amount < 200) {
          return errorResponse(
            400,
            "parameter_invalid",
            "amount (en cents USD) doit être >= 200",
            "amount",
          );
        }
        const id = randomUUID();
        const card: MonerailsCard = {
          id,
          object: "card",
          type: String(body.type ?? "customer"),
          status: "active",
          cardholder: typeof body.cardholder === "string" ? body.cardholder : null,
          label: typeof body.label === "string" ? body.label : null,
          agent_name: typeof body.agent_name === "string" ? body.agent_name : null,
          currency: String(body.currency ?? "USD").toUpperCase(),
          balance: Math.max(100, amount - 100),
          last4: String(Math.floor(1000 + Math.random() * 9000)),
          brand: "visa",
          exp_month: 12,
          exp_year: 2029,
          single_use: Boolean(body.single_use),
          spending_limit:
            typeof body.spending_limit === "object" && body.spending_limit !== null
              ? (body.spending_limit as MonerailsCard["spending_limit"])
              : null,
          livemode: false,
          created_at: new Date().toISOString(),
        };
        this.state.cards.set(id, card);
        return { statusCode: 201, body: card };
      }

      if (method === "GET" && tail === "") {
        return {
          statusCode: 200,
          body: { object: "list", data: Array.from(this.state.cards.values()), has_more: false },
        };
      }

      const cardActionMatch = /^\/([^/]+)\/(fund|withdraw|freeze|unfreeze|terminate)$/.exec(tail);
      if (method === "POST" && cardActionMatch) {
        const [, cardId, action] = cardActionMatch;
        const card = this.state.cards.get(cardId);
        if (!card) return errorResponse(404, "resource_missing", "Carte introuvable");

        if (card.status === "terminated") {
          return errorResponse(400, "card_terminated", "Cette carte est clôturée");
        }

        if (action === "fund") {
          if (card.single_use) return errorResponse(400, "card_single_use", "Carte à usage unique");
          const amount = Number(body.amount);
          if (!Number.isInteger(amount) || amount <= 0) {
            return errorResponse(400, "parameter_invalid", "amount invalide", "amount");
          }
          const updated = { ...card, balance: card.balance + amount };
          this.state.cards.set(card.id, updated);
          return { statusCode: 200, body: updated };
        }

        if (action === "withdraw") {
          if (card.single_use) return errorResponse(400, "card_single_use", "Carte à usage unique");
          const amount = Number(body.amount);
          if (!Number.isInteger(amount) || amount <= 0 || card.balance - amount < 100) {
            return errorResponse(
              400,
              "insufficient_funds",
              "Solde insuffisant (au moins 100 cents USD doivent rester)",
              "amount",
            );
          }
          const updated = { ...card, balance: card.balance - amount };
          this.state.cards.set(card.id, updated);
          return { statusCode: 200, body: updated };
        }

        if (action === "freeze") {
          const updated: MonerailsCard = { ...card, status: "frozen" };
          this.state.cards.set(card.id, updated);
          return { statusCode: 200, body: updated };
        }

        if (action === "unfreeze") {
          const updated: MonerailsCard = { ...card, status: "active" };
          this.state.cards.set(card.id, updated);
          return { statusCode: 200, body: updated };
        }

        if (action === "terminate") {
          const updated: MonerailsCard = { ...card, status: "terminated", balance: 0 };
          this.state.cards.set(card.id, updated);
          return { statusCode: 200, body: updated };
        }
      }

      const idMatch = /^\/([^/]+)$/.exec(tail);
      if (method === "GET" && idMatch) {
        const card = this.state.cards.get(idMatch[1]);
        if (!card) return errorResponse(404, "resource_missing", "Carte introuvable");
        return { statusCode: 200, body: card };
      }
    }

    // 7. Transactions
    if (rawPath === paths.transactions || rawPath.startsWith(`${paths.transactions}/`)) {
      const tail = stripBasePrefix(rawPath, paths.transactions);
      if (method === "GET" && tail === "") {
        return {
          statusCode: 200,
          body: { object: "list", data: this.state.transactions, has_more: false },
        };
      }
      const idMatch = /^\/([^/]+)$/.exec(tail);
      if (method === "GET" && idMatch) {
        const tx = this.state.transactions.find((item) => item.id === idMatch[1]);
        if (!tx) return errorResponse(404, "resource_missing", "Transaction introuvable");
        return { statusCode: 200, body: tx };
      }
    }

    return errorResponse(404, "endpoint_not_found", `Route mock introuvable : ${method} ${rawPath}`);
  }
}

export const defaultMockServer = new MonerailsMockServer();
