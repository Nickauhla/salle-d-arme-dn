# La Salle d'Armes

Site des entraînements d'escrime GN : planning, séries, fiches d'entraînement, rôles, historique.
Cloudflare Pages + Functions + D1, HTML/CSS/JS sans framework. Spécifications : https://claude.ai/artifact/EnEE2Qr8ih6owgfA3u3a22

| Dossier | Contenu |
| --- | --- |
| `public/` | Front (`index.html`, `style.css`, `app.js`) |
| `functions/api/[[path]].js` | API `/api/*` |
| `src/lib.js` | Fonctions pures (session, validation, séries) |
| `migrations/` | Schéma D1 |
| `test/` | `npm test` |

## Développement local

```powershell
npm install
npm run db:init
npm run dev
```

Le fichier `.dev.vars` (non versionné) contient `SESSION_SECRET` et `DEV_LOGIN=1`.
Avec `DEV_LOGIN=1`, on se connecte sans Discord, sur localhost uniquement :
`http://localhost:8788/api/auth/dev?as=Nicolas&role=admin` (rôles : `member`, `referent`, `admin`).

## Mise en ligne (une seule fois)

### 1. Application Discord

1. Ouvrir https://discord.com/developers/applications → **New Application** → nom « La Salle d'Armes ».
2. Onglet **OAuth2** : noter le **Client ID**. Cliquer **Reset Secret** et garder le **Client Secret** de côté (ne jamais le coller dans un chat).
3. Toujours dans **OAuth2 → Redirects**, ajouter `https://salle-d-arme-dn.pages.dev/api/auth/callback` (adapter si le nom du projet Pages diffère).
4. Dans Discord : **Paramètres → Avancés → Mode développeur** activé. Clic droit sur le serveur de l'association → **Copier l'identifiant du serveur** (= `DISCORD_GUILD_ID`). Clic droit sur ton propre nom → **Copier l'identifiant** (= `ADMIN_IDS`).

### 2. Cloudflare

```powershell
npx wrangler login
npx wrangler d1 create salle-d-armes
```
Copier le `database_id` affiché dans `wrangler.toml`, puis :

```powershell
npm run db:init:prod
```

Projet Pages : tableau de bord Cloudflare → **Workers et Pages** → **Créer** → **Pages** → **Importer un dépôt Git** → `salle-d-arme-dn`, branche `main`, aucun préréglage, commande de build vide, répertoire de sortie `public`. La base D1 est liée par `wrangler.toml`.

Secrets : chaque commande demande la valeur dans le terminal.

```powershell
npx wrangler pages secret put DISCORD_CLIENT_ID --project-name salle-d-arme-dn
npx wrangler pages secret put DISCORD_CLIENT_SECRET --project-name salle-d-arme-dn
npx wrangler pages secret put DISCORD_GUILD_ID --project-name salle-d-arme-dn
npx wrangler pages secret put ADMIN_IDS --project-name salle-d-arme-dn
npx wrangler pages secret put SESSION_SECRET --project-name salle-d-arme-dn
```
Pour `SESSION_SECRET`, une longue valeur aléatoire, par exemple générée avec :
```powershell
-join ((1..48) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
```
Ne jamais définir `DEV_LOGIN` sur Cloudflare.

### 3. Déployer

Chaque push sur `main` déploie le site sur https://salle-d-arme-dn.pages.dev. Après un changement de secret, il faut un nouveau déploiement (push, ou **Réessayer le déploiement** dans le tableau de bord).

### 4. Bot Discord (inscriptions et rappels)

1. Portail développeur → l'application → **Bot** → **Reset Token**. Enregistrer le jeton sur Cloudflare depuis le terminal (ne pas le coller dans un chat) :
   `npx wrangler pages secret put DISCORD_BOT_TOKEN --project-name salle-d-arme-dn`
2. **General Information** → copier la **Public Key** → secret `DISCORD_PUBLIC_KEY`.
3. **OAuth2 → URL Generator** : cocher `bot`, puis les permissions *View Channels*, *Send Messages*, *Embed Links*, *Read Message History*. Ouvrir l'URL générée et inviter le bot sur le serveur.
4. Salon des annonces : un admin le choisit sur la page **Membres** du site, section **Bot Discord**. Facultatif : le secret `DISCORD_CHANNEL_ID` (clic droit sur le salon → **Copier l'identifiant du salon**) sert de salon par défaut tant qu'aucun n'est choisi.
5. Redéployer, puis **General Information → Interactions Endpoint URL** : `https://salle-d-arme-dn.pages.dev/api/discord/interactions` → **Save** (Discord vérifie l'adresse).

Tâche quotidienne (publication à 7 jours, rappels de la veille) : le Worker du dossier `cron/` appelle `/api/cron` chaque jour à 17 h UTC. Il partage le secret `CRON_SECRET` avec le projet Pages.

```powershell
npx wrangler deploy --config cron/wrangler.toml
npx wrangler secret put CRON_SECRET --config cron/wrangler.toml
```

Le premier compte listé dans `ADMIN_IDS` devient administrateur à sa première connexion ; il nomme ensuite les référents depuis la page **Membres**.
