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
  (table) => [index("audit_logs_shop_created_idx").on(table.shopId, table.createdAt)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Shop = typeof shops.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
