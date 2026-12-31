import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Modèle de données V1 (multi-tenant).
 *
 * Règles structurantes :
 *  - Une seule base ; chaque table métier porte `shopId` (isolation par tenant).
 *  - Les montants sont des ENTIERS en FCFA (pas de centimes, pas de flottants).
 *  - Toute donnée sensible (mot de passe) est stockée hachée ; les jetons de
 *    session ne sont jamais stockés en clair (seulement leur HMAC).
 */

/** Colonne binaire (photos stockées en base pour la V1). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const userRoleEnum = pgEnum("user_role", ["ADMIN", "MERCHANT"]);

export const orderStatusEnum = pgEnum("order_status", [
  "NOUVELLE",
  "CONFIRMEE",
  "EXPEDIEE",
  "LIVREE",
  "ANNULEE",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    role: userRoleEnum("role").notNull().default("MERCHANT"),
    /** Force l'utilisateur à définir un nouveau mot de passe (seed admin). */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_email_unique").on(sql`lower(${table.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** HMAC-SHA256 du jeton : le jeton en clair n'existe que dans le cookie. */
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
    index("sessions_user_id_idx").on(table.userId),
  ],
);

export const shops = pgTable(
  "shops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** V1 : un compte = une boutique (unicité garantie ci-dessous). */
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Identifiant public : /boutique/<slug>. */
    slug: text("slug").notNull(),
    description: text("description"),
    whatsapp: text("whatsapp"),
    city: text("city"),
    logoUrl: text("logo_url"),
    currency: text("currency").notNull().default("FCFA"),
    country: text("country").notNull().default("BF"),
    plan: text("plan").notNull().default("TRIAL"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("shops_slug_unique").on(table.slug),
    uniqueIndex("shops_owner_unique").on(table.ownerId),
  ],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    /** Prix de vente en FCFA (entier). */
    price: integer("price").notNull(),
    /** Prix barré éventuel (promotion), toujours > price. */
    compareAtPrice: integer("compare_at_price"),
    /** Prix d'achat : sert au calcul de marge (aucun appel externe). */
    costPrice: integer("cost_price"),
    stock: integer("stock").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("products_shop_slug_unique").on(table.shopId, table.slug),
    index("products_shop_active_idx").on(table.shopId, table.isActive),
    check("products_price_non_negative", sql`${table.price} >= 0`),
    check("products_stock_non_negative", sql`${table.stock} >= 0`),
    check(
      "products_compare_at_price_valid",
      sql`${table.compareAtPrice} is null or ${table.compareAtPrice} > ${table.price}`,
    ),
    check(
      "products_cost_price_non_negative",
      sql`${table.costPrice} is null or ${table.costPrice} >= 0`,
    ),
  ],
);

/**
 * Photos. Stockées en base (bytea) pour la V1 : aucune dépendance externe,
 * donc testable et déployable sans compte de stockage. Le module
 * `src/server/media.ts` isole cet accès : passer à Vercel Blob ou R2 ne
 * touchera que ce fichier.
 */
export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    mimeType: text("mime_type").notNull(),
    width: integer("width"),
    height: integer("height"),
    sizeBytes: integer("size_bytes").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("media_shop_idx").on(table.shopId)],
);

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("product_images_product_idx").on(table.productId, table.position)],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    /** Numéro lisible : BOU-2026-000123, unique par boutique. */
    number: text("number").notNull(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    city: text("city"),
    address: text("address"),
    note: text("note"),
    /** Jeton unique par formulaire : empêche une double commande au double-clic. */
    submissionToken: text("submission_token"),
    /** Mode de paiement : CASH_ON_DELIVERY ou MOBILE_MONEY (Monerails). */
    paymentMethod: text("payment_method").notNull().default("CASH_ON_DELIVERY"),
    /** Statut du paiement : UNPAID, PENDING, PAID, FAILED, EXPIRED. */
    paymentStatus: text("payment_status").notNull().default("UNPAID"),
    paymentProvider: text("payment_provider"),
    paymentReference: text("payment_reference"),
    paymentNextAction: text("payment_next_action"),
    deliveryFee: integer("delivery_fee").notNull().default(0),
    subtotal: integer("subtotal").notNull(),
    total: integer("total").notNull(),
    status: orderStatusEnum("status").notNull().default("NOUVELLE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("orders_shop_number_unique").on(table.shopId, table.number),
    uniqueIndex("orders_shop_submission_unique").on(table.shopId, table.submissionToken),
    index("orders_shop_created_idx").on(table.shopId, table.createdAt),
    index("orders_shop_status_idx").on(table.shopId, table.status),
    index("orders_payment_ref_idx").on(table.paymentReference),
    check("orders_delivery_fee_non_negative", sql`${table.deliveryFee} >= 0`),
    check("orders_total_valid", sql`${table.total} = ${table.subtotal} + ${table.deliveryFee}`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Le produit peut être supprimé : on conserve une copie du nom et du prix. */
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    nameSnapshot: text("name_snapshot").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    index("order_items_order_idx").on(table.orderId),
    check("order_items_quantity_positive", sql`${table.quantity} > 0`),
    check("order_items_unit_price_non_negative", sql`${table.unitPrice} >= 0`),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id").references(() => shops.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_shop_created_idx").on(table.shopId, table.createdAt),
    index("audit_logs_action_created_idx").on(table.action, table.createdAt),
  ],
);

/**
 * Clés d'idempotence des requêtes POST Monerails :
 * empêche les doubles paiements/transferts et détecte toute réutilisation
 * d'une même clé avec un payload ou endpoint différent.
 */
export const monerailsIdempotencyKeys = pgTable(
  "monerails_idempotency_keys",
  {
    key: text("key").primaryKey(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    status: text("status").notNull().default("in_progress"),
    statusCode: integer("status_code"),
    responseBody: text("response_body"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("monerails_idempotency_expires_idx").on(table.expiresAt)],
);

/**
 * Déduplication des événements webhook Monerails par `event_id`.
 * L'insertion atomique a lieu AVANT tout traitement métier.
 */
export const monerailsWebhookEvents = pgTable(
  "monerails_webhook_events",
  {
    eventId: text("event_id").primaryKey(),
    eventType: text("event_type").notNull(),
    deliveryAttempt: integer("delivery_attempt"),
    signatureTimestamp: integer("signature_timestamp").notNull(),
    status: text("status").notNull().default("processing"),
    payload: text("payload").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("monerails_webhook_events_type_idx").on(table.eventType, table.createdAt)],
);

/** Journal des opérations Monerails (collections, payouts, cartes virtuelles). */
export const monerailsTransactions = pgTable(
  "monerails_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopId: uuid("shop_id").references(() => shops.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    externalId: text("external_id").notNull(),
    clientReference: text("client_reference"),
    idempotencyKey: text("idempotency_key"),
    mode: text("mode").notNull().default("sandbox"),
    amount: integer("amount"),
    currency: text("currency"),
    status: text("status").notNull(),
    operator: text("operator"),
    phone: text("phone"),
    rawResponse: text("raw_response").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("monerails_tx_kind_external_unique").on(table.kind, table.externalId),
    index("monerails_tx_order_idx").on(table.orderId),
    index("monerails_tx_shop_idx").on(table.shopId),
    index("monerails_tx_client_ref_idx").on(table.clientReference),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Shop = typeof shops.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type MonerailsTransaction = typeof monerailsTransactions.$inferSelect;
