/**
 * Données de démonstration — SÉPARÉES des données réelles.
 *
 * Crée (ou met à jour) une boutique clairement identifiée comme démonstration,
 * avec trois produits et leurs photos. Idempotent : peut être relancé.
 *
 * Usage : npm run db:demo
 * Variables : DEMO_EMAIL (défaut demo@boutika.local), DEMO_PASSWORD (défaut aléatoire).
 */
import "dotenv/config";

import { randomBytes } from "node:crypto";
import { deflateSync } from "node:zlib";

import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";

import { db, pool } from "../src/db";
import { products, shops, users } from "../src/db/schema";
import { attachImageToProduct, storeMedia } from "../src/server/media";

const DEMO_EMAIL = (process.env.DEMO_EMAIL ?? "demo@boutika.local").toLowerCase();
const DEMO_SLUG = "boutique-demo";

/* ─────────── Génération d'une image PNG unie (aucune dépendance) ─────────── */

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

/** PNG 600×600 d'une couleur unie, avec un liseré plus foncé. */
function solidPng(red: number, green: number, blue: number, size = 600): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // profondeur 8 bits
  ihdr[9] = 2; // truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rows: Buffer[] = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0; // filtre « none »
    const border = y < 8 || y >= size - 8;
    for (let x = 0; x < size; x += 1) {
      const edge = x < 8 || x >= size - 8;
      const shade = border || edge ? 0.82 : 1;
      row[1 + x * 3] = Math.round(red * shade);
      row[2 + x * 3] = Math.round(green * shade);
      row[3 + x * 3] = Math.round(blue * shade);
    }
    rows.push(row);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ─────────────────────────────── Données ─────────────────────────────────── */

const DEMO_PRODUCTS = [
  {
    name: "Robe en wax",
    slug: "robe-en-wax",
    description:
      "Robe en wax cousue main, taille ajustable. Parfait pour les cérémonies.\nLivraison à Ouagadougou sous 48 h.",
    price: 15_000,
    compareAtPrice: 20_000,
    costPrice: 9_000,
    stock: 8,
    color: [214, 84, 84],
  },
  {
    name: "Sac en cuir",
    slug: "sac-en-cuir",
    description: "Sac artisanal en cuir tanné, bandoulière réglable.",
    price: 22_000,
    compareAtPrice: null,
    costPrice: 13_000,
    stock: 4,
    color: [138, 96, 61],
  },
  {
    name: "Boubou brodé",
    slug: "boubou-brode",
    description: "Boubou en bazin riche avec broderies traditionnelles.",
    price: 35_000,
    compareAtPrice: null,
    costPrice: 24_000,
    stock: 2,
    color: [46, 94, 74],
  },
];

async function main() {
  const password = process.env.DEMO_PASSWORD ?? randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 12);

  const existingUser = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);

  let userId: string;
  if (existingUser[0]) {
    userId = existingUser[0].id;
    await db.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, userId));
    console.log(`Compte démo existant réutilisé : ${DEMO_EMAIL}`);
  } else {
    const [created] = await db
      .insert(users)
      .values({
        email: DEMO_EMAIL,
        passwordHash,
        name: "Boutique de démonstration",
        role: "MERCHANT",
        mustChangePassword: false,
      })
      .returning();
    userId = created.id;
    console.log(`Compte démo créé : ${DEMO_EMAIL}`);
  }

  const existingShop = await db.select().from(shops).where(eq(shops.slug, DEMO_SLUG)).limit(1);

  let shopId: string;
  if (existingShop[0]) {
    shopId = existingShop[0].id;
    await db
      .update(shops)
      .set({
        name: "Boutique démo",
        description:
          "Démonstration : produits fictifs, aucune commande réelle n'est traitée. Tu peux tout supprimer.",
        whatsapp: "+22670000000",
        city: "Ouagadougou",
        updatedAt: new Date(),
      })
      .where(eq(shops.id, shopId));
    console.log(`Boutique démo existante réutilisée : /boutique/${DEMO_SLUG}`);
  } else {
    const [created] = await db
      .insert(shops)
      .values({
        ownerId: userId,
        name: "Boutique démo",
        slug: DEMO_SLUG,
        description:
          "Démonstration : produits fictifs, aucune commande réelle n'est traitée. Tu peux tout supprimer.",
        whatsapp: "+22670000000",
        city: "Ouagadougou",
        plan: "TRIAL",
        trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      })
      .returning();
    shopId = created.id;
    console.log(`Boutique démo créée : /boutique/${DEMO_SLUG}`);
  }

  for (const item of DEMO_PRODUCTS) {
    const existing = await db
      .select()
      .from(products)
      .where(and(eq(products.shopId, shopId), eq(products.slug, item.slug)))
      .limit(1);

    const values = {
      name: item.name,
      description: item.description,
      price: item.price,
      compareAtPrice: item.compareAtPrice,
      costPrice: item.costPrice,
      stock: item.stock,
      isActive: true,
    };

    let productId: string;

    if (existing[0] && existing[0].shopId === shopId) {
      productId = existing[0].id;
      await db.update(products).set({ ...values, updatedAt: new Date() }).where(eq(products.id, productId));
    } else {
      const [created] = await db
        .insert(products)
        .values({ ...values, shopId, slug: item.slug })
        .returning();
      productId = created.id;
    }

    const png = solidPng(item.color[0], item.color[1], item.color[2]);
    const stored = await storeMedia(shopId, { buffer: png, width: 600, height: 600 });
    if (stored.ok) {
      await attachImageToProduct(productId, stored.id, shopId);
    } else {
      console.warn(`Photo non enregistrée pour ${item.name} : ${stored.error}`);
    }

    console.log(`Produit : ${item.name}`);
  }

  console.log("\n──────────────────────────────────────────────");
  console.log("Démo prête (données fictives, isolées dans leur propre compte)");
  console.log(`  Boutique : /boutique/${DEMO_SLUG}`);
  console.log(`  Email    : ${DEMO_EMAIL}`);
  console.log(`  Mot de passe : ${password}`);
  console.log("──────────────────────────────────────────────");
}

main()
  .catch((error) => {
    console.error("Démo échouée :", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
