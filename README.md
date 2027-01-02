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

### Environnement de dév en ligne (Preview)

Toute branche autre que `main` est déployée en Preview, sur la base D1 `salle-d-armes-dev` (`[env.preview]` de `wrangler.toml`). La branche `dev` a une adresse fixe : https://dev.salle-d-arme-dn.pages.dev.

- Migrations : `npm run db:init:dev` (dév) avant de tester, `npm run db:init:prod` au moment de fusionner dans `main`.
- Secrets : les mêmes commandes qu'en production, avec `--env preview`. Mettre un `SESSION_SECRET` différent de la production. Sans `DISCORD_BOT_TOKEN` ni secrets Google, la Preview n'écrit ni sur Discord ni dans l'agenda.
  `npx wrangler pages secret put SESSION_SECRET --project-name salle-d-arme-dn --env preview`
- Discord : ajouter `https://dev.salle-d-arme-dn.pages.dev/api/auth/callback` dans **OAuth2 → Redirects**.
- Le cron et les commandes du bot restent branchés sur la production (une seule URL d'interactions par application Discord).

### 4. Bot Discord (inscriptions et rappels)

1. Portail développeur → l'application → **Bot** → **Reset Token**. Enregistrer le jeton sur Cloudflare depuis le terminal (ne pas le coller dans un chat) :
   `npx wrangler pages secret put DISCORD_BOT_TOKEN --project-name salle-d-arme-dn`
2. **General Information** → copier la **Public Key** → secret `DISCORD_PUBLIC_KEY`.
3. **OAuth2 → URL Generator** : cocher `bot`, puis les permissions *View Channels*, *Send Messages*, *Embed Links*, *Read Message History*. Ouvrir l'URL générée et inviter le bot sur le serveur.
4. Salon des annonces : un admin le choisit sur la page **Administration** du site, section **Bot Discord**. Facultatif : le secret `DISCORD_CHANNEL_ID` (clic droit sur le salon → **Copier l'identifiant du salon**) sert de salon par défaut tant qu'aucun n'est choisi.
5. Redéployer, puis **General Information → Interactions Endpoint URL** : `https://salle-d-arme-dn.pages.dev/api/discord/interactions` → **Save** (Discord vérifie l'adresse).

### 5. Google Agenda de l'association (facultatif)

Le site copie chaque séance dans l'agenda Google de l'asso (création, modification, annulation avec « ANNULÉ — », suppression). Sens unique : une modification faite dans Google est écrasée au prochain changement sur le site.

1. https://console.cloud.google.com → créer un projet « Salle d'Armes » → **API et services → Bibliothèque** → activer **Google Calendar API**.
2. **IAM et administration → Comptes de service → Créer** (nom « salle-d-armes », aucun rôle). Ouvrir le compte → **Clés → Ajouter une clé → JSON** : un fichier se télécharge. Noter l'adresse du compte (`…@….iam.gserviceaccount.com`).
3. Google Agenda → paramètres de l'agenda de l'asso → **Partager avec des personnes** → ajouter l'adresse du compte de service avec **Modifier les événements**. Plus bas, **Intégrer l'agenda** → copier l'**ID de l'agenda**.
4. Secrets (ne rien coller dans un chat) :
```powershell
Get-Content "$HOME\Downloads\<fichier-de-cle>.json" -Raw | npx wrangler pages secret put GOOGLE_SERVICE_ACCOUNT --project-name salle-d-arme-dn
```
```powershell
npx wrangler pages secret put GOOGLE_CALENDAR_ID --project-name salle-d-arme-dn
```
   Supprimer ensuite le fichier JSON téléchargé.
5. Redéployer, puis page **Administration → Google Agenda → Synchroniser maintenant** pour copier les séances existantes.

Tâche quotidienne (publication le mercredi soir avant la séance, rappels de la veille, reprise de l'agenda Google) : le Worker du dossier `cron/` appelle `/api/cron` chaque jour à 17 h UTC. Il partage les secrets `CRON_SECRET` et `DISCORD_BOT_TOKEN` avec le projet Pages.

Les MP du cron (rappels, récapitulatif, demandes d'avis) passent par la file Cloudflare `salle-d-armes-mp` : le site les y dépose, le Worker les envoie par paquets de 10 et relance les échecs (3 fois). Un MP abandonné est noté dans les logs du Worker (tableau de bord Cloudflare → Worker **salle-d-armes-cron**). Créer la file et déployer le Worker **avant** de déployer le site :

```powershell
npx wrangler queues create salle-d-armes-mp
```
```powershell
npx wrangler deploy --config cron/wrangler.toml
```
```powershell
npx wrangler secret put CRON_SECRET --config cron/wrangler.toml
```
```powershell
npx wrangler secret put DISCORD_BOT_TOKEN --config cron/wrangler.toml
```
Si le jeton du bot est régénéré, le remplacer aux deux endroits.

Le premier compte listé dans `ADMIN_IDS` devient administrateur à sa première connexion ; il nomme ensuite les référents depuis la page **Administration**.
