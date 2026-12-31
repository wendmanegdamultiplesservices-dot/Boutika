import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { registerAction } from "@/app/actions/auth";
import { Alert, Field, SubmitButton } from "@/components/form";
import { getSession } from "@/server/current-user";

export const metadata: Metadata = {
  title: "Créer ma boutique",
  robots: { index: false, follow: false },
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/dashboard");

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

      <h1 className="text-2xl font-bold tracking-tight">Créer ma boutique</h1>
      <p className="mt-1 text-sm text-muted">
        Un compte, une boutique. L&apos;adresse publique sera générée automatiquement.
      </p>

      {erreur ? (
        <div className="mt-5">
          <Alert>{erreur}</Alert>
        </div>
      ) : null}

      <form action={registerAction} className="mt-6 space-y-4">
        <Field label="Nom de la boutique" name="shopName" placeholder="Chez Aminata" autoComplete="organization" />
        <Field label="Ton nom" name="name" placeholder="Aminata Ouédraogo" autoComplete="name" />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="toi@exemple.com"
        />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          hint="8 caractères minimum, avec au moins une lettre et un chiffre."
        />
        <SubmitButton>Créer ma boutique</SubmitButton>
      </form>

      <p className="mt-6 text-sm text-muted">
        Déjà un compte ?{" "}
        <Link href="/connexion" className="font-semibold text-forest underline underline-offset-2">
          Se connecter
        </Link>
      </p>
    </main>
  );
}
