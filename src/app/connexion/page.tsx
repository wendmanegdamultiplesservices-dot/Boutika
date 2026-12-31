import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { loginAction } from "@/app/actions/auth";
import { Alert, Field, SubmitButton } from "@/components/form";
import { getSession } from "@/server/current-user";

export const metadata: Metadata = {
  title: "Connexion",
  robots: { index: false, follow: false },
};

export default async function LoginPage({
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

      <h1 className="text-2xl font-bold tracking-tight">Connexion</h1>
      <p className="mt-1 text-sm text-muted">Accède à l&apos;espace de gestion de ta boutique.</p>

      {erreur ? (
        <div className="mt-5">
          <Alert>{erreur}</Alert>
        </div>
      ) : null}

      <form action={loginAction} className="mt-6 space-y-4">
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
          autoComplete="current-password"
        />
        <SubmitButton>Se connecter</SubmitButton>
      </form>

      <p className="mt-6 text-sm text-muted">
        Pas encore de boutique ?{" "}
        <Link href="/inscription" className="font-semibold text-forest underline underline-offset-2">
          Créer un compte
        </Link>
      </p>
    </main>
  );
}
