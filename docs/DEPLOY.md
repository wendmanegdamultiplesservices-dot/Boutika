# Mettre Boutika en ligne (Neon + Vercel)

Guide pas à pas, dans l'ordre. Compte 20 à 30 minutes la première fois.
Aucun secret ne se met dans le dépôt Git : tout passe par les variables
d'environnement de Vercel.

---

## ⚠️ Point de vigilance n°1 : la branche déployée

Le code complet de la V1 est sur la branche **`arena/b7839abf-boutika`**.
La branche `main` du dépôt ne contient encore que le `README.md`.

Or Vercel déploie par défaut la branche **`main`** : si tu importes le dépôt sans
rien changer, tu obtiendras une page vide. Deux solutions :

| Solution | Quand l'utiliser |
| --- | --- |
| **A. Régler la branche de production** sur `arena/b7839abf-boutika` (Vercel → Settings → Git → *Production Branch*) | immédiat, aucun risque |
| **B. Fusionner la branche dans `main`** (pull request puis merge) | recommandé ensuite, pour un dépôt propre |

La solution A suffit pour démarrer ; la B peut être faite plus tard.

---

## Étape 1 — Créer la base Postgres sur Neon

1. Aller sur [neon.tech](https://neon.tech) → **Sign up** (connexion GitHub possible, c'est le plus rapide).
2. **Create project** :
   - *Project name* : `boutika`
   - *Postgres version* : laisser la version proposée (17)
   - *Region* : **AWS eu-central-1 (Francfort)** — le plus proche du Burkina Faso
3. Neon crée la base et la branche `main`. Ouvrir **Connect** (ou *Connection string*)
   et choisir l'onglet **Pooled connection** :

   ```
   postgresql://neondb_owner:MOTDEPASSE@ep-xxx-12345678-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```

   ⚠️ **Prends bien la version « Pooled »** : l'adresse contient `-pooler`.
   Sans elle, chaque instance Vercel ouvrirait ses propres connexions et tu
   atteindrais vite la limite de Neon (`too many connections`).

4. Copier cette URL dans un endroit sûr : c'est `DATABASE_URL`.

> Neon gratuit : 0,5 Go de stockage, mise en veille après 5 min d'inactivité
> (le premier appel suivant prend ~1 s, c'est normal).

---

## Étape 2 — Créer le projet sur Vercel

1. Aller sur [vercel.com](https://vercel.com) → **Sign up** → *Continue with GitHub*.
2. **Add New… → Project → Import Git Repository** → autoriser l'accès au dépôt
   `wendmanegdamultiplesservices-dot/Boutika`.
3. Sur l'écran de configuration :
   - *Framework Preset* : **Next.js** (détecté)
   - *Root Directory* : `./`
   - *Build Command* : laisser `next build`
   - *Node.js Version* : **22.x**
4. **Ne clique pas encore sur Deploy** : ouvre **Environment Variables** et ajoute
   les trois variables ci-dessous (cases *Production* **et** *Preview* cochées).

### Les variables à créer

| Nom | Valeur | Remarque |
| --- | --- | --- |
| `DATABASE_URL` | l'URL **pooled** de l'étape 1 | doit finir par `?sslmode=require` |
| `SESSION_SECRET` | 48 octets aléatoires | voir commande ci-dessous |
| `APP_URL` | `https://boutika.vercel.app` (ou ton domaine) | sert aux liens WhatsApp et au partage |
| `ADMIN_EMAIL` | `wendmanegdamultiplesservices@gmail.com` | optionnel, c'est la valeur par défaut |
| `MONERAILS_MODE` | `mock`, `sandbox` ou `live` | `mock` pour tester sans clé |
| `MONERAILS_API_KEY` | `mr_test_…` ou `mr_live_…` | requis en mode `sandbox` / `live` |
| `MONERAILS_WEBHOOK_SECRET` | `whsec_…` | pour vérifier `POST /webhooks/monerails` |

Générer un secret solide, sur ton ordinateur (pas dans le chat) :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Copier le résultat dans `SESSION_SECRET`. Il doit faire **au moins 32 caractères**,
sinon l'application refuse de démarrer (c'est voulu : un secret faible annulerait
la protection des sessions).

5. Cliquer **Deploy**. Le build prend 1 à 2 minutes.

---

## Étape 3 — Créer les tables et le compte admin

Le déploiement ne crée **pas** les tables automatiquement : une migration doit
rester une décision explicite. Deux façons de faire, choisis la plus simple pour toi.

### Option A — Depuis l'éditeur SQL de Neon (sans rien installer)

1. Neon → **SQL Editor**.
2. Ouvrir le fichier `drizzle/0000_init.sql` du dépôt (bouton *Raw* sur GitHub,
   puis copier tout le contenu) → coller dans l'éditeur → **Run**.
3. Faire la même chose avec `drizzle/0001_orders_submission_token.sql` puis
   `drizzle/0002_monerails_integration.sql`.
4. Neon → **Tables** : tu dois voir 12 tables (`users`, `sessions`, `shops`,
   `media`, `products`, `product_images`, `orders`, `order_items`, `audit_logs`,
   `monerails_idempotency_keys`, `monerails_webhook_events`, `monerails_transactions`).

### Option B — Depuis un terminal (recommandé si tu es à l'aise)

```bash
git clone https://github.com/wendmanegdamultiplesservices-dot/Boutika.git
cd Boutika
git checkout arena/b7839abf-boutika
npm ci

export DATABASE_URL="postgresql://…-pooler…?sslmode=require"
export SESSION_SECRET="le-même-secret-que-dans-Vercel"

npm run db:migrate     # crée/actualise le schéma
```

### Créer le compte administrateur (obligatoire, une fois)

```bash
ADMIN_EMAIL="wendmanegdamultiplesservices@gmail.com" \
ADMIN_PASSWORD="un-mot-de-passe-temporaire-fort" \
npm run db:seed
```

Le script est idempotent (on peut le relancer). Le compte est créé avec
`must_change_password = true` : **le premier login impose de choisir un nouveau
mot de passe**, ce qui neutralise le mot de passe temporaire.

Ne remets jamais `ADMIN_PASSWORD` dans les variables Vercel : ce n'est pas une
variable d'exécution, seulement celle du script de seed.

### Charger la démonstration (facultatif)

```bash
DATABASE_URL="…" npm run db:demo
```

Crée une boutique **séparée** (`/boutique/boutique-demo`) avec 3 produits et leurs
photos. Le script affiche le mot de passe du compte démo. Aucune donnée réelle
n'est touchée.

---

## Étape 4 — Vérifier que tout fonctionne

```bash
# 1. La base répond
curl https://TON-PROJET.vercel.app/api/health
# {"status":"ok","database":"up","latencyMs":…}

# 2. L'accueil et la connexion répondent
curl -o /dev/null -w "%{http_code}\n" https://TON-PROJET.vercel.app/
curl -o /dev/null -w "%{http_code}\n" https://TON-PROJET.vercel.app/connexion

# 3. Une vraie boutique s'affiche (si tu as lancé la démo)
curl -o /dev/null -w "%{http_code}\n" https://TON-PROJET.vercel.app/boutique/boutique-demo
```

Puis, dans le navigateur :

1. Se connecter avec l'admin → le changement de mot de passe est imposé.
2. Créer la boutique, ajouter un produit avec une photo.
3. Ouvrir `/boutique/<slug>` en **navigation privée** (visiteur non connecté).
4. Passer une commande de test → elle doit apparaître dans `/dashboard/commandes`.
5. L'annuler → le stock doit revenir à sa valeur d'origine.

---

## Étape 5 — Domaine personnalisé (plus tard)

1. Acheter le domaine (Cloudflare Registrar, Namecheap…).
2. Vercel → **Settings → Domains → Add** → saisir le domaine.
3. Créer les enregistrements DNS indiqués (A ou CNAME).
4. **Mettre `APP_URL` à jour** avec le domaine final, puis **redéployer**
   (Deployments → ⋯ → Redeploy). Sinon les liens de partage WhatsApp continueront
   de pointer vers l'ancienne adresse `*.vercel.app`.

---

## Sauvegardes

- **Neon** : *Branches* → la branche `main` bénéficie de la restauration
  point-in-time (durée selon le plan). Vérifier que l'option est active.
- **Export manuel** (à faire une fois par mois) :

```bash
pg_dump "postgresql://…-pooler…?sslmode=require" \
  --no-owner --format=custom --file=boutika-$(date +%F).dump
```

Conserver ces fichiers **hors du dépôt Git**, dans un stockage chiffré.

---

## Coûts d'exploitation

| Poste | Palier | Coût |
| --- | --- | --- |
| Neon Postgres | Free (0,5 Go) → Launch | 0 € puis ≈ 19 $/mois si gros volume |
| Vercel | **Pro** (obligatoire pour un usage commercial) | ≈ 20 $/mois |
| Cloudflare (DNS) | Free | 0 € |
| Nom de domaine `.com` | annuel | ≈ 10–12 $/an |

Les photos sont compressées (~100 Ko) et stockées en base : au-delà de quelques
milliers de produits, prévoir de migrer vers Vercel Blob ou Cloudflare R2 — un
seul module à modifier, `src/server/media.ts`.

---

## Checklist finale

- [ ] `npm run verify` passe en local (lint + types + tests + build)
- [ ] Branche de production Vercel = `arena/b7839abf-boutika` (ou `main` après fusion)
- [ ] `DATABASE_URL` = URL **pooled**, avec `?sslmode=require`
- [ ] `SESSION_SECRET` ≥ 32 caractères, **différent** de celui du développement
- [ ] `APP_URL` = URL réelle du site
- [ ] Tables créées (9 tables visibles dans Neon)
- [ ] Compte admin créé, mot de passe changé à la première connexion
- [ ] `/api/health` renvoie `{"status":"ok"}`
- [ ] Commande de test passée puis annulée (stock revenu)
- [ ] Sauvegardes Neon activées + première sauvegarde manuelle téléchargée
- [ ] Domaine branché, HTTPS actif, `APP_URL` mis à jour et redéploiement fait

---

## Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| Page blanche / 404 partout après déploiement | Vercel déploie `main`, qui ne contient que le README | régler la *Production Branch* (voir l'avertissement en haut) |
| Build échoue : `Configuration d'environnement invalide` | variable manquante ou `SESSION_SECRET` < 32 caractères | compléter les variables puis relancer |
| `/api/health` → 503 | `DATABASE_URL` fausse, ou base endormie | vérifier l'URL pooled, rouvrir Neon |
| `too many connections` | URL non pooled | utiliser l'adresse avec `-pooler` |
| `self-signed certificate` / erreur SSL | `sslmode` absent | ajouter `?sslmode=require` |
| Connexion impossible une fois en ligne | cookies `Secure` exigés en HTTPS | toujours utiliser `https://`, jamais l'IP |
| `relation "orders" does not exist` | migrations non appliquées | étape 3 (éditeur SQL ou `db:migrate`) |
| Première requête lente (~1 s) | réveil de Neon après mise en veille | normal sur le plan gratuit |
| Le changement de domaine casse les liens WhatsApp | `APP_URL` non mis à jour | mettre à jour puis redéployer |
