"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Erreur inattendue côté serveur ou client.
 * On affiche un message neutre : jamais de détail technique au visiteur,
 * mais l'erreur est journalisée côté serveur (digest).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Erreur applicative", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-5 text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-muted">Erreur</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight">Quelque chose s&apos;est mal passé</h1>
      <p className="mt-2 text-sm text-muted">
        L&apos;incident a été enregistré. Tu peux réessayer ; si le problème persiste, reviens dans
        quelques minutes.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-xs text-muted">Référence : {error.digest}</p>
      ) : null}
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-forest px-5 py-3 text-base font-semibold text-cream"
        >
          Réessayer
        </button>
        <Link
          href="/"
          className="rounded-xl border border-sand px-5 py-3 text-base font-medium text-ink"
        >
          Accueil
        </Link>
      </div>
    </main>
  );
}
