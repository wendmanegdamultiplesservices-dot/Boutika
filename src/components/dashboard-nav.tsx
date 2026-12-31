"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Tableau de bord", exact: true },
  { href: "/dashboard/produits", label: "Produits", exact: false },
  { href: "/dashboard/commandes", label: "Commandes", exact: false },
  { href: "/dashboard/reglages", label: "Réglages", exact: false },
  { href: "/mot-de-passe", label: "Sécurité", exact: true },
];

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigation principale" className="mb-6 flex gap-2 overflow-x-auto pb-1">
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "shrink-0 rounded-full bg-forest px-4 py-2 text-sm font-medium text-cream"
                : "shrink-0 rounded-full border border-sand bg-white px-4 py-2 text-sm font-medium text-muted hover:text-forest"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
