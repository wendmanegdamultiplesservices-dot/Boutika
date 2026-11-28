const phases = [
  { label: "Socle technique (base, CI, déploiement)", state: "livré" },
  { label: "Comptes et connexion sécurisée", state: "en cours" },
  { label: "Produits et boutique publique", state: "à venir" },
  { label: "Commandes et tableau de bord", state: "à venir" },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col px-5 py-10 sm:px-8">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="grid size-9 place-items-center rounded-xl bg-forest text-lg font-bold text-cream"
          >
            B
          </span>
          <span className="text-lg font-semibold tracking-tight">Boutika</span>
        </div>
        <span className="rounded-full bg-sand px-3 py-1 text-xs font-medium text-muted">
          Version 1 · construction
        </span>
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
          Boutika réunit vos produits, vos commandes et vos clients dans un espace
          unique, pensé pour le mobile et pour les connexions lentes.
        </p>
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
          Sonde technique disponible sur{" "}
          <a
            className="font-medium text-forest underline underline-offset-2"
            href="/api/health"
          >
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
