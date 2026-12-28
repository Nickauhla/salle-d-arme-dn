# La Salle d'Armes — notes pour Claude

Site des entraînements d'escrime GN de l'association : planning, bibliothèque d'exercices, niveaux, GN, bot Discord.
En ligne sur https://salle-d-arme-dn.pages.dev, déployé à chaque push sur `main` (GitHub `Nickauhla/salle-d-arme-dn`).

- Spécifications : [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md), copie de l'artefact https://claude.ai/artifact/EnEE2Qr8ih6owgfA3u3a22. Après une évolution fonctionnelle, mettre à jour l'artefact **et** la copie (sections concernées, modèle de données, tableau « Évolutions »).
- Mise en service (Discord, Cloudflare, cron, Google Agenda) : [README.md](README.md).

## Stack

Cloudflare Pages + Functions + D1. HTML, CSS et JS sans framework ni build. Seule dépendance : `wrangler` (dev).

| Fichier | Rôle |
| --- | --- |
| `public/app.js` | Tout le front (routage par hash, vues, formulaires) |
| `public/style.css` | Style « Chronique enluminée » aux couleurs du blason (variables dans `:root`) |
| `public/md.js` | Rendu Markdown des fiches |
| `functions/api/[[path]].js` | Toute l'API `/api/*`, bot Discord, `/api/cron` |
| `src/lib.js` | Fonctions pures testées (validation, séries, groupes…) |
| `src/gcal.js` | Google Agenda (compte de service) |
| `src/agenda.js` | « Ajouter à mon agenda » : lien Google et fichier iCal |
| `src/discord.js` | Appels à l'API Discord (site et Worker) |
| `cron/` | Worker séparé : appelle `/api/cron` chaque jour à 17 h UTC, envoie les MP de la file `DM_QUEUE` |
| `migrations/` | Schéma D1, numérotées `NNNN_nom.sql` |
| `test/` | `node --test` |
| `discord-assets/` | Avatar et bannière du bot (`make_icons.py`) |

## Commandes

```powershell
npm test
npm run db:init
npm run dev
```

Connexion locale sans Discord (`DEV_LOGIN=1` dans `.dev.vars`) : `http://localhost:8788/api/auth/dev?as=Nicolas&role=admin` (`member`, `referent`, `admin`). Jamais `DEV_LOGIN` sur Cloudflare.

## Règles du code

- Toute écriture passe par l'API et laisse une trace dans `audit_log` (`auditStmt`), dans la même transaction (`env.DB.batch`).
- Entraînements, GN, fiches de bibliothèque et lieux : modification sous verrou (`takeLock` / `checkLock` / `dropLock`, table `edit_locks`).
- Notifications : `notify` (jamais à l'auteur de l'action) ; le récapitulatif Discord part avec le cron.
- Nouvelle colonne ou table = nouvelle migration, jamais de modification d'une migration existante. SQLite ne modifie pas un `CHECK` : recréer la table (voir `0012`, `0014`).
- Logique pure dans `src/lib.js` avec son test ; l'API reste mince.
- Interface et textes en français, identifiants en anglais. Commits `KEYWORD: résumé` + puces.
- Plusieurs sessions Claude travaillent en parallèle sur ce dépôt (un port de `.claude/launch.json` chacune) : vérifier `git status` avant de se fier à l'historique.
