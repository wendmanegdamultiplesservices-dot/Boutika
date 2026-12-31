import { headers } from "next/headers";

import { getAppUrl } from "@/lib/env";

/**
 * Construit l'URL publique de base : utilise APP_URL si configurée, sinon
 * déduit le domaine courant depuis les en-têtes HTTP (Vercel / proxy).
 */
export async function resolvePublicBaseUrl(): Promise<string> {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return getAppUrl();
  }

  try {
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
    if (host) {
      const proto =
        headerList.get("x-forwarded-proto") ??
        (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
      return `${proto}://${host}`.replace(/\/+$/, "");
    }
  } catch {
    // Hors contexte requête HTTP (ex. tests) : repli sur getAppUrl().
  }

  return getAppUrl();
}
