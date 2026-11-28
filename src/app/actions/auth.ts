"use server";

import { redirect } from "next/navigation";

import {
  changePassword,
  isRegisterRateLimited,
  loginUser,
  registerUser,
} from "@/server/auth";
import { requireUser } from "@/server/current-user";
import {
  clearSessionCookie,
  getClientIp,
  getUserAgent,
  readSessionCookie,
  setSessionCookie,
} from "@/server/session-cookie";
import { destroySessionByToken } from "@/server/session-store";
import {
  changePasswordSchema,
  firstIssue,
  formDataToObject,
  loginSchema,
  registerSchema,
} from "@/lib/validation";

/**
 * Server Actions : les formulaires fonctionnent sans JavaScript côté client
 * (important sur un téléphone d'entrée de gamme en 3G).
 * En cas d'erreur, on revient sur la page avec un message en clair dans l'URL.
 */

function withError(path: string, message: string): never {
  redirect(`${path}?erreur=${encodeURIComponent(message)}`);
}

export async function registerAction(formData: FormData): Promise<void> {
  const parsed = registerSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) withError("/inscription", firstIssue(parsed.error));

  const ip = await getClientIp();
  const userAgent = await getUserAgent();

  if (await isRegisterRateLimited(ip)) {
    withError("/inscription", "Trop de comptes créés depuis cette connexion. Réessaie plus tard.");
  }

  const result = await registerUser(parsed.data, { ip, userAgent });

  if (!result.ok) {
    if (result.error === "EMAIL_TAKEN") {
      withError("/inscription", "Un compte existe déjà avec cet email.");
    }
    withError("/inscription", "Inscription impossible. Réessaie dans un instant.");
  }

  await setSessionCookie(result.token, result.expiresAt);
  redirect("/dashboard");
}

export async function loginAction(formData: FormData): Promise<void> {
  const parsed = loginSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) withError("/connexion", firstIssue(parsed.error));

  const ip = await getClientIp();
  const userAgent = await getUserAgent();

  const result = await loginUser(parsed.data, { ip, userAgent });

  if (!result.ok) {
    if (result.error === "TOO_MANY_ATTEMPTS") {
      withError(
        "/connexion",
        "Trop de tentatives échouées. Réessaie dans 15 minutes.",
      );
    }
    withError("/connexion", "Email ou mot de passe incorrect.");
  }

  await setSessionCookie(result.token, result.expiresAt);
  redirect(result.user.mustChangePassword ? "/mot-de-passe" : "/dashboard");
}

export async function logoutAction(): Promise<void> {
  const token = await readSessionCookie();
  if (token) {
    await destroySessionByToken(token);
  }
  await clearSessionCookie();
  redirect("/connexion");
}

export async function changePasswordAction(formData: FormData): Promise<void> {
  const { user, token } = await requireUser();

  const parsed = changePasswordSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) withError("/mot-de-passe", firstIssue(parsed.error));

  const result = await changePassword({
    userId: user.id,
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
    currentToken: token,
    ip: await getClientIp(),
  });

  if (!result.ok) {
    if (result.error === "SAME_PASSWORD") {
      withError("/mot-de-passe", "Choisis un mot de passe différent de l'actuel.");
    }
    withError("/mot-de-passe", "Mot de passe actuel incorrect.");
  }

  redirect("/dashboard?ok=mot-de-passe");
}
