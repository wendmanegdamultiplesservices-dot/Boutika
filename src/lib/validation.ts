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
