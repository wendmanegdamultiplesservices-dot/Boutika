import Link from "next/link";

const phases = [
  { label: "Socle technique (base, CI, déploiement)", state: "livré" },
  { label: "Comptes, connexion et isolation des boutiques", state: "livré" },
  { label: "Produits, photos et boutique publique", state: "livré" },
  { label: "Commandes, statuts et export CSV", state: "livré" },
  { label: "Statistiques réelles et réglages de la boutique", state: "livré" },
  { label: "Durcissement, démonstration et documentation", state: "livré" },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col px-5 py-10 sm:px-8">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="grid size-9 place-items-center rounded-xl bg-forest text-lg font-bold text-cream"
          >
            B
          </span>
          <span className="text-lg font-semibold tracking-tight">Boutika</span>
        </div>
        <Link
          href="/connexion"
          className="rounded-xl border border-sand px-4 py-2 text-sm font-medium text-forest hover:border-forest"
        >
          Espace commerçant
        </Link>
      </header>

      <section className="mt-12 sm:mt-16">
        <p className="text-sm font-semibold uppercase tracking-wider text-forest-soft">
          Vente en ligne · Afrique de l&apos;Ouest
        </p>
        <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          Votre boutique en ligne,
          <br />
          <span className="text-forest">sans complication.</span>
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">
          Publiez vos produits, recevez de vraies commandes et suivez-les — dans un espace
          unique, pensé pour le mobile et pour les connexions lentes.
        </p>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/inscription"
            className="rounded-xl bg-forest px-5 py-3 text-center text-base font-semibold text-cream hover:bg-forest-soft"
          >
            Créer ma boutique
          </Link>
          <Link
            href="/connexion"
            className="rounded-xl border border-sand bg-white px-5 py-3 text-center text-base font-semibold text-forest hover:border-forest"
          >
            J&apos;ai déjà un compte
          </Link>
        </div>
      </section>

      <section className="mt-10 rounded-2xl border border-sand bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          État réel du développement
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Cette page ne présente aucune fonctionnalité qui ne serait pas déjà
          opérationnelle. Voici où en est la version 1 :
        </p>
        <ul className="mt-4 space-y-3">
          {phases.map((phase) => (
            <li key={phase.label} className="flex items-start gap-3 text-sm">
              <span
                aria-hidden
                className={`mt-1.5 size-2.5 shrink-0 rounded-full ${
                  phase.state === "livré"
                    ? "bg-forest"
                    : phase.state === "en cours"
                      ? "bg-amber"
                      : "bg-sand"
                }`}
              />
              <span className="flex-1 text-ink">{phase.label}</span>
              <span className="shrink-0 text-xs font-medium text-muted">{phase.state}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-muted">
          La version 1 est complète et testée. La mise en ligne dépend de la création des
          comptes Neon et Vercel.
        </p>
        <p className="mt-2 text-xs text-muted">
          Sonde technique disponible sur{" "}
          <a className="font-medium text-forest underline underline-offset-2" href="/api/health">
            /api/health
          </a>
          .
        </p>
      </section>

      <footer className="mt-auto pt-12 text-xs text-muted">
        © {new Date().getFullYear()} Boutika — Ouagadougou, Burkina Faso
      </footer>
    </main>
  );
}
