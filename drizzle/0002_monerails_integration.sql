CREATE TABLE "monerails_idempotency_keys" (
	"key" text PRIMARY KEY NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"status_code" integer,
	"response_body" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monerails_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid,
	"order_id" uuid,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"client_reference" text,
	"idempotency_key" text,
	"mode" text DEFAULT 'sandbox' NOT NULL,
	"amount" integer,
	"currency" text,
	"status" text NOT NULL,
	"operator" text,
	"phone" text,
	"raw_response" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monerails_webhook_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"delivery_attempt" integer,
	"signature_timestamp" integer NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"payload" text NOT NULL,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_method" text DEFAULT 'CASH_ON_DELIVERY' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_status" text DEFAULT 'UNPAID' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_provider" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_reference" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_next_action" text;--> statement-breakpoint
ALTER TABLE "monerails_transactions" ADD CONSTRAINT "monerails_transactions_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monerails_transactions" ADD CONSTRAINT "monerails_transactions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monerails_idempotency_expires_idx" ON "monerails_idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "monerails_tx_kind_external_unique" ON "monerails_transactions" USING btree ("kind","external_id");--> statement-breakpoint
CREATE INDEX "monerails_tx_order_idx" ON "monerails_transactions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "monerails_tx_shop_idx" ON "monerails_transactions" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "monerails_tx_client_ref_idx" ON "monerails_transactions" USING btree ("client_reference");--> statement-breakpoint
CREATE INDEX "monerails_webhook_events_type_idx" ON "monerails_webhook_events" USING btree ("event_type","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_created_idx" ON "audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "orders_payment_ref_idx" ON "orders" USING btree ("payment_reference");