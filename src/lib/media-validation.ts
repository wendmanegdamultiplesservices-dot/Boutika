/**
 * Validation pure des images (aucune dépendance base de données).
 * Utilisable directement dans les tests unitaires et côté serveur.
 */

/** Refus au-delà de 2 Mo (filet de sécurité pour le parcours sans JavaScript). */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Taille maximale enregistrée : une photo compressée doit tenir largement dessous. */
export const MAX_STORED_BYTES = 700 * 1024;

/** Détecte le vrai type d'image à partir des octets, sans faire confiance au client. */
export function detectImageMime(buffer: Buffer): string | null {
  // WebP : "RIFF" (0..3) + taille + "WEBP" (8..11) — distingue WebP des fichiers WAV/AVI.
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  // JPEG : FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG : 89 50 4E 47
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }

  return null;
}

/** Décode une data URL (`data:image/webp;base64,...`) envoyée par le navigateur. */
export function parseDataUrl(input: string): { mime: string; buffer: Buffer } | null {
  const match = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(input.trim());
  if (!match) return null;

  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) return null;

  return { mime: match[1], buffer };
}
