export type MonerailsMode = "mock" | "sandbox" | "live";

export type MonerailsSignatureFormat = "timestamp_dot_body" | "raw_body";

export interface MonerailsHeaderConfig {
  authorization: string;
  authPrefix: string;
  idempotencyKey: string;
  idempotentReplayed: string;
  webhookSignature: string;
  webhookTimestamp: string;
  webhookEventId: string;
  webhookEventType: string;
  webhookDeliveryAttempt: string;
}

export interface MonerailsPathConfig {
  balance: string;
  operators: string;
  transactions: string;
  collections: string;
  payouts: string;
  cardholders: string;
  cards: string;
}

export interface MonerailsPayloadConfig {
  defaultCurrency: string;
  defaultCountry: string;
  signatureFormat: MonerailsSignatureFormat;
  eventIdField: string;
  eventTypeField: string;
}

export interface MonerailsConfig {
  mode: MonerailsMode;
  baseUrl: string;
  apiKey?: string;
  webhookSecret?: string;
  timeoutMs: number;
  maxRetries: number;
  idempotencyTtlMs: number;
  webhookToleranceSeconds: number;
  persistToDatabase: boolean;
  headers: MonerailsHeaderConfig;
  paths: MonerailsPathConfig;
  payload: MonerailsPayloadConfig;
}

export interface MonerailsRequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Contexte facultatif pour tracer l'opération dans `monerails_transactions`. */
  shopId?: string | null;
  orderId?: string | null;
}

export interface MonerailsNextAction {
  type: "customer_approval" | "otp" | string;
  message?: string;
  ussd_code?: string;
  [key: string]: unknown;
}

export type MonerailsCollectionStatus =
  | "pending"
  | "requires_otp"
  | "processing"
  | "succeeded"
  | "failed"
  | "expired"
  | (string & {});

export interface CreateCollectionInput {
  amount: number;
  currency?: string;
  country?: string;
  phone: string;
  operator: string;
  client_reference?: string;
  metadata?: Record<string, unknown>;
  /** Champs supplémentaires libres pour garder le payload extensible. */
  extra?: Record<string, unknown>;
}

export interface MonerailsCollection {
  id: string;
  object: "collection";
  status: MonerailsCollectionStatus;
  amount: number;
  fee?: number;
  net?: number;
  currency: string;
  country?: string;
  phone: string;
  operator: string;
  client_reference?: string;
  next_action?: MonerailsNextAction | null;
  failure_code?: string | null;
  failure_message?: string | null;
  metadata?: Record<string, unknown>;
  livemode?: boolean;
  created_at?: string;
  [key: string]: unknown;
}

export interface AuthorizeCollectionInput {
  collectionId: string;
  otp: string;
  extra?: Record<string, unknown>;
}

export type MonerailsPayoutStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | (string & {});

export interface MonerailsPayoutRecipient {
  type: "mobile_money" | "bank_transfer" | string;
  name: string;
  phone?: string;
  operator?: string;
  bank_code?: string;
  account_number?: string;
  [key: string]: unknown;
}

export interface CreatePayoutInput {
  amount: number;
  currency?: string;
  country?: string;
  recipient: MonerailsPayoutRecipient;
  client_reference?: string;
  metadata?: Record<string, unknown>;
  extra?: Record<string, unknown>;
}

export interface MonerailsPayout {
  id: string;
  object: "payout";
  status: MonerailsPayoutStatus;
  amount: number;
  fee?: number;
  currency: string;
  country?: string;
  recipient: MonerailsPayoutRecipient;
  client_reference?: string;
  failure_code?: string | null;
  failure_message?: string | null;
  metadata?: Record<string, unknown>;
  livemode?: boolean;
  created_at?: string;
  [key: string]: unknown;
}

export interface CreateCardholderInput {
  type: "customer" | "team";
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  country: string;
  birth_date: string;
  id_document: "national_id" | "passport" | "driver_license" | "voters_card" | string;
  id_number?: string;
  documents: {
    front: string;
    back?: string;
  };
  extra?: Record<string, unknown>;
}

export interface VerifyCardholderInput {
  cardholderId: string;
  id_number: string;
  birth_date: string;
  place_of_birth: string;
  address: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postal_code?: string;
  };
  documents?: {
    front?: string;
    back?: string;
  };
  extra?: Record<string, unknown>;
}

export interface MonerailsCardholder {
  id: string;
  object: "cardholder";
  type: "customer" | "team" | string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  country: string;
  verification?: {
    status: "pending" | "in_review" | "verified" | "rejected" | string;
    reason?: string | null;
    documents_on_file?: boolean;
  };
  livemode?: boolean;
  created_at?: string;
  [key: string]: unknown;
}

export type MonerailsCardStatus =
  | "pending"
  | "active"
  | "frozen"
  | "terminated"
  | "failed"
  | (string & {});

export interface CreateCardInput {
  type: "customer" | "team" | "agent" | string;
  cardholder?: string;
  label?: string;
  agent_name?: string;
  amount: number;
  currency?: string;
  single_use?: boolean;
  spending_limit?: {
    amount: number;
    interval: "per_transaction" | "daily" | "weekly" | "monthly" | "all_time" | string;
  };
  metadata?: Record<string, unknown>;
  extra?: Record<string, unknown>;
}

export interface MonerailsCard {
  id: string;
  object: "card";
  type: string;
  status: MonerailsCardStatus;
  cardholder?: string | null;
  label?: string | null;
  agent_name?: string | null;
  currency: string;
  balance: number;
  last4?: string;
  brand?: "visa" | "mastercard" | string;
  exp_month?: number;
  exp_year?: number;
  single_use?: boolean;
  spending_limit?: { amount: number; interval: string } | null;
  metadata?: Record<string, unknown>;
  livemode?: boolean;
  created_at?: string;
  [key: string]: unknown;
}

export interface CardAmountInput {
  cardId: string;
  amount: number;
  extra?: Record<string, unknown>;
}

export type MonerailsResourceKind = "collection" | "payout" | "card" | "cardholder" | "transaction";

export interface MonerailsStatusResult<T = Record<string, unknown>> {
  kind: MonerailsResourceKind;
  id: string;
  status: string;
  isFinal: boolean;
  replayed?: boolean;
  data: T;
}

export interface MonerailsListResponse<T> {
  object?: "list";
  data: T[];
  has_more?: boolean;
  next_cursor?: string | null;
  [key: string]: unknown;
}

export interface MonerailsWebhookEvent<T = Record<string, unknown>> {
  id: string;
  object?: string;
  type: string;
  livemode?: boolean;
  created_at?: string;
  data: {
    object: T;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface MonerailsApiResult<T> {
  data: T;
  statusCode: number;
  idempotencyKey?: string;
  replayed: boolean;
}
