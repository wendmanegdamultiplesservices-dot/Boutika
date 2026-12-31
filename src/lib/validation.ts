import { z } from "zod";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password";

const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "password",
  "motdepasse",
  "azertyuiop",
  "qwertyuiop",
  "password1",
  "admin123",
]);

export const emailSchema = z
  .string()
  .trim()
  .min(1, "L'email est requis")
  .max(254, "Email trop long")
  .email("Email invalide")
  .transform((value) => value.toLowerCase());

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`)
  .max(PASSWORD_MAX_LENGTH, "Le mot de passe ne doit pas dépasser 72 caractères")
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), {
    message: "Ce mot de passe est trop courant",
  })
  .refine((value) => /[a-zA-Z]/.test(value) && /\d/.test(value), {
    message: "Le mot de passe doit contenir au moins une lettre et un chiffre",
  });

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Le nom doit contenir au moins 2 caractères").max(80),
  email: emailSchema,
  password: passwordSchema,
  shopName: z
    .string()
    .trim()
    .min(2, "Le nom de la boutique doit contenir au moins 2 caractères")
    .max(60),
});

export const loginSchema = z.object({
  email: emailSchema,
  // On ne valide pas la robustesse à la connexion : un ancien mot de passe
  // reste valide tant qu'il correspond au hash stocké.
  password: z.string().min(1, "Le mot de passe est requis").max(PASSWORD_MAX_LENGTH),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Mot de passe actuel requis").max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, "Confirmation requise"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Les deux mots de passe ne correspondent pas",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Le nouveau mot de passe doit être différent de l'actuel",
    path: ["newPassword"],
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Renvoie le premier message d'erreur lisible d'un échec Zod. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Données invalides";
}

/** Transforme un FormData en objet simple (valeurs texte uniquement). */
export function formDataToObject(formData: FormData): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") result[key] = value;
  }
  return result;
}

/** Entier optionnel : une chaîne vide devient `undefined` (et non 0). */
const optionalInt = (max: number) =>
  z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? undefined : value),
    z.coerce
      .number({ message: "Valeur numérique attendue" })
      .int("Valeur entière attendue")
      .min(0, "Valeur négative interdite")
      .max(max, "Valeur trop élevée")
      .optional(),
  );

export const productSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Le nom du produit doit contenir au moins 2 caractères")
      .max(120, "Le nom du produit est trop long"),
    description: z
      .string()
      .trim()
      .max(2000, "La description ne doit pas dépasser 2000 caractères")
      .optional()
      .transform((value) => (value ? value : undefined)),
    price: z.coerce
      .number({ message: "Prix invalide" })
      .int("Le prix doit être un nombre entier de FCFA")
      .min(1, "Le prix doit être supérieur à 0")
      .max(100_000_000, "Prix trop élevé"),
    compareAtPrice: optionalInt(100_000_000),
    costPrice: optionalInt(100_000_000),
    stock: z.coerce
      .number({ message: "Stock invalide" })
      .int("Le stock doit être un nombre entier")
      .min(0, "Le stock ne peut pas être négatif")
      .max(1_000_000, "Stock trop élevé"),
    isActive: z.preprocess(
      (value) => value === "on" || value === "true" || value === true,
      z.boolean(),
    ),
  })
  .refine((data) => data.compareAtPrice === undefined || data.compareAtPrice > data.price, {
    message: "Le prix barré doit être supérieur au prix de vente",
    path: ["compareAtPrice"],
  });

export type ProductInput = z.infer<typeof productSchema>;

/** Formate un montant en FCFA : 15000 → « 15 000 FCFA ». */
export function formatFcfa(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(amount)} FCFA`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vrai si la chaîne est un UUID valide.
 * Indispensable avant toute requête Postgres sur une colonne `uuid` :
 * un identifiant absent ou bricolé provoquerait une erreur SQL (500).
 */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/* ─────────────────────────── Commandes ─────────────────────────────────── */

/**
 * Numéro de téléphone ouest-africain, normalisé au format international.
 * Accepte « 70 12 34 56 », « +226 70123456 », « 0022670123456 », « 00225... ».
 * Renvoie `null` si le numéro est inutilisable.
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return null;

  if (digits.startsWith("00")) {
    const intl = digits.slice(2);
    if (intl.length >= 9 && intl.length <= 15) return `+${intl}`;
    return null;
  }
  if (digits.startsWith("226") && digits.length === 11) return `+${digits}`;
  if (digits.length === 8) return `+226${digits}`;
  if (digits.length >= 9 && digits.length <= 15) return `+${digits}`;
  return null;
}

export const orderSchema = z.object({
  productId: z.string().uuid("Produit invalide"),
  submissionToken: z.string().uuid("Jeton de commande invalide"),
  quantity: z.coerce
    .number({ message: "Quantité invalide" })
    .int("Quantité entière attendue")
    .min(1, "La quantité doit être au moins 1")
    .max(50, "Quantité maximale : 50 par commande"),
  customerName: z
    .string()
    .trim()
    .min(2, "Indique ton nom (2 caractères minimum)")
    .max(80, "Nom trop long"),
  customerPhone: z
    .string()
    .trim()
    .min(1, "Le numéro de téléphone est requis")
    .transform((value, ctx) => {
      const normalized = normalizePhone(value);
      if (!normalized) {
        ctx.addIssue({ code: "custom", message: "Numéro de téléphone invalide" });
        return z.NEVER;
      }
      return normalized;
    }),
  city: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((value) => (value ? value : undefined)),
  address: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value ? value : undefined)),
  note: z
    .string()
    .trim()
    .max(500, "Note trop longue (500 caractères maximum)")
    .optional()
    .transform((value) => (value ? value : undefined)),
  /** Champ piège : doit rester vide (les robots le remplissent). */
  website: z.string().max(0, "Commande refusée").optional(),
  paymentMethod: z.enum(["CASH_ON_DELIVERY", "MOBILE_MONEY"]).optional().default("CASH_ON_DELIVERY"),
  mobileMoneyOperator: z
    .string()
    .trim()
    .toUpperCase()
    .max(24)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type OrderInput = z.infer<typeof orderSchema>;

/* ──────────────────────── Réglages de la boutique ──────────────────────── */

export const shopSettingsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom de la boutique doit contenir au moins 2 caractères")
    .max(60, "Nom trop long"),
  description: z
    .string()
    .trim()
    .max(400, "La description ne doit pas dépasser 400 caractères")
    .optional()
    .transform((value) => (value ? value : undefined)),
  whatsapp: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      const normalized = normalizePhone(value);
      if (!normalized) {
        ctx.addIssue({ code: "custom", message: "Numéro WhatsApp invalide" });
        return z.NEVER;
      }
      return normalized;
    }),
  city: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export const shopSlugSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "L'adresse doit contenir au moins 3 caractères")
    .max(40, "L'adresse ne doit pas dépasser 40 caractères")
    .regex(
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])$/,
      "Lettres minuscules, chiffres et tirets uniquement (sans tiret au début ni à la fin)",
    ),
});
