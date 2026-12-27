import type { OrderStatus } from "@/db/schema";
import { requireShopContext } from "@/server/current-user";
import { listOrdersForExport } from "@/server/orders";

/**
 * Export CSV des commandes de la boutique connectée.
 * Séparateur `;` + BOM UTF-8 : le fichier s'ouvre correctement dans Excel FR.
 * Les valeurs sont échappées (guillemets, séparateurs, retours à la ligne) :
 * aucune formule ne peut être injectée dans le tableur.
 */

const STATUSES: OrderStatus[] = ["NOUVELLE", "CONFIRMEE", "EXPEDIEE", "LIVREE", "ANNULEE"];

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return "";

  let text = String(value);

  // Neutralise les formules Excel en début de cellule. Un numéro de téléphone
  // international (« +22670123456 ») reste intact : c'est un nombre, pas une formule.
  if (/^[=@\t\r]/.test(text) || /^[+\-](?!\d)/.test(text)) {
    text = `'${text}`;
  }

  if (/[";\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export async function GET(request: Request) {
  const { shop } = await requireShopContext();

  const url = new URL(request.url);
  const statutParam = url.searchParams.get("statut");
  const status = STATUSES.includes(statutParam as OrderStatus)
    ? (statutParam as OrderStatus)
    : undefined;

  const rows = await listOrdersForExport(shop.id, status);

  const header = [
    "Numero",
    "Date",
    "Statut",
    "Cliente",
    "Telephone",
    "Ville",
    "Adresse",
    "Precision",
    "Produit",
    "Prix unitaire (FCFA)",
    "Quantite",
    "Sous-total (FCFA)",
    "Livraison (FCFA)",
    "Total (FCFA)",
  ];

  const lines = [header.join(";")];

  for (const row of rows) {
    lines.push(
      [
        row.number,
        formatDate(row.createdAt),
        row.status,
        row.customerName,
        row.customerPhone,
        row.city ?? "",
        row.address ?? "",
        row.note ?? "",
        row.productName,
        row.unitPrice,
        row.quantity,
        row.subtotal,
        row.deliveryFee,
        row.total,
      ]
        .map(escapeCell)
        .join(";"),
    );
  }

  const csv = `\uFEFF${lines.join("\r\n")}`;
  const date = new Date().toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="commandes-${shop.slug}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
