/**
 * Exemple complet d'utilisation du service Monerails dans Boutika :
 *  1. Collection Mobile Money (avec Idempotency-Key + détection de collision)
 *  2. Payout Mobile Money
 *  3. Carte virtuelle (création cardholder + vérification + émission + recharge)
 *  4. Vérification des statuts
 *  5. Signature et vérification d'un webhook POST /webhooks/monerails
 *
 * Exécution en mode MOCK (sans clé API ni base obligatoire) :
 *   MONERAILS_MODE=mock npm run monerails:example
 */
import "dotenv/config";

import { randomUUID } from "node:crypto";

import {
  createMonerailsService,
  MemoryIdempotencyStore,
  MemoryWebhookDeduplicationStore,
  MonerailsIdempotencyConflictError,
  processMonerailsWebhook,
  signMonerailsWebhookPayload,
} from "../src/server/monerails";

async function main() {
  const mode = (process.env.MONERAILS_MODE as "mock" | "sandbox" | "live" | undefined) ?? "mock";
  const webhookSecret = process.env.MONERAILS_WEBHOOK_SECRET || "whsec_demo_example_secret_32chars";

  const monerails = createMonerailsService({
    config: {
      mode,
      webhookSecret,
      persistToDatabase: false,
    },
    idempotencyStore: new MemoryIdempotencyStore(),
  });

  console.log(`=== Monerails Exemple (mode=${monerails.client.config.mode}) ===`);

  // 1. Collection Mobile Money avec Idempotency-Key
  const collectionKey = `col-${randomUUID()}`;
  const collection = await monerails.createCollection(
    {
      amount: 15_000,
      currency: "XOF",
      country: "BF",
      phone: "+22670123456",
      operator: "ORANGE",
      client_reference: "BOU-2026-000042",
      metadata: { boutique: "chez-aminata" },
    },
    { idempotencyKey: collectionKey },
  );
  console.log("1) Collection créée :", collection.data.id, "statut =", collection.data.status);

  // Rejeu avec le même payload -> retourne la réponse mémorisée sans double débit
  const replayed = await monerails.createCollection(
    {
      amount: 15_000,
      currency: "XOF",
      country: "BF",
      phone: "+22670123456",
      operator: "ORANGE",
      client_reference: "BOU-2026-000042",
      metadata: { boutique: "chez-aminata" },
    },
    { idempotencyKey: collectionKey },
  );
  console.log("   Rejeu idempotent :", replayed.replayed, "id =", replayed.data.id);

  // Collision de payload avec la même clé -> erreur 422 immédiate
  try {
    await monerails.createCollection(
      {
        amount: 20_000, // montant modifié !
        currency: "XOF",
        country: "BF",
        phone: "+22670123456",
        operator: "ORANGE",
      },
      { idempotencyKey: collectionKey },
    );
  } catch (error) {
    if (error instanceof MonerailsIdempotencyConflictError) {
      console.log("   Collision détectée (422) :", error.code);
    } else {
      throw error;
    }
  }

  // 2. Payout Mobile Money
  const payout = await monerails.createPayout(
    {
      amount: 10_000,
      currency: "XOF",
      country: "BF",
      recipient: {
        type: "mobile_money",
        name: "Aminata Ouédraogo",
        phone: "+22670123456",
        operator: "ORANGE",
      },
      client_reference: "payout-001",
    },
    { idempotencyKey: `pay-${randomUUID()}` },
  );
  console.log("2) Payout créé :", payout.data.id, "statut =", payout.data.status);

  // 3. Carte virtuelle (cardholder + vérification + émission + recharge)
  const cardholder = await monerails.createCardholder({
    type: "customer",
    first_name: "Aminata",
    last_name: "Ouédraogo",
    email: "aminata@example.com",
    phone: "+22670123456",
    country: "BF",
    birth_date: "1994-05-12",
    id_document: "national_id",
    id_number: "BF98765432",
    documents: {
      front: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
      back: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    },
  });
  await monerails.verifyCardholder({
    cardholderId: cardholder.data.id,
    id_number: "BF98765432",
    birth_date: "1994-05-12",
    place_of_birth: "Ouagadougou",
    address: { line1: "Secteur 15", city: "Ouagadougou", state: "Kadiogo" },
  });
  const card = await monerails.createCard({
    type: "customer",
    cardholder: cardholder.data.id,
    label: "Achats fournisseurs",
    amount: 2_500, // 25.00 USD en cents
    spending_limit: { amount: 10_000, interval: "monthly" },
  });
  const fundedCard = await monerails.fundCard({ cardId: card.data.id, amount: 1_000 });
  console.log(
    "3) Carte virtuelle :",
    fundedCard.data.id,
    "solde =",
    fundedCard.data.balance,
    "cents",
  );

  // 4. Vérification des statuts
  const status = await monerails.checkStatus("collection", collection.data.id);
  console.log("4) Statut collection vérifié :", status.status, "final =", status.isFinal);

  // 5. Simulation de réception webhook signé HMAC-SHA256 sur rawBody
  const eventPayload = JSON.stringify({
    id: `evt_${randomUUID()}`,
    object: "event",
    type: "collection.succeeded",
    livemode: false,
    created_at: new Date().toISOString(),
    data: { object: { ...collection.data, status: "succeeded" } },
  });
  const rawBody = Buffer.from(eventPayload, "utf8");
  const signed = signMonerailsWebhookPayload(rawBody, webhookSecret);
  const dedupeStore = new MemoryWebhookDeduplicationStore();

  const firstDelivery = await processMonerailsWebhook({
    rawBody,
    headers: {
      "Monerail-Signature": signed.header,
      "Monerail-Event-Id": JSON.parse(eventPayload).id,
    },
    configOverrides: { webhookSecret, persistToDatabase: false },
    dedupeStore,
    onEvent: async (evt) => {
      console.log("5) Webhook traité :", evt.type, evt.id);
    },
  });
  const duplicateDelivery = await processMonerailsWebhook({
    rawBody,
    headers: { "Monerail-Signature": signed.header },
    configOverrides: { webhookSecret, persistToDatabase: false },
    dedupeStore,
  });
  console.log(
    "   1er appel handled =",
    firstDelivery.handled,
    "| 2e appel duplicate =",
    duplicateDelivery.duplicate,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
