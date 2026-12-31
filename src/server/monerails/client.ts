import { randomUUID } from "node:crypto";

import { loadMonerailsConfig, type MonerailsConfigOverrides } from "./config";
import {
  MonerailsError,
  MonerailsIdempotencyConflictError,
  MonerailsIdempotencyInProgressError,
} from "./errors";
import {
  computeRequestHash,
  MemoryIdempotencyStore,
  PostgresIdempotencyStore,
  type IdempotencyStore,
} from "./idempotency";
import { defaultMockServer, MonerailsMockServer } from "./mock";
import type { MonerailsApiResult, MonerailsConfig } from "./types";

export interface MonerailsClientOptions {
  config?: MonerailsConfigOverrides;
  idempotencyStore?: IdempotencyStore;
  mockServer?: MonerailsMockServer;
  fetchImpl?: typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseErrorPayload(raw: unknown, statusCode: number): {
  message: string;
  code: string;
  type: string;
  param?: string;
} {
  if (typeof raw === "object" && raw !== null) {
    const record = raw as Record<string, unknown>;
    const nested =
      typeof record.error === "object" && record.error !== null
        ? (record.error as Record<string, unknown>)
        : record;
    return {
      message: String(nested.message ?? `Erreur API Monerails (${statusCode})`),
      code: String(nested.code ?? "monerails_error"),
      type: String(nested.type ?? "api_error"),
      param: typeof nested.param === "string" ? nested.param : undefined,
    };
  }
  return {
    message: typeof raw === "string" && raw ? raw : `Erreur API Monerails (${statusCode})`,
    code: "monerails_error",
    type: "api_error",
  };
}

function isRetryableStatus(statusCode: number): boolean {
  return statusCode === 429 || statusCode === 500 || statusCode === 502 || statusCode === 503;
}

export class MonerailsClient {
  readonly config: MonerailsConfig;
  readonly idempotencyStore: IdempotencyStore;
  readonly mockServer: MonerailsMockServer;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MonerailsClientOptions = {}) {
    this.config = loadMonerailsConfig(options.config);
    this.idempotencyStore =
      options.idempotencyStore ??
      (this.config.persistToDatabase
        ? new PostgresIdempotencyStore()
        : new MemoryIdempotencyStore());
    this.mockServer = options.mockServer ?? defaultMockServer;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async request<T>(params: {
    method: "GET" | "POST" | "DELETE";
    path: string;
    query?: Record<string, string | number | undefined>;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<MonerailsApiResult<T>> {
    const method = params.method;
    const search = new URLSearchParams();
    if (params.query) {
      for (const [k, v] of Object.entries(params.query)) {
        if (v !== undefined && v !== "") search.set(k, String(v));
      }
    }
    const qs = search.toString();
    const pathWithQuery = qs ? `${params.path}?${qs}` : params.path;

    // Sur POST : clé d'idempotence systématique + contrôle de collision de payload.
    const idempotencyKey =
      method === "POST" ? (params.idempotencyKey?.trim() || randomUUID()) : undefined;

    if (method === "POST" && idempotencyKey) {
      const requestHash = computeRequestHash(method, pathWithQuery, params.body ?? {});
      const outcome = await this.idempotencyStore.begin({
        key: idempotencyKey,
        method,
        path: pathWithQuery,
        requestHash,
        ttlMs: this.config.idempotencyTtlMs,
      });

      if (outcome.status === "conflict") {
        throw new MonerailsIdempotencyConflictError(idempotencyKey, outcome.reason);
      }
      if (outcome.status === "in_progress") {
        throw new MonerailsIdempotencyInProgressError(idempotencyKey);
      }
      if (outcome.status === "replay") {
        if (outcome.statusCode >= 400) {
          const err = parseErrorPayload(outcome.responseBody, outcome.statusCode);
          throw new MonerailsError({
            ...err,
            statusCode: outcome.statusCode,
            retryable: false,
            details: outcome.responseBody,
          });
        }
        return {
          data: outcome.responseBody as T,
          statusCode: outcome.statusCode,
          idempotencyKey,
          replayed: true,
        };
      }
    }

    try {
      const result = await this.executeWithRetries<T>({
        method,
        pathWithQuery,
        body: params.body,
        idempotencyKey,
        extraHeaders: params.headers,
        timeoutMs: params.timeoutMs ?? this.config.timeoutMs,
      });

      if (method === "POST" && idempotencyKey) {
        await this.idempotencyStore.complete(idempotencyKey, result.statusCode, result.data);
      }

      return { ...result, idempotencyKey };
    } catch (error) {
      if (method === "POST" && idempotencyKey) {
        if (error instanceof MonerailsError && error.statusCode >= 400 && error.statusCode < 500) {
          // Les erreurs 4xx déterministes sont mémorisées pour rejouer la même réponse,
          // sauf 409 (verrou concurrent) et 429 (rate limit temporaire).
          if (error.statusCode !== 409 && error.statusCode !== 429) {
            await this.idempotencyStore.complete(
              idempotencyKey,
              error.statusCode,
              error.details ?? { error: { code: error.code, message: error.message } },
            );
          } else {
            await this.idempotencyStore.abort(idempotencyKey);
          }
        } else {
          // Erreur réseau ou 5xx : on libère la clé pour permettre le retry sûr.
          await this.idempotencyStore.abort(idempotencyKey);
        }
      }
      throw error;
    }
  }

  private async executeWithRetries<T>(params: {
    method: "GET" | "POST" | "DELETE";
    pathWithQuery: string;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    extraHeaders?: Record<string, string>;
    timeoutMs: number;
  }): Promise<{ data: T; statusCode: number; replayed: boolean }> {
    const attempts = Math.max(1, this.config.maxRetries + 1);

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const res = await this.executeOnce(params);

        if (res.statusCode >= 200 && res.statusCode < 300) {
          return {
            data: res.body as T,
            statusCode: res.statusCode,
            replayed: res.replayed,
          };
        }

        const err = parseErrorPayload(res.body, res.statusCode);
        if (res.statusCode === 422 && err.code === "idempotency_key_reused" && params.idempotencyKey) {
          throw new MonerailsIdempotencyConflictError(params.idempotencyKey, err.message);
        }
        if (res.statusCode === 409 && err.code === "idempotency_key_in_use" && params.idempotencyKey) {
          if (attempt + 1 < attempts) {
            await sleep(250 * (attempt + 1));
            continue;
          }
          throw new MonerailsIdempotencyInProgressError(params.idempotencyKey);
        }

        if (isRetryableStatus(res.statusCode) && attempt + 1 < attempts) {
          const delayMs = res.retryAfterMs ?? 300 * 2 ** attempt;
          await sleep(delayMs);
          continue;
        }

        throw new MonerailsError({
          ...err,
          statusCode: res.statusCode,
          retryable: isRetryableStatus(res.statusCode),
          details: res.body,
        });
      } catch (error) {
        if (error instanceof MonerailsError) {
          throw error;
        }
        // Erreur réseau / timeout : retry sûr avec la même Idempotency-Key.
        if (attempt + 1 < attempts) {
          await sleep(300 * 2 ** attempt);
          continue;
        }
        throw new MonerailsError({
          message:
            error instanceof Error
              ? `Échec réseau Monerails : ${error.message}`
              : "Échec réseau Monerails",
          statusCode: 503,
          code: "network_error",
          type: "api_connection_error",
          retryable: true,
        });
      }
    }

    throw new MonerailsError({
      message: "Nombre maximal de tentatives Monerails atteint",
      statusCode: 503,
      code: "max_retries_exceeded",
      retryable: true,
    });
  }

  private async executeOnce(params: {
    method: "GET" | "POST" | "DELETE";
    pathWithQuery: string;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    extraHeaders?: Record<string, string>;
    timeoutMs: number;
  }): Promise<{ statusCode: number; body: unknown; replayed: boolean; retryAfterMs?: number }> {
    if (this.config.mode === "mock") {
      const mockRes = await this.mockServer.handle({
        method: params.method,
        pathWithQuery: params.pathWithQuery,
        body: params.body,
        config: this.config,
      });
      return { statusCode: mockRes.statusCode, body: mockRes.body, replayed: false };
    }

    if (!this.config.apiKey) {
      throw new MonerailsError({
        message: `MONERAILS_API_KEY est requis en mode "${this.config.mode}". Activez MONERAILS_MODE=mock pour tester hors ligne.`,
        statusCode: 500,
        code: "missing_api_key",
        type: "configuration_error",
        retryable: false,
      });
    }

    if (this.config.mode === "sandbox" && this.config.apiKey.startsWith("mr_live_")) {
      throw new MonerailsError({
        message:
          "Sécurité : une clé de production (mr_live_*) ne peut pas être utilisée en mode MONERAILS_MODE=sandbox.",
        statusCode: 500,
        code: "live_key_in_sandbox",
        type: "configuration_error",
        retryable: false,
      });
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      [this.config.headers.authorization]: `${this.config.headers.authPrefix} ${this.config.apiKey}`.trim(),
      ...params.extraHeaders,
    };

    if (params.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (params.idempotencyKey) {
      headers[this.config.headers.idempotencyKey] = params.idempotencyKey;
    }

    const url = `${this.config.baseUrl}${params.pathWithQuery}`;
    const response = await this.fetchImpl(url, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(params.timeoutMs),
    });

    const text = await response.text();
    let parsedBody: unknown = null;
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }

    const retryAfterRaw = response.headers.get("retry-after");
    const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
    const retryAfterMs =
      Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : undefined;

    const replayedHeader = response.headers.get(this.config.headers.idempotentReplayed);
    return {
      statusCode: response.status,
      body: parsedBody,
      replayed: replayedHeader?.toLowerCase() === "true",
      retryAfterMs,
    };
  }
}
