# Mettre Boutika en ligne

Guide pas à pas : base Postgres (Neon) → déploiement (Vercel) → migrations →
domaine → sauvegardes. Compte environ 30 minutes la première fois.

> **Règle d'or** : aucun secret ne se met dans le dépôt Git. Tout passe par les
> variables d'environnement de Vercel.

---

## 1. Créer la base de données (Neon)

1. Créer un compte sur [neon.tech](https://neon.tech) et un projet (région la plus
   proche : Europe/Frankfurt pour l'Afrique de l'Ouest).
2. Ouvrir **Connection string** et copier l'URL **Pooled connection** :
   ```
   postgresql://user:motdepasse@ep-xxx-pooler.eu-central-1.aws.neon.tech/boutika?sslmode=require
   ```
   ⚠️ Prendre la version **pooled** (avec `-pooler`) : sans elle, l'application
   épuisera rapidement les connexions autorisées.
3. Conserver cette URL : c'est `DATABASE_URL`.

---

## 2. Déployer sur Vercel

1. [vercel.com](https://vercel.com) → **Add New → Project** → importer le dépôt
   GitHub `Boutika`.
2. Framework détecté automatiquement (**Next.js**). Ne rien changer au build.
3. Renseigner les **Environment Variables** (Production **et** Preview) :

| Variable | Valeur | Obligatoire |
| --- | --- | --- |
| `DATABASE_URL` | URL pooled Neon (`?sslmode=require`) | ✅ |
| `SESSION_SECRET` | 48 octets aléatoires (voir commande ci-dessous) | ✅ |
| `APP_URL` | `https://ton-domaine.vercel.app` | ✅ |
| `ADMIN_EMAIL` | email du compte administrateur | recommandé |
| `ADMIN_PASSWORD` | mot de passe temporaire — **à retirer après le seed** | temporaire |

Générer le secret de session (sur ton poste, jamais dans le chat) :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

4. **Deploy**. Le build exécute `next build` ; aucune migration n'est lancée
   automatiquement (volontaire : une migration doit être une décision explicite).

---

## 3. Appliquer les migrations et créer le compte admin

Depuis un poste autorisé à joindre Neon (ou depuis un terminal local) :

```bash
git clone https://github.com/wendmanegdamultiplesservices-dot/Boutika.git
cd Boutika
npm ci

export DATABASE_URL="postgresql://…-pooler…/boutika?sslmode=require"
export SESSION_SECRET="…"

npm run db:migrate     # crée/actualise le schéma
ADMIN_EMAIL="wendmanegdamultiplesservices@gmail.com" \
ADMIN_PASSWORD="un-mot-de-passe-temporaire-fort" \
npm run db:seed        # crée le compte admin (idempotent)
```

Le compte admin doit **changer son mot de passe à la première connexion**
(`must_change_password = true`). Retirer ensuite `ADMIN_PASSWORD` de Vercel.

Vérifier immédiatement :

```bash
curl https://ton-domaine.vercel.app/api/health
# {"status":"ok","database":"up","latencyMs":… }
```

---

## 4. (Optionnel) Charger la démonstration

```bash
DATABASE_URL="…" npm run db:demo
```

Crée **une boutique séparée** (`/boutique/boutique-demo`), un compte démo et trois
produits avec photos. Aucune donnée réelle n'est touchée. Le script est idempotent
et affiche le mot de passe généré.

---

## 5. Domaine personnalisé

1. Acheter le domaine (Cloudflare, Namecheap…).
2. Vercel → **Settings → Domains** → ajouter le domaine, puis créer les
   enregistrements DNS indiqués (A / CNAME).
3. Mettre `APP_URL` à jour avec le domaine final, puis **redéployer** (les liens
   WhatsApp et les métadonnées de partage utilisent `APP_URL`).

---

## 6. Sauvegardes

- **Neon** : les *Point-in-Time Restore* permettent de revenir à un instant
  précis (durée selon le plan). Vérifier que l'option est active.
- **Export manuel** (à faire régulièrement, par exemple le 1er du mois) :

```bash
pg_dump "postgresql://…-pooler…/boutika?sslmode=require" \
  --no-owner --format=custom --file=boutika-$(date +%F).dump
```

Conserver ces fichiers **hors du dépôt Git** (stockage chiffré).

---

## 7. Coûts d'exploitation

| Poste | Palier | Coût |
| --- | --- | --- |
| Neon Postgres | Free (0,5 Go) → Launch | 0 € puis ≈ 19 $/mois si gros volume |
| Vercel | **Pro** (obligatoire pour un usage commercial) | ≈ 20 $/mois |
| Cloudflare (DNS) | Free | 0 € |
| Nom de domaine `.com` | annuel | ≈ 10–12 $/an |

Les photos étant compressées (~100 Ko) et stockées en base, prévoir la croissance
du stockage Neon : au-delà de quelques milliers de produits, migrer les photos
vers Vercel Blob ou Cloudflare R2 (un seul module à modifier :
`src/server/media.ts`).

---

## 8. Checklist de mise en ligne

- [ ] `npm run verify` passe en local (lint + types + tests + build)
- [ ] `DATABASE_URL` pointe vers l'URL **pooled** avec `sslmode=require`
- [ ] `SESSION_SECRET` différent de celui du développement (48 octets)
- [ ] `APP_URL` = URL finale du site
- [ ] `npm run db:migrate` exécuté sur la base de production
- [ ] Compte admin créé, mot de passe changé à la première connexion
- [ ] `ADMIN_PASSWORD` retiré des variables Vercel après le seed
- [ ] `/api/health` répond `{"status":"ok"}`
- [ ] Une commande de test passée sur une vraie boutique, puis supprimée/annulée
- [ ] Sauvegardes Neon activées + première sauvegarde manuelle téléchargée
- [ ] Domaine branché, HTTPS actif, `APP_URL` mis à jour et redéployé

---

## 9. Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| `/api/health` → 503 | `DATABASE_URL` fausse ou base endormie | vérifier l'URL pooled, réveiller Neon |
| `too many connections` | URL non pooled | utiliser l'URL avec `-pooler` |
| `self-signed certificate` / SSL | `sslmode` absent | ajouter `?sslmode=require` |
| Connexion impossible après déploiement | cookie `Secure` exigé en HTTPS | utiliser l'URL `https://` |
| 404 après rafraîchissement | route inconnue | vérifier le chemin (toutes les routes sont réelles, aucune n'est fictive) |
| Table manquante | migrations non appliquées | `npm run db:migrate` |
| `ASSERT: relation "orders" does not exist` | même cause | idem |
