import type { Metadata } from "next";
import Link from "next/link";

import { changePasswordAction, logoutAction } from "@/app/actions/auth";
import { Alert, Field, SubmitButton } from "@/components/form";
import { requireUser } from "@/server/current-user";

export const metadata: Metadata = {
  title: "Changer de mot de passe",
  robots: { index: false, follow: false },
};

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { user } = await requireUser();
  const { erreur } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <Link href="/" className="mb-8 flex items-center gap-2">
        <span
          aria-hidden
          className="grid size-9 place-items-center rounded-xl bg-forest text-lg font-bold text-cream"
        >
          B
        </span>
        <span className="text-lg font-semibold tracking-tight">Boutika</span>
      </Link>

      {!user.mustChangePassword ? (
        <Link
          href="/dashboard"
          className="mb-4 inline-block text-sm text-muted underline underline-offset-2"
        >
          ← Retour au tableau de bord
        </Link>
      ) : null}

      <h1 className="text-2xl font-bold tracking-tight">
        {user.mustChangePassword ? "Choisis ton mot de passe" : "Changer de mot de passe"}
      </h1>
      <p className="mt-1 text-sm text-muted">
        {user.mustChangePassword
          ? "Le mot de passe actuel est temporaire. Définis-en un nouveau pour sécuriser ton compte."
          : "Ton mot de passe actuel est demandé pour confirmer le changement."}
      </p>

      {erreur ? (
        <div className="mt-5">
          <Alert>{erreur}</Alert>
        </div>
      ) : null}

      <form action={changePasswordAction} className="mt-6 space-y-4">
        <Field
          label="Mot de passe actuel"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <Field
          label="Nouveau mot de passe"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          hint="8 caractères minimum, avec au moins une lettre et un chiffre."
        />
        <Field
          label="Confirmer le nouveau mot de passe"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
        />
        <SubmitButton>Enregistrer</SubmitButton>
      </form>

      <form action={logoutAction} className="mt-6">
        <button type="submit" className="text-sm font-medium text-muted underline underline-offset-2">
          Se déconnecter
        </button>
      </form>
    </main>
  );
}
