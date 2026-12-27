import Link from "next/link";

import { logoutAction } from "@/app/actions/auth";
import { getShopContext } from "@/server/current-user";

/**
 * Garde serveur : aucune page enfant n'est rendue sans session valide,
 * et le contexte boutique est toujours celui du compte connecté.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, shop } = await getShopContext();

  return (
    <div className="min-h-dvh bg-cream">
      <header className="border-b border-sand bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-5 py-3">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-forest text-lg font-bold text-cream"
          >
            B
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{shop?.name ?? "Ma boutique"}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="rounded-lg border border-sand px-3 py-2 text-xs font-medium text-muted
                         hover:border-forest hover:text-forest"
            >
              Déconnexion
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-6">
        <nav aria-label="Navigation principale" className="mb-6 flex gap-2 overflow-x-auto pb-1">
          <Link
            href="/dashboard"
            className="shrink-0 rounded-full bg-forest px-4 py-2 text-sm font-medium text-cream"
          >
            Tableau de bord
          </Link>
          <Link
            href="/dashboard/produits"
            className="shrink-0 rounded-full border border-sand bg-white px-4 py-2 text-sm font-medium text-muted hover:text-forest"
          >
            Produits
          </Link>
          <Link
            href="/dashboard/commandes"
            className="shrink-0 rounded-full border border-sand bg-white px-4 py-2 text-sm font-medium text-muted hover:text-forest"
          >
            Commandes
          </Link>
          <Link
            href="/dashboard/reglages"
            className="shrink-0 rounded-full border border-sand bg-white px-4 py-2 text-sm font-medium text-muted hover:text-forest"
          >
            Réglages
          </Link>
          <Link
            href="/mot-de-passe"
            className="shrink-0 rounded-full border border-sand bg-white px-4 py-2 text-sm font-medium text-muted hover:text-forest"
          >
            Sécurité
          </Link>
        </nav>
        {children}
      </main>
    </div>
  );
}
