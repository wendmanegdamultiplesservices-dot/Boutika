# Intégration Monerails REST API

Boutika intègre l'API REST **Monerails** (`https://api.monerails.com/v1`) pour :
- les **collections Mobile Money** (Orange Money, Moov Money, Wave, MTN MoMo, TMoney) ;
- les **payouts** (versements sortants Mobile Money ou virement) ;
- les **cartes virtuelles** Visa/Mastercard (`cardholders` + `cards`) ;
- la **vérification des statuts** et les **webhooks sécurisés** (`POST /webhooks/monerails`).

---

## 1. Architecture des fichiers

- [`src/server/monerails/config.ts`](../src/server/monerails/config.ts) : chargement et surcharge des variables d'environnement, en-têtes, chemins et options de payload.
- [`src/server/monerails/idempotency.ts`](../src/server/monerails/idempotency.ts) : empreinte canonique SHA-256 et contrôle de collision de payload (`MemoryIdempotencyStore` & `PostgresIdempotencyStore`).
- [`src/server/monerails/mock.ts`](../src/server/monerails/mock.ts) : simulateur hors ligne complet activable avec `MONERAILS_MODE=mock`.
- [`src/server/monerails/client.ts`](../src/server/monerails/client.ts) : client HTTP `Bearer`, clé `Idempotency-Key` sur chaque `POST`, retries sécurisés sur erreurs réseau/5xx/429.
- [`src/server/monerails/service.ts`](../src/server/monerails/service.ts) : service métier (`MonerailsService`) + journalisation en base (`monerails_transactions`).
- [`src/server/monerails/webhook.ts`](../src/server/monerails/webhook.ts) : vérification HMAC-SHA256 sur `rawBody` (`crypto.timingSafeEqual`), anti-rejeu timestamp, déduplication atomique par `event_id` et synchronisation des commandes.
- [`src/app/webhooks/monerails/route.ts`](../src/app/webhooks/monerails/route.ts) : endpoint `POST /webhooks/monerails`.

---

## 2. Modes d'exécution (`MONERAILS_MODE`)

| Mode | Comportement | Clé requise |
| --- | --- | --- |
| `mock` | Simulateur local déterministe sans appel réseau | Non |
| `sandbox` | Appels HTTPS vers `MONERAILS_BASE_URL` (refuse toute clé `mr_live_*`) | `mr_test_...` |
| `live` | Appels HTTPS de production | `mr_live_...` |

En mode `mock`, la fin du numéro de téléphone permet de simuler tous les cas :
- `...0000` → paiement `failed` ;
- `...0001` → flux `requires_otp` (code mock accepté : `123456`) ;
- `...0002` → `expired` ;
- tout autre numéro → `pending` puis `succeeded` au suivi.

---

## 3. Idempotence & contrôle de collision de payload

Chaque requête `POST` envoie un en-tête `Idempotency-Key` (configurable via `MONERAILS_IDEMPOTENCY_HEADER`) et enregistre le hash SHA-256 canonique de `(method, path, body)` :
- **Même clé + même payload** → renvoie la réponse déjà enregistrée (`replayed: true`) sans re-exécuter l'opération financière.
- **Même clé + payload ou endpoint différent** → lève immédiatement `MonerailsIdempotencyConflictError` (HTTP `422`, code `idempotency_key_reused`).
- **Erreur réseau ou `5xx`** → la clé est libérée pour autoriser un retry sûr avec la même `Idempotency-Key`.

---

## 4. Webhook `POST /webhooks/monerails`

1. Lecture des octets bruts (`await request.arrayBuffer()`) **avant** tout `JSON.parse`.
2. Vérification HMAC-SHA256 avec `crypto.timingSafeEqual` sur `${t}.${rawBody}` (ou `rawBody` seul si `MONERAILS_WEBHOOK_SIGNATURE_FORMAT=raw_body`). Supporte plusieurs signatures `v1` pendant une rotation de secret.
3. Anti-rejeu timestamp : rejette (`401`) tout événement hors fenêtre `±MONERAILS_WEBHOOK_TOLERANCE_SECONDS` (défaut `300` s).
4. Déduplication atomique par `event_id` dans `monerails_webhook_events` **avant** l'exécution du handler métier. Un doublon répond `200 { ok: true, duplicate: true }` sans retraiter la commande.

### Tester le webhook en local (`curl`)

```bash
SECRET="whsec_test_local_secret_32_characters"
BODY='{"id":"evt_test_001","object":"event","type":"collection.succeeded","livemode":false,"data":{"object":{"id":"col_123","object":"collection","status":"succeeded","client_reference":"BOU-2026-000001"}}}'
T=$(date +%s)
SIG=$(printf '%s' "$T.$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/^.* //')

curl -X POST http://localhost:3000/webhooks/monerails \
  -H "Content-Type: application/json" \
  -H "Monerail-Signature: t=$T,v1=$SIG" \
  -H "Monerail-Event-Id: evt_test_001" \
  -d "$BODY"
```

---

## 5. Exemple d'appel applicatif

Exécuter l'exemple complet fourni dans [`scripts/monerails-example.ts`](../scripts/monerails-example.ts) :

```bash
MONERAILS_MODE=mock npm run monerails:example
```

Ou directement depuis le code serveur :

```ts
import { createMonerailsService } from "@/server/monerails";

const monerails = createMonerailsService();

const collection = await monerails.createCollection(
  {
    amount: 15_000,
    currency: "XOF",
    country: "BF",
    phone: "+22670123456",
    operator: "ORANGE",
    client_reference: "BOU-2026-000001",
  },
  { idempotencyKey: "order-collection-uuid" },
);

const status = await monerails.checkStatus("collection", collection.data.id);
```
