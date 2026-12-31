import type { Metadata } from "next";

import { logoutAction } from "@/app/actions/auth";
import { DashboardNav } from "@/components/dashboard-nav";
import { getShopContext } from "@/server/current-user";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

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
        <DashboardNav />
        {children}
      </main>
    </div>
  );
}
