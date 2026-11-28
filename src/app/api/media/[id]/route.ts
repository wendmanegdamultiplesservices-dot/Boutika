import { getShopForUser } from "@/server/auth";
import { getServableMedia } from "@/server/media";
import { readSessionCookie } from "@/server/session-cookie";
import { findSession } from "@/server/session-store";

/**
 * Sert une photo de produit.
 *
 * - produit visible → cache public long (la photo ne change jamais d'URL) ;
 * - produit masqué → uniquement pour le propriétaire connecté, sinon 404.
 */
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await getServableMedia(id);
  if (!item) return new Response("Introuvable", { status: 404 });

  if (!item.isPublic) {
    const token = await readSessionCookie();
    const session = await findSession(token);
    const shop = session ? await getShopForUser(session.user.id) : null;
    if (!shop || shop.id !== item.shopId) {
      return new Response("Introuvable", { status: 404 });
    }
  }

  return new Response(new Uint8Array(item.data), {
    headers: {
      "Content-Type": item.mimeType,
      "Content-Length": String(item.data.length),
      "Cache-Control": item.isPublic
        ? "public, max-age=31536000, immutable"
        : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
