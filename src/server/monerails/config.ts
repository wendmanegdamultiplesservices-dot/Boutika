import type {
  MonerailsConfig,
  MonerailsMode,
  MonerailsSignatureFormat,
} from "./types";

export type MonerailsConfigOverrides = Partial<
  Omit<MonerailsConfig, "headers" | "paths" | "payload">
> & {
  headers?: Partial<MonerailsConfig["headers"]>;
  paths?: Partial<MonerailsConfig["paths"]>;
  payload?: Partial<MonerailsConfig["payload"]>;
};

export const DEFAULT_MONERAILS_BASE_URL = "https://api.monerails.com/v1";

function normalizeMode(raw: string | undefined, apiKey: string | undefined): MonerailsMode {
  const value = raw?.trim().toLowerCase();
  if (value === "mock") return "mock";
  if (value === "sandbox" || value === "test") return "sandbox";
  if (value === "live" || value === "production") return "live";

  if (process.env.MONERAILS_MOCK === "true") return "mock";
  if (process.env.MONERAILS_SANDBOX === "true") return "sandbox";

  if (apiKey?.startsWith("mr_live_")) return "live";
  if (apiKey && apiKey.trim().length > 0) return "sandbox";
  return "mock";
}

function normalizePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function normalizePath(raw: string | undefined, fallback: string): string {
  const value = raw?.trim();
  if (!value) return fallback;
  return value.startsWith("/") ? value : `/${value}`;
}

function normalizeSignatureFormat(raw: string | undefined): MonerailsSignatureFormat {
  return raw?.trim().toLowerCase() === "raw_body" ? "raw_body" : "timestamp_dot_body";
}

export function loadMonerailsConfig(overrides: MonerailsConfigOverrides = {}): MonerailsConfig {
  const apiKey = (overrides.apiKey ?? process.env.MONERAILS_API_KEY)?.trim() || undefined;
  const mode = overrides.mode ?? normalizeMode(process.env.MONERAILS_MODE, apiKey);

  const rawBaseUrl =
    overrides.baseUrl ??
    (mode === "sandbox" ? process.env.MONERAILS_SANDBOX_BASE_URL : undefined) ??
    process.env.MONERAILS_BASE_URL ??
    DEFAULT_MONERAILS_BASE_URL;

  const baseUrl = rawBaseUrl.trim().replace(/\/+$/, "") || DEFAULT_MONERAILS_BASE_URL;

  return {
    mode,
    baseUrl,
    apiKey,
    webhookSecret:
      (overrides.webhookSecret ?? process.env.MONERAILS_WEBHOOK_SECRET)?.trim() || undefined,
    timeoutMs:
      overrides.timeoutMs ?? normalizePositiveInt(process.env.MONERAILS_TIMEOUT_MS, 15_000),
    maxRetries:
      overrides.maxRetries ?? normalizePositiveInt(process.env.MONERAILS_MAX_RETRIES, 2),
    idempotencyTtlMs:
      overrides.idempotencyTtlMs ??
      normalizePositiveInt(process.env.MONERAILS_IDEMPOTENCY_TTL_HOURS, 24) * 60 * 60 * 1000,
    webhookToleranceSeconds:
      overrides.webhookToleranceSeconds ??
      normalizePositiveInt(process.env.MONERAILS_WEBHOOK_TOLERANCE_SECONDS, 300),
    persistToDatabase:
      overrides.persistToDatabase ??
      (Boolean(process.env.DATABASE_URL?.trim()) && process.env.MONERAILS_PERSIST !== "false"),
    headers: {
      authorization:
        overrides.headers?.authorization ??
        process.env.MONERAILS_AUTH_HEADER?.trim() ??
        "Authorization",
      authPrefix:
        overrides.headers?.authPrefix ??
        process.env.MONERAILS_AUTH_PREFIX?.trim() ??
        "Bearer",
      idempotencyKey:
        overrides.headers?.idempotencyKey ??
        process.env.MONERAILS_IDEMPOTENCY_HEADER?.trim() ??
        "Idempotency-Key",
      idempotentReplayed:
        overrides.headers?.idempotentReplayed ??
        process.env.MONERAILS_IDEMPOTENT_REPLAYED_HEADER?.trim() ??
        "Idempotent-Replayed",
      webhookSignature:
        overrides.headers?.webhookSignature ??
        process.env.MONERAILS_WEBHOOK_SIGNATURE_HEADER?.trim() ??
        "Monerail-Signature",
      webhookTimestamp:
        overrides.headers?.webhookTimestamp ??
        process.env.MONERAILS_WEBHOOK_TIMESTAMP_HEADER?.trim() ??
        "",
      webhookEventId:
        overrides.headers?.webhookEventId ??
        process.env.MONERAILS_WEBHOOK_EVENT_ID_HEADER?.trim() ??
        "Monerail-Event-Id",
      webhookEventType:
        overrides.headers?.webhookEventType ??
        process.env.MONERAILS_WEBHOOK_EVENT_TYPE_HEADER?.trim() ??
        "Monerail-Event-Type",
      webhookDeliveryAttempt:
        overrides.headers?.webhookDeliveryAttempt ??
        process.env.MONERAILS_WEBHOOK_DELIVERY_ATTEMPT_HEADER?.trim() ??
        "Monerail-Delivery-Attempt",
    },
    paths: {
      balance: normalizePath(
        overrides.paths?.balance ?? process.env.MONERAILS_PATH_BALANCE,
        "/balance",
      ),
      operators: normalizePath(
        overrides.paths?.operators ?? process.env.MONERAILS_PATH_OPERATORS,
        "/operators",
      ),
      transactions: normalizePath(
        overrides.paths?.transactions ?? process.env.MONERAILS_PATH_TRANSACTIONS,
        "/transactions",
      ),
      collections: normalizePath(
        overrides.paths?.collections ?? process.env.MONERAILS_PATH_COLLECTIONS,
        "/collections",
      ),
      payouts: normalizePath(
        overrides.paths?.payouts ?? process.env.MONERAILS_PATH_PAYOUTS,
        "/payouts",
      ),
      cardholders: normalizePath(
        overrides.paths?.cardholders ?? process.env.MONERAILS_PATH_CARDHOLDERS,
        "/cardholders",
      ),
      cards: normalizePath(overrides.paths?.cards ?? process.env.MONERAILS_PATH_CARDS, "/cards"),
    },
    payload: {
      defaultCurrency:
        (overrides.payload?.defaultCurrency ?? process.env.MONERAILS_DEFAULT_CURRENCY)?.trim() ||
        "XOF",
      defaultCountry:
        (overrides.payload?.defaultCountry ?? process.env.MONERAILS_DEFAULT_COUNTRY)?.trim() ||
        "BF",
      signatureFormat:
        overrides.payload?.signatureFormat ??
        normalizeSignatureFormat(process.env.MONERAILS_WEBHOOK_SIGNATURE_FORMAT),
      eventIdField:
        (overrides.payload?.eventIdField ?? process.env.MONERAILS_WEBHOOK_EVENT_ID_FIELD)?.trim() ||
        "id",
      eventTypeField:
        (
          overrides.payload?.eventTypeField ?? process.env.MONERAILS_WEBHOOK_EVENT_TYPE_FIELD
        )?.trim() || "type",
    },
  };
}
