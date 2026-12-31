# Boutika

Boutique en ligne pour commerçants d'Afrique de l'Ouest : créer sa boutique,
publier ses produits, recevoir des commandes **réellement enregistrées** et les
suivre depuis un tableau de bord. Mobile d'abord, conçu pour les connexions
lentes.

> **Principe non négociable :** aucune fonctionnalité n'est annoncée comme
> terminée si elle n'est pas testée de bout en bout. Aucun paiement, message ou
> événement de suivi n'est simulé, ni dans le code, ni dans l'interface.

---

## État du projet

| Phase | Contenu | Statut |
| --- | --- | --- |
| 0 | Socle : Next.js, TypeScript, base Postgres, migrations, CI, déploiement, seed admin | ✅ **livré** |
| 1 | Comptes, connexion sécurisée, isolation multi-tenant, changement de mot de passe forcé | ✅ **livré** |
| 2 | Produits, photos compressées, boutique publique | ✅ **livré** |
| 3 | Commandes réelles, tableau de bord, export CSV | ✅ **livré** |
| 4 | Statistiques calculées, réglages boutique | ✅ **livré** |
| 5 | Durcissement, données de démonstration, documentation de déploiement | ✅ **livré** |

Hors périmètre de la V1 (décidé avec le porteur du projet) : paiement mobile
money (V1 = paiement à la livraison + confirmation WhatsApp) et modules IA
(calculateur de prix, génération de prompt) — prévus pour une phase ultérieure.

---

## Stack

| Couche | Choix | Pourquoi |
| --- | --- | --- |
| Framework | **Next.js 16** (App Router) + **React 19** | Rendu serveur = pages légères, un seul déploiement front + API |
| Langage | **TypeScript** strict | Les erreurs de type sont trouvées avant la production |
| Styles | **Tailwind CSS 4** | CSS minimal, aucun CDN, polices système (pas de requête externe) |
| Base | **PostgreSQL** (Neon en production) | Transactions, contraintes `CHECK`, isolation par `shopId` |
| ORM | **Drizzle ORM** + `drizzle-kit` | Migrations SQL lisibles, typage strict, aucune dépendance binaire |
| Validation | **Zod** | Une seule source de vérité pour valider toute entrée |
| Mots de passe | **bcryptjs** (coût 12) | Hachage lent, bibliothèque pure JS (fonctionne en serverless) |

`Prisma` a été écarté : ses outils de migration téléchargent des binaires natifs
pendant le build, ce qui casse les environnements sans accès à
`binaries.prisma.sh`. Drizzle produit des migrations SQL pures, versionnées et
rejouables sur n'importe quel Postgres.

---

## Installation locale

Prérequis : **Node.js ≥ 22** et un **PostgreSQL ≥ 14** accessible.

```bash
# 1. Dépendances
npm ci

# 2. Configuration
cp .env.example .env
#   → renseigner DATABASE_URL
#   → générer SESSION_SECRET :
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Base de données
createdb boutika            # ou créer la base sur Neon
npm run db:migrate          # applique les migrations SQL de ./drizzle
npm run db:seed             # crée le compte administrateur (ADMIN_EMAIL / ADMIN_PASSWORD)

# 4. Démarrage
npm run dev                 # http://localhost:3000
```

Vérification immédiate : `curl http://localhost:3000/api/health` doit répondre
`{"status":"ok","database":"up", ...}`.

### Scripts

| Commande | Effet |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm run build` / `npm start` | Build et serveur de production |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Tests (Vitest) — unitaires et intégration sur base réelle |
| `npm run verify` | lint + typecheck + test + build (à lancer avant chaque commit) |
| `npm run db:generate` | Génère une migration SQL à partir de `src/db/schema.ts` |
| `npm run db:migrate` | Applique les migrations |
| `npm run db:seed` | Crée / met à jour le compte administrateur (idempotent) |
| `npm run db:setup` | `db:migrate` puis `db:seed` en une commande |
| `npm run db:demo` | Crée une boutique de **démonstration** isolée (produits fictifs) |
| `npm run db:studio` | Explorateur de base Drizzle Studio |
| `npm run monerails:example` | Exemple complet Monerails (collections, payouts, cartes, webhook) |

---

## Organisation du code

```
src/
  app/                 Routes (App Router)
    api/health/        Sonde de santé (vérifie réellement la base)
    webhooks/monerails/ Récepteur webhook Monerails (HMAC-SHA256 + anti-rejeu + déduplication)
  db/
    schema.ts          Modèle de données (source de vérité)
    index.ts           Pool Postgres + client Drizzle
  components/
    form.tsx           Champs et boutons accessibles (cibles tactiles 48 px)
  lib/
    env.ts             Validation des variables d'environnement (Zod)
    password.ts        Hachage bcrypt (coût 12)
    slug.ts            Génération d'URL de boutique
    validation.ts      Schémas Zod partagés
  server/
    auth.ts            Inscription, connexion, mot de passe, limitation de débit
    session-store.ts   Sessions en base (seul le HMAC du jeton est stocké)
    session-cookie.ts  Cookie HttpOnly / Secure / SameSite
    current-user.ts    Gardes serveur (requireUser, requireShopContext)
    audit.ts           Journal des actions sensibles
    monerails/         Client REST Monerails, idempotence, mode MOCK/SANDBOX, webhooks
    repositories/      Accès aux données, toujours filtrés par shopId
drizzle/               Migrations SQL générées, versionnées en Git
scripts/seed.ts        Création du compte administrateur
tests/                 Tests unitaires + intégration (isolation, sessions, hachage)
.github/workflows/     CI : lint, types, build, migrations + seed sur base vierge
```

---

## Modèle de données

Toutes les tables métier portent `shop_id` : c'est la clé de l'isolation entre
commerçants. Les montants sont des **entiers en FCFA** (jamais de flottants).

- `users` — comptes (email unique insensible à la casse, mot de passe haché)
- `sessions` — sessions révocables ; seul le **HMAC** du jeton est stocké
- `shops` — une boutique par compte en V1 (`owner_id` unique, `slug` unique)
- `products` / `product_images` — prix, stock, prix barré, marge
- `media` — photos binaires (JPEG/PNG/WebP), rattachées à une boutique
- `orders` / `order_items` — commande + copie du nom et du prix au moment de l'achat ;
  `submission_token` unique par boutique empêche la double commande au double-clic
- `monerails_transactions` / `monerails_idempotency_keys` / `monerails_webhook_events` —
  suivi Monerails, clés d'idempotence et déduplication des webhooks
- `audit_logs` — traces des actions sensibles

Contraintes garanties par la base, pas seulement par le code :
`price >= 0`, `stock >= 0`, `compareAtPrice > price`, `quantity > 0`,
`total = subtotal + delivery_fee`.

### Règle d'isolation (à respecter dans chaque phase)

1. Toute lecture/écriture métier part du `shopId` de la **session**, jamais d'un
   identifiant fourni par le client.
2. Une ressource appartenant à un autre commerçant renvoie **404**, pas 403
   (ne rien divulguer sur son existence).
3. Chaque phase ajoute un test automatisé qui tente l'accès croisé entre deux
   comptes.

---

## Parcours et routes disponibles

| Route | Accès | Rôle |
| --- | --- | --- |
| `/` | public | Présentation et état réel du projet |
| `/inscription` | public | Création du compte **et** de la boutique |
| `/connexion` | public | Connexion |
| `/dashboard` | session requise | Tableau de bord ; propose de créer la boutique si le compte n'en a pas |
| `/dashboard/produits` | session requise | Liste des produits (photo, prix, stock, visibilité) |
| `/dashboard/produits/nouveau` | session requise | Ajout d'un produit |
| `/dashboard/produits/[id]` | session requise | Modification, marge calculée, suppression |
| `/boutique/[slug]` | public | Vitrine : uniquement les produits actifs de cette boutique |
| `/boutique/[slug]/[produit]` | public | Fiche produit partageable ; 404 si le produit est masqué |
| `/api/media/[id]` | public / propriétaire | Photo de produit (cache long si publique) |
| `/dashboard/commandes` | session requise | Commandes : filtres par statut, recherche, total |
| `/dashboard/commandes/[id]` | session requise | Détail, contact WhatsApp de la cliente, changements de statut, suivi Monerails |
| `/dashboard/commandes/export` | session requise | Export CSV (séparateur `;`, compatible Excel FR) |
| `/boutique/[slug]/merci` | public | Confirmation (numéro de commande + validation Mobile Money si applicable) |
| `/dashboard/reglages` | session requise | Nom, description, WhatsApp, ville et adresse publique |
| `/mot-de-passe` | session requise | Changement de mot de passe (forcé à la première connexion) |
| `/webhooks/monerails` | signé HMAC-SHA256 | Webhook Monerails (anti-rejeu timestamp + déduplication `event_id`) |
| `/api/health` | public | Sonde de santé (base incluse) |

Documentation Monerails : **[`docs/MONERAILS.md`](docs/MONERAILS.md)**.

Les formulaires sont des **Server Actions** : ils fonctionnent **sans JavaScript**
côté navigateur (utile sur un téléphone d'entrée de gamme ou en 3G instable).

## Sécurité

- Mots de passe : bcrypt coût 12, jamais journalisés, jamais renvoyés par l'API.
- Limitation des tentatives de connexion : 8 échecs par email (ou 100 par IP) sur
  15 minutes, **comptés en base** — donc valable même avec plusieurs instances
  serverless, contrairement à un compteur en mémoire.
- Changement de mot de passe : déconnecte tous les autres appareils.
- Messages d'erreur de connexion identiques pour « email inconnu » et « mot de
  passe incorrect » (pas d'énumération de comptes).
- Sessions : jeton aléatoire 256 bits, cookie `HttpOnly` + `Secure` +
  `SameSite=Lax`, expiration en base, révocation possible.
- Validation : toute entrée passe par un schéma Zod **côté serveur**.
- En-têtes de production : CSP, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`, HSTS et refus d'iframe (`X-Frame-Options: DENY`).
- Limitation par IP, **comptée en base** (donc valable sur plusieurs instances) :
  8 connexions échouées / 15 min par email, 100 par IP / 15 min, 10 inscriptions / heure.
- En-têtes de sécurité et limitation de débit sur les routes publiques
  (formulaire de commande) : ajoutés en phase 3.
- Secrets : uniquement par variables d'environnement. `ADMIN_PASSWORD` n'est
  utilisé qu'au moment du seed ; le changement de mot de passe est forcé à la
  première connexion.

---

## Déploiement (Vercel + Neon)

1. **Neon** : créer un projet, récupérer l'URL *pooled* (`...?sslmode=require`).
2. **Vercel** : importer le dépôt GitHub, framework détecté automatiquement.
3. **Variables d'environnement** (Production + Preview) :
   `DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `ADMIN_EMAIL`.
   Ne pas mettre `ADMIN_PASSWORD` en permanence : l'ajouter le temps du seed,
   puis le retirer.
4. **Migrations** : `DATABASE_URL="<url neon>" npm run db:migrate` depuis un
   poste autorisé (ou via une tâche ponctuelle), puis `npm run db:seed`.
5. **Domaine** : `*.vercel.app` pour la V1 ; domaine personnalisé ensuite
   (Cloudflare en DNS).

Guide détaillé, checklist de mise en ligne et dépannage : **[`docs/DEPLOY.md`](docs/DEPLOY.md)**.

### Coûts d'exploitation (ordres de grandeur)

| Service | Palier | Coût |
| --- | --- | --- |
| Neon (Postgres) | Free | 0 € pour démarrer |
| Cloudflare (DNS) | Free | 0 € |
| Vercel | **Pro** obligatoire pour un usage commercial | ≈ 20 $/mois |
| Domaine `.com` | annuel | ≈ 10–12 $/an |

---

## Conventions

- Tout changement de schéma passe par `npm run db:generate` + revue du SQL.
- Avant chaque commit : `npm run verify`.
- Un ticket n'est « terminé » que si : le parcours fonctionne de bout en bout,
  les cas d'erreur sont testés, l'affichage tient sur un écran de 360 px, et
  l'isolation entre deux boutiques est vérifiée.

---

## Règles métier des commandes

- Le stock est décrémenté **atomiquement** (`stock >= quantité` dans le `WHERE`) :
  impossible de vendre à découvert, même avec deux commandes simultanées.
- Un `submission_token` unique par boutique rend la double soumission inoffensive :
  la deuxième requête renvoie la commande déjà créée.
- Numéros séquentiels par boutique et par année (`BOU-2026-000001`), protégés par
  un verrou consultatif Postgres pendant la transaction.
- Transitions de statut contrôlées : `NOUVELLE → CONFIRMEE → EXPEDIEE → LIVREE`,
  avec `ANNULEE` possible avant la livraison. **Une annulation remet le stock.**
  Une commande livrée ou annulée est figée.
- Anti-flood : 40 commandes par IP et par heure, plus un champ piège invisible.
- L'export CSV neutralise les formules Excel en début de cellule.

---

## Statistiques

Toutes les valeurs du tableau de bord sont **calculées à partir des commandes
réelles** de la boutique connectée — aucune valeur de démonstration :

- chiffre d'affaires et nombre de commandes du mois, **hors annulations** ;
- panier moyen, commandes à traiter, produits actifs et ruptures ;
- série des 7 derniers jours (jours sans vente inclus) ;
- meilleures ventes par quantité ;
- **marge estimée** : (prix de vente − prix d'achat) × quantité. Le pourcentage de
  couverture indique la part des articles dont le prix d'achat est renseigné ;
  sans prix d'achat, aucune marge n'est affichée plutôt qu'un chiffre faux.

Changer l'adresse publique d'une boutique est possible, avec un avertissement
explicite : les liens déjà partagés cesseront de fonctionner.
