/**
 * Génération de slugs publics (URL de boutique : /boutique/mon-slug).
 * Fonctions pures : faciles à tester, aucune dépendance réseau.
 */

const RESERVED = new Set([
  "admin",
  "api",
  "app",
  "boutique",
  "commande",
  "connexion",
  "dashboard",
  "inscription",
  "mot-de-passe",
  "panier",
  "static",
  "webhooks",
  "www",
  "_next",
]);

/** Vrai si le slug est réservé par une route de l'application. */
export function isReservedSlug(value: string): boolean {
  return RESERVED.has(value);
}

/** Convertit un texte libre en slug sûr pour une URL et un nom de dossier. */
export function slugify(input: string, maxLength = 40): string {
  const slug = input
    .normalize("NFD")
    // Retire les diacritiques (é → e, à → a…)
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");

  if (!slug) return "boutique";
  return RESERVED.has(slug) ? `${slug}-boutique` : slug;
}

/**
 * Trouve un slug disponible en suffixant -2, -3… si nécessaire.
 * `isTaken` est injecté pour rester testable sans base de données.
 */
export async function ensureUniqueSlug(
  base: string,
  isTaken: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const root = slugify(base);
  let candidate = root;
  let suffix = 2;

  while (await isTaken(candidate)) {
    const suffixText = `-${suffix}`;
    candidate = `${root.slice(0, 40 - suffixText.length)}${suffixText}`;
    suffix += 1;
    if (suffix > 500) throw new Error("Impossible de générer un slug unique");
  }

  return candidate;
}
