import type { NextConfig } from "next";

/**
 * Configuration de production.
 *
 * - `cacheComponents` / `partialPrefetching` restent désactivés : les pages
 *   dépendent de la session et de la base (isolation multi-tenant), on préfère
 *   un rendu explicite et prévisible.
 * - Tailwind 4 est compilé par Turbopack via un loader CSS (pas de PostCSS).
 * - Les en-têtes de sécurité sont ajoutés ci-dessous.
 */

const isDev = process.env.NODE_ENV !== "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  // Next injecte un bootstrap inline ; en dev, Turbopack a besoin de eval.
  isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  // En développement, l'aperçu est affiché dans une iframe : on l'autorise.
  isDev ? "frame-ancestors *" : "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isDev
    ? []
    : [
        // Le refus d'iframe est appliqué en production uniquement
        // (l'aperçu de développement s'affiche dans une iframe).
        { key: "X-Frame-Options", value: "DENY" },
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]),
];

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  poweredByHeader: false,
  // Autorise l'aperçu hébergé (sandbox) à charger les ressources de dev.
  allowedDevOrigins: ["*.e2b.app", "*.e2b.dev"],
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
