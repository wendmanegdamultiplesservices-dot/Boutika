import { NextResponse } from "next/server";

import { processMonerailsWebhook } from "@/server/monerails";

export const dynamic = "force-dynamic";

/**
 * Webhook Monerails (`POST /webhooks/monerails`).
 *
 * 1. Lit les octets bruts (`arrayBuffer`) AVANT tout parsing JSON.
 * 2. Vérifie la signature HMAC-SHA256 en temps constant (`timingSafeEqual`).
 * 3. Contrôle la fenêtre temporelle anti-rejeu (`Monerail-Signature` t=...).
 * 4. Déduplique atomiquement par `event_id` en base AVANT tout traitement.
 */
export async function POST(request: Request) {
  const rawBody = Buffer.from(await request.arrayBuffer());

  const result = await processMonerailsWebhook({
    rawBody,
    headers: request.headers,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, eventId: result.eventId },
      { status: result.statusCode },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      duplicate: Boolean(result.duplicate),
      eventId: result.eventId,
      eventType: result.eventType,
    },
    { status: result.statusCode },
  );
}
