import type { NextConfig } from "next";

/**
 * Configuration volontairement minimale.
 *
 * - `cacheComponents` / `partialPrefetching` sont désactivés : nous servons des
 *   pages dépendant de la session et de la base (isolation multi-tenant), donc
 *   nous préférons un comportement de rendu explicite et prévisible.
 * - Tailwind 4 est compilé par Turbopack via un loader CSS (pas de PostCSS).
 */
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  // Autorise l'aperçu hébergé (sandbox) à charger les ressources de dev.
  allowedDevOrigins: ["*.e2b.app", "*.e2b.dev"],
};

export default nextConfig;
