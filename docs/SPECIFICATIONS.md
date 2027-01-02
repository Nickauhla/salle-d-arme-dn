# Spécifications — Site d’entraînement escrime GN

> Copie de l’artefact [Spécifications — Site d’entraînement escrime GN](https://claude.ai/artifact/EnEE2Qr8ih6owgfA3u3a22), à jour au 21/12/2026 (commit cadb235). L’artefact fait foi : après une évolution, mettre à jour les deux.

## Contexte et objectifs

Le site centralise les entraînements d’escrime GN de l’association et la préparation de certains GN. Il remplace les messages épars sur Discord par un planning unique, une base d’exercices et un suivi de progression des membres.

- Un compte = un compte Discord (connexion OAuth Discord, pas de mot de passe).
- Le site est réservé aux membres connectés : rien n’est visible sans connexion.
- Discord reste le lieu des échanges : le site y publie les entraînements et on peut s’y inscrire.

## Rôles et permissions

Les rôles sont gérés sur le site, indépendamment des rôles Discord. Le premier administrateur est défini dans la configuration du déploiement.

| Action | Membre | Référent | Admin |
| --- | --- | --- | --- |
| Voir planning, exercices, GN | Oui | Oui | Oui |
| S’inscrire à un entraînement ou un GN | Oui | Oui | Oui |
| Voir son propre profil et ses niveaux | Oui | Oui | Oui |
| Créer et modifier entraînements, programmes, GN | Non | Oui | Oui |
| Créer et modifier les exercices | Non | Oui | Oui |
| Voir la liste des membres et leurs fiches | Oui | Oui | Oui |
| Attribuer niveaux et maîtrises | Non | Oui, sauf les siens | Oui |
| Gérer les lieux | Non | Oui | Oui |
| Consulter les historiques | Non | Oui | Oui |
| Donner son avis sur une séance suivie, lire son propre fil | Oui | Oui | Oui |
| Lire tous les avis et y répondre | Non | Oui | Oui |
| Nommer ou retirer des référents | Non | Non | Oui |
| Gérer les armes, le salon Discord et Google Agenda | Non | Non | Oui |

Plusieurs entraînements peuvent avoir lieu en parallèle (même créneau, lieux ou groupes différents). Chaque entraînement a un ou plusieurs référents responsables.

## Fonctionnalités

### Planning

Vue mois : un calendrier où le dimanche a une case large, une ligne par séance avec son niveau conseillé. Une couleur par référent (ou par thématique sans référent), légendée sous le calendrier. En tête, l’affiche du prochain entraînement et de ses séances parallèles. Sur téléphone, la liste des jours qui ont des séances remplace le calendrier.

- Champs : date, heure de début et de fin (14 h 30 – 18 h par défaut), lieu, thématique, référent(s), niveau visé (indicatif), GN lié (facultatif), description (facultative, texte mis en forme, indépendante du programme).
- Filtres : thématique, référent, niveau, GN.
- Séances récurrentes : un référent crée une série (jour de la semaine, horaires, lieu, période) ; le site génère les séances, chacune modifiable ou annulable seule. En modifiant une séance, on peut appliquer les changements aux autres séances à venir de la série : seuls les champs modifiés sont repris, jamais la date, le programme ni l’annulation. Un entraînement peut être annulé : il reste visible, barré, et les inscrits sont prévenus sur Discord. Une séance annulée peut ensuite être supprimée définitivement : inscriptions, programme et annonce Discord partent avec elle, le journal en garde la trace.

### Détail d’un entraînement

Un clic sur un entraînement ouvre sa fiche :

1. En-tête : thématique, date, lieu, référents, niveau visé, GN lié, puis la description.
2. Programme : liste ordonnée de blocs (échauffement, exercice, combat libre, débrief), chacun avec une durée et une note du référent. Un bloc peut pointer vers un exercice de la base.
3. Inscrits : liste avec avatar Discord et niveau, bouton « Je viens » / « Je ne viens plus ».
4. Matériel à prévoir (texte libre).
5. Avis : un fil par participant ayant donné son avis (voir Avis sur les entraînements).

### Avis sur les entraînements

- Le soir de la séance, à 21 h (heure de Paris), le bot envoie un message privé à chaque inscrit, sauf les référents de la séance et ceux qui ont décoché « Me demander mon avis » sur leur profil. Pas d’envoi pour une séance annulée.
- Message : « Merci de ta présence à l’entraînement d’aujourd’hui ! », le titre et la date, une invitation à dire ce qui a plu ou manqué, et un bouton « Donner mon avis » qui ouvre un formulaire Discord (2 000 caractères au plus).
- Un avis se donne du jour de la séance jusqu’à 7 jours après, depuis Discord ou la fiche, par un inscrit seulement. Il ouvre un fil propre au membre sur la fiche ; un fil ouvert reste ouvert ensuite.
- Visibilité : le fil n’est lu que par son auteur et les référents (et admins).
- Échanges : les référents répondent sur la fiche ; le membre reçoit la réponse en message privé avec un bouton « Répondre » et peut compléter depuis Discord ou la fiche. Chacun modifie ses propres messages, sur le site.
- Notifications : un avis ou un complément notifie tous les référents ; une réponse notifie le membre (déjà signalée par le message privé, elle ne repart pas dans le récapitulatif). Tout message et toute modification sont journalisés (type « avis »).

### Inscriptions

- Sur le site : bouton sur la fiche et dans le planning.
- Sur Discord : le bot publie l’entraînement avec des boutons (voir Intégration Discord). Les deux restent synchronisés.
- Pas de limite d’inscrits. Le niveau visé est indicatif : tout membre peut s’inscrire.

### Bibliothèque (exercices, jeux, références)

Chaque fiche se compose de blocs dans l’ordre voulu :

- texte mis en forme (titres, listes, tableaux, gras) ;
- image (envoyée sur le site) ;
- vidéo intégrée (YouTube, à partir d’un simple lien).

Une fiche contient au plus 100 blocs. Une ligne « +++ Titre » ouvre une partie repliable, qui peut couvrir plusieurs blocs, et une ligne « +++ » la ferme.

Une fiche est un exercice, un jeu ou une référence, rangés en onglets. Métadonnées : catégories (« Général » et les armes de la page Administration, en cases à cocher), niveau recommandé, durée indicative, nombre de participants, mots-clés. Recherche plein texte et filtres, dont la catégorie. Une fiche montre les entraînements où elle a été utilisée.

Un membre peut proposer une fiche : elle reste invisible des autres jusqu’à sa validation. Référents et admins sont notifiés. Un refus porte un motif obligatoire ; l’auteur est prévenu, corrige et renvoie. Un référent, ou l’auteur d’une proposition, peut supprimer une fiche : ses liens dans les programmes sont retirés et le journal garde la trace.

### Niveaux et maîtrises

Deux échelles combinées : un niveau global de 1 à 5, puis des maîtrises par arme débloquées à partir du niveau 3.

| Niveau global | Ce qu’il valide |
| --- | --- |
| 1 | Compréhension et maîtrise des règles de combat GN, communes à tous les équipements |
| 2 | Sécurité et contrôle : frappes retenues, zones autorisées, gestion de la distance |
| 3 | Combat autonome en mêlée ; débloque les maîtrises d’arme |
| 4 | Confirmé : combat de groupe, formations, peut assister un référent |
| 5 | Expert : peut encadrer un atelier |

Maîtrise par arme (à partir du niveau 3) : Initié, Confirmé, Maître. La liste des armes est configurable par les admins (épée, épée et bouclier, arme d’hast, deux armes, arc, etc.).

Seuls les référents attribuent niveaux et maîtrises. Chaque changement est historisé avec son auteur et un commentaire facultatif ; le membre voit cet historique sur son profil. La page Membres liste tous les membres, avec une recherche par nom, et ouvre leur fiche (niveau, maîtrises, entraînements suivis) ; l’historique d’une fiche n’est montré qu’à l’intéressé et aux référents. Un admin peut modifier son propre niveau et ses maîtrises. Une page Niveaux présente les cinq niveaux (contenu provisoire) ; elle est réservée aux admins pour l’instant.

### Participation aux GN

Une fiche GN contient : nom, dates, lieu, lien vers l’organisation, description, mots-clés (suggestions communes avec la bibliothèque).

- Participants : chaque membre indique son statut (intéressé, inscrit auprès de l’orga, confirmé). Un encart « Confirmer ma présence » invite à passer au statut confirmé.
- Groupes : nom, description, chef facultatif (membre du site ou nom libre). Une personne est dans un seul groupe par GN, et seuls les participants confirmés y entrent. Placement par glisser-déposer ou par menu ; le champ d’ajout propose les membres du site pendant la saisie (avatar, niveau, groupe actuel ou présence non confirmée), et on peut ajouter à la main une personne absente du site. Trois modes choisis par les référents : référents seulement, chacun choisit son groupe (par défaut), tout le monde.
- Entraînements de préparation : un entraînement peut être lié à un GN ; la fiche GN liste ces entraînements, et la fiche entraînement affiche le GN.
- Logistique : covoiturage (je propose N places depuis telle ville / je cherche une place) et matériel à prêter ou à emprunter.

### Lieux

Les lieux enregistrés (nom, adresse, infos pratiques) se gèrent sur la page Administration ; l’adresse est géocodée par OpenStreetMap. Le champ Lieu des entraînements et des GN suggère les lieux enregistrés, puis des adresses (Photon), avec un aperçu du plan. La fiche affiche l’adresse, les infos et un plan OSM. Renommer un lieu met à jour les entraînements et GN qui l’utilisent.

### Notifications

Une cloche dans la barre de menu affiche les 30 dernières notifications et un compteur, rechargé toutes les 60 s. Déclencheurs : nouveau GN (tous les membres), participation à un GN (son créateur), mouvements dans un groupe (son chef et la personne concernée), proposition de fiche à valider (référents et admins), refus d’une proposition (son auteur), avis donné ou complété (référents et admins), réponse à un avis (son auteur). Personne n’est notifié de sa propre action. Les notifications non lues partent une fois en message privé Discord, dans le récapitulatif quotidien.

### Verrou d’édition

Une seule personne modifie à la fois un entraînement, un GN, une fiche de la bibliothèque ou un lieu. Les autres voient « En cours de modification par X ». Le verrou expire après 15 minutes sans saisie ; un enregistrement fait après expiration et reprise par quelqu’un d’autre est refusé.

## Historique des modifications

Toute modification est enregistrée dans un journal unique, en ajout seul : une entrée n’est jamais modifiée ni supprimée.

- Contenu d’une entrée : date et heure, auteur (compte Discord), objet concerné (entraînement, GN, exercice, profil), champ modifié, ancienne valeur, nouvelle valeur, commentaire facultatif.
- Couvre : planning et entraînements (création, modification, annulation, programme), GN (fiche, participations, groupes, covoiturage, matériel), exercices, profils (niveau, maîtrises, rôle).
- Consultation : un onglet « Historique » sur chaque fiche, et une page de journal global filtrable par auteur, type d’objet et période, réservée aux référents. Le journal global montre une page par jour (heure locale), le plus récent d’abord, avec jour précédent / suivant et choix du jour.
- Les inscriptions et désinscriptions sont aussi tracées (pour savoir qui s’est désisté et quand).

## Intégration Discord

Discord sert à deux choses : l’identité des membres et l’inscription depuis le serveur.

- Connexion : OAuth2 Discord. Seuls les membres du serveur de l’association peuvent se connecter (vérification de l’appartenance au serveur à la connexion). Les autres voient une page qui les invite à rejoindre le Discord des Derniers Nés, puis à se reconnecter.
- Profil : pseudo et avatar repris de Discord à chaque connexion ; le site ne stocke rien d’autre que l’identifiant Discord, le pseudo, l’avatar et les données du site (rôle, niveaux).
- Publication : le mercredi soir qui précède un entraînement (18 h en hiver, 19 h en été), ou dès sa création si ce mercredi est passé, le bot poste un message dans le salon des annonces, choisi par un admin sur la page Administration (titre, date, lieu, référents, lien vers la fiche) avec les boutons « Je viens » et « Je ne viens plus ».
- Synchronisation : un clic sur un bouton inscrit le membre sur le site ; le message est mis à jour avec le nombre d’inscrits. Une inscription faite sur le site met aussi le message à jour.
- Modification ou annulation : le message est édité ; une annulation envoie une mention aux inscrits dans le salon.
- Rappel : la veille de chaque entraînement, le bot envoie un message privé à chaque inscrit (tâche planifiée Cloudflare). Récapitulatif : avec la même tâche, chaque membre reçoit en message privé ses notifications non lues du jour. Ces messages passent par une file d’attente : un envoi en échec est relancé jusqu’à trois fois. Suppression : supprimer une séance annulée supprime aussi son annonce. Le bot a un avatar et une bannière aux couleurs du site. Demande d’avis : le soir de chaque séance (voir Avis sur les entraînements). Le bot fonctionne sans serveur permanent : Discord appelle le site à chaque clic ou envoi de formulaire (« interactions » HTTP) ; il ne lit donc pas les messages tapés en privé, d’où le bouton et le formulaire pour les avis.

## Google Agenda

Le site copie chaque séance dans l’agenda Google de l’association, en sens unique : création, modification, annulation (titre préfixé « ANNULÉ — ») et suppression. Une modification faite dans Google est écrasée au prochain changement sur le site. L’accès passe par un compte de service Google ; les séances à pousser sont envoyées par lots par la tâche quotidienne, et un bouton « Synchroniser maintenant » sur la page Administration copie tout l’existant.

Agenda personnel : la fiche d’un entraînement ou d’un GN à venir porte un bouton « Ajouter à mon agenda », qui propose Google Agenda (évènement prérempli) ou un fichier iCal (Apple, Outlook et autres). C’est une copie ponctuelle : une modification ou une annulation faite ensuite sur le site n’y est pas répercutée.

## Direction artistique

Le style doit évoquer le GN sans nuire à la lisibilité : polices d’ambiance pour les titres seulement, texte courant dans une police lisible, contrastes francs, cibles tactiles de 44 px, utilisable sur téléphone. Trois directions ont été comparées dans la maquette ci-dessous (flèches en bas de page ou ← →).

| Direction | Ambiance | Planning | Fiche d’entraînement |
| --- | --- | --- | --- |
| A · Chronique enluminée | Vélin clair, encre, lapis et or | Liste par jour, façon registre | Feuillet latéral |
| B · Veillée d’armes | Sombre, rouge sang et acier | Calendrier semaine avec créneaux parallèles | Fenêtre à onglets (programme, inscrits, historique) |
| C · Blason | Héraldique en aplats (azur, gueules, or, sinople) | Bannières par entraînement, prochain rendez-vous en vedette | Page complète, programme en barres de durée |

Données de la maquette fictives. Maquette : [Directions visuelles — salle d’armes GN](https://claude.ai/artifact/YawZuJ2ZgwnHMzpeGTA3Hp).

**Direction retenue : A · Chronique enluminée, habillée aux couleurs du blason de l’association.** Fond vélin clair et encre ; bandeau marine festonné portant le blason, boutons orange, accents lapis et or. Titres en Cormorant Garamond, texte courant en Alegreya Sans.

## Architecture technique

Tout est hébergé chez Cloudflare, dans l’offre gratuite à l’échelle d’une association.

| Brique | Service | Rôle |
| --- | --- | --- |
| Front | Cloudflare Pages | HTML, CSS et JS simples, sans framework |
| API | Pages Functions (Workers) | Routes REST, contrôle des rôles, écriture du journal |
| Base de données | D1 (SQLite) | Toutes les données du site, images comprises |
| Authentification | OAuth2 Discord + cookie de session signé | Pas de mot de passe stocké |
| Bot | Même Worker, endpoint d’interactions Discord | Boutons d’inscription, publication des messages |
| Tâche quotidienne | Worker séparé (dossier cron/), 17 h UTC | Publication le mercredi, rappels, récapitulatif, Google Agenda |
| Messages privés de la tâche quotidienne | Cloudflare Queues, lue par le Worker de cron/ | Envoi par paquets de 10, relance des échecs |
| Cartes | OpenStreetMap (Nominatim, Photon) | Géocodage, suggestions d’adresses, plans |
| Agenda | Google Calendar API, compte de service | Copie des séances |

- Code source sur GitHub, déploiement automatique sur Cloudflare à chaque push.
- Secrets (jeton du bot, clé OAuth) stockés dans les variables chiffrées de Cloudflare, jamais dans le dépôt.
- Adresse : sous-domaine gratuit \*.pages.dev. Vidéos : seul le lien YouTube est stocké, affiché via youtube-nocookie.com.
- Site installable (PWA) sur téléphone et ordinateur : manifeste, icônes au blason, ouverture en plein écran. Pas de mode hors ligne ni de notifications push.

## Modèle de données

| Table | Champs principaux |
| --- | --- |
| users | id Discord, pseudo, avatar, rôle (membre, référent, admin), niveau global (1 à 5), demandes d’avis acceptées, date de création |
| weapons | id, nom, ordre d’affichage |
| user\_masteries | user, weapon, palier (initié, confirmé, maître) |
| trainings | id (jamais réutilisé), titre, thématique, description, début, fin, lieu et coordonnées, niveau visé, série, GN lié, matériel, annulé, salon et id du message Discord, rappel envoyé, demandes d’avis envoyées, à pousser vers Google Agenda |
| training\_leads | training, user (référents de l’entraînement) |
| program\_items | training, ordre, type de bloc, exercice (facultatif), durée, note |
| registrations | training, user, date |
| feedback | training, membre du fil, auteur du message, texte, date, modifié le |
| exercises | id, type (exercice, jeu, référence), titre, catégories, niveau recommandé, durée, participants, mots-clés, auteur, statut (proposé, validé), motif du dernier refus |
| exercise\_blocks | exercise, ordre, type (texte, image, vidéo), contenu ou URL |
| larps | id, nom, dates, lieu et coordonnées, lien de l’orga, description, mots-clés, mode des groupes, id du message Discord |
| larp\_participants | larp, user, statut (intéressé, inscrit chez l’orga, confirmé) |
| larp\_groups | larp, nom, description, chef (membre ou nom libre) |
| larp\_group\_members | larp, groupe, user ou nom libre (un seul groupe par GN) |
| carpools | larp, conducteur, ville de départ, places |
| carpool\_passengers | carpool, user |
| gear\_offers | larp, user, type (prête, cherche), description |
| places | nom, adresse, infos, coordonnées |
| notifications | user, texte figé, lien, lue le, envoyée sur Discord le |
| edit\_locks | type et id d’objet, user, jeton d’onglet, dernière activité |
| settings | clé, valeur (ex. salon des annonces) |
| audit\_log | date, auteur, type d’objet, id d’objet, champ, avant, après, commentaire |

Table séries (training\_series) : id, thématique, jour de la semaine, heures, lieu, référents, date de début et de fin. Les séances générées pointent vers leur série.

Le niveau et les maîtrises courants sont stockés sur le profil ; leur évolution se lit dans audit\_log.

## Décisions de cadrage

| Sujet | Décision |
| --- | --- |
| Récurrence | Un référent crée une série (jour, heure, lieu) ; le site génère les séances, chacune reste modifiable, seule ou avec les autres séances à venir |
| Capacité | Aucune limite d’inscrits, pas de liste d’attente |
| Historique de son profil | Le membre voit ses changements de niveau avec date, référent et commentaire |
| Définitions des niveaux | Validées (voir Niveaux et maîtrises) |
| Exercices proposés par les membres | Autorisés, visibles après validation par un référent |
| Rappel Discord | Message privé à chaque inscrit la veille de l’entraînement |
| Niveau visé | Indicatif seulement, ne bloque pas l’inscription |
| Adresse du site | Sous-domaine gratuit \*.pages.dev |
| Direction artistique | A · Chronique enluminée |

## Lots de livraison

1. Socle : connexion Discord, rôles, planning, fiche d’entraînement avec programme, journal d’historique.
2. Base d’exercices : fiches texte, image et vidéo, liens depuis les programmes.
3. Inscriptions : sur le site, puis bot Discord avec boutons synchronisés.
4. Niveaux et maîtrises : attribution par les référents, affichage sur les profils et les listes d’inscrits.
5. GN : fiches, participants, entraînements liés, covoiturage et matériel.
6. Lieux : lieux enregistrés, géocodage et plan interactif.

Chaque lot est utilisable seul et déployé avant de commencer le suivant.

## État de la réalisation

Les six lots sont en ligne sur [salle-d-arme-dn.pages.dev](https://salle-d-arme-dn.pages.dev), avec les évolutions listées plus bas. La mise en service du bot Discord, de la tâche quotidienne et de Google Agenda est décrite dans le README du dépôt.

| Lot | État | Commit |
| --- | --- | --- |
| 1 · Socle | En ligne, connexion Discord vérifiée | 80dec0e |
| 2 · Base d’exercices | En ligne | 90476d3 |
| 3 · Inscriptions et bot | En ligne | dbd9fbd |
| 4 · Niveaux et maîtrises | En ligne | df15b0e |
| 5 · GN | En ligne | 31a7340 |
| 6 · Lieux | En ligne | 2fb69e0 |

Évolutions après les lots, de la plus récente à la plus ancienne :

| Commit | Évolution |
| --- | --- |
| 3eed521 | Annonce Discord le mercredi soir qui précède la séance, au lieu de 7 jours avant |
| 9b7aa74 | Parties repliables dans les fiches de la bibliothèque |
| c3e9b9a | Tableaux dans les fiches de la bibliothèque, 100 blocs par fiche |
| 9ef2584 | Description sur les entraînements, indépendante du programme |
| 10efbe5 | Membres du site proposés à l’ajout dans un groupe de GN |
| e8506c5 | Modification appliquée aux autres séances à venir d’une série |
| f06ab33 | Onglet Membres ouvert à tous (recherche, fiches), page Administration |
| 6ae242b | Bouton « Ajouter à mon agenda » (Google, iCal) sur les entraînements et les GN |
| 292c24b | Invitation à rejoindre le Discord pour les non-membres |
| 06bc5f9 | Site installable sur téléphone et ordinateur (PWA) |
| 3b6f115 | Avis sur les entraînements : demande en MP le soir, fil privé membre / référents sur la fiche |
| 537ba0d | Journal global : une page par jour |
| cadb235 | Bibliothèque (exercice, jeu, référence), refus commentés, groupes réservés aux confirmés, page Niveaux, Google Agenda |
| f6aaff6 | Avatar et bannière du bot Discord |
| 9eaf383 | Suppression définitive des séances annulées |
| 26fd6bc | Catégories et suppression des exercices |
| 30d5d26 | Choix du salon des annonces sur la page Membres |
| 2d08b6a | Niveau conseillé sur les pastilles du planning |
| 98fa625 | Verrou d’édition étendu aux exercices et aux lieux |
| 7f4e7b4 | Notifications du site et récapitulatif Discord quotidien |
| 8e99f15 | Groupes sur les fiches des GN |
| 1045ea9 | Verrou d’édition sur les entraînements et les GN |
| 68ab2bf | Suggestions d’adresses, mots-clés des GN |
| 4b880d5 | Planning au mois, habillage aux couleurs du blason |

Écarts assumés par rapport aux spécifications :

- Images stockées dans D1 (découpées en morceaux) au lieu de R2, qui n’est pas activé sur le compte.
- Le bot publie les entraînements le mercredi soir qui précède, et non à leur création, pour éviter qu’une série poste tous ses messages d’un coup.
- Les GN ne sont pas encore publiés sur Discord.

Code source : [github.com/Nickauhla/salle-d-arme-dn](https://github.com/Nickauhla/salle-d-arme-dn).
