ALTER TABLE "orders" ADD COLUMN "submission_token" text;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_shop_submission_unique" ON "orders" USING btree ("shop_id","submission_token");