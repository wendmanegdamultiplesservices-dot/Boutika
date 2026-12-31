/**
 * Échappement CSV compatible Excel FR (séparateur `;`).
 * Neutralise les formules Excel en début de cellule tout en préservant
 * les numéros de téléphone internationaux valides (`+22670123456`).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";

  let text = String(value);

  const isPhone = /^\+\d{7,15}$/.test(text);
  if (!isPhone && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[";\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
