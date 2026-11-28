import Link from "next/link";

export const metadata = { title: "Page introuvable" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-5 text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-muted">Erreur 404</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight">Cette page n&apos;existe pas</h1>
      <p className="mt-2 text-sm text-muted">
        Le lien est peut-être incomplet, ou la boutique a changé d&apos;adresse.
      </p>
      <Link
        href="/"
        className="mt-6 rounded-xl bg-forest px-5 py-3 text-base font-semibold text-cream"
      >
        Retour à l&apos;accueil
      </Link>
    </main>
  );
}
