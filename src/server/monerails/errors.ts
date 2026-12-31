export class MonerailsError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly type: string;
  readonly param?: string;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(params: {
    message: string;
    statusCode?: number;
    code?: string;
    type?: string;
    param?: string;
    retryable?: boolean;
    details?: unknown;
  }) {
    super(params.message);
    this.name = "MonerailsError";
    this.statusCode = params.statusCode ?? 500;
    this.code = params.code ?? "monerails_error";
    this.type = params.type ?? "api_error";
    this.param = params.param;
    this.retryable = params.retryable ?? false;
    this.details = params.details;
  }
}

export class MonerailsIdempotencyConflictError extends MonerailsError {
  readonly idempotencyKey: string;

  constructor(idempotencyKey: string, message?: string) {
    super({
      message:
        message ??
        `Collision d'idempotence : la clé "${idempotencyKey}" a déjà été utilisée avec un payload ou un endpoint différent.`,
      statusCode: 422,
      code: "idempotency_key_reused",
      type: "invalid_request_error",
      retryable: false,
    });
    this.name = "MonerailsIdempotencyConflictError";
    this.idempotencyKey = idempotencyKey;
  }
}

export class MonerailsIdempotencyInProgressError extends MonerailsError {
  readonly idempotencyKey: string;

  constructor(idempotencyKey: string) {
    super({
      message: `Une requête avec la clé d'idempotence "${idempotencyKey}" est déjà en cours de traitement.`,
      statusCode: 409,
      code: "idempotency_key_in_use",
      type: "conflict_error",
      retryable: true,
    });
    this.name = "MonerailsIdempotencyInProgressError";
    this.idempotencyKey = idempotencyKey;
  }
}

export type WebhookSignatureFailureReason =
  | "missing_secret"
  | "missing_signature"
  | "malformed_signature"
  | "expired_timestamp"
  | "invalid_signature";

export class MonerailsWebhookSignatureError extends MonerailsError {
  readonly reason: WebhookSignatureFailureReason;

  constructor(reason: WebhookSignatureFailureReason, message: string) {
    super({
      message,
      statusCode: 401,
      code: reason,
      type: "webhook_signature_error",
      retryable: false,
    });
    this.name = "MonerailsWebhookSignatureError";
    this.reason = reason;
  }
}
