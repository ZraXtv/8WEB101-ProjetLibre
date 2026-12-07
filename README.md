# Auto Quiz — projet libre 8WEB101 (Automne 2026)

Jeu de quiz automobile : reconnaître les marques à leur logo, les modèles
sur photo et les pièces mécaniques, avec classement, statistiques par joueur
et un explorateur 3D (« Anatomie 3D ») d'une Porsche 911 et de son moteur.

Le serveur est [PocketBase](https://pocketbase.io) : un seul programme qui
gère la base de données, les comptes, le stockage des images et sert le
site. La logique du jeu tourne dans PocketBase sous forme de hooks
JavaScript. L'ancienne version (serveur Flask) est conservée dans
[backup/](backup/).

## Lancer le projet

Tout se passe dans le dossier `pocketbase/`. Au premier lancement, la base
est créée et les questions y sont chargées automatiquement : 64 logos et
1000 modèles de voitures (`donnees/modeles.json`, voir « Importer des
modèles » plus bas).

Les questions de modèles portent leurs propres mauvaises réponses (champ
`leurres`) : trois autres modèles **de la même marque**, par exemple Peugeot
106, 206 et 309 pour une Peugeot 205. Le logo de la marque étant visible
sur la photo, des leurres d'une autre marque s'élimineraient d'un coup d'œil.
Si une question en a moins de trois, les autres modèles du quiz complètent.

Les photos viennent de Wikimedia Commons, sous licence libre (CC BY,
CC BY-SA, CC0 ou domaine public) ; l'auteur, la licence et le lien de chaque
photo sont dans `donnees/modeles.json` et s'affichent sous l'image pendant
le jeu. Quand un texte de la photo donnait la réponse (badge « M3 » ou
« GT-R », affichette de vente), il a été flouté, ce que le crédit signale.

```bash
cd pocketbase
cp .env.example .env     # puis renseigner ADMIN_EMAIL et ADMIN_PASSWORD
./demarrer.sh            # Linux / macOS
```

Sous Windows : `powershell -ExecutionPolicy Bypass -File demarrer.ps1`.

Avec Docker (ou Podman), sans rien installer d'autre :

```bash
cd pocketbase
cp .env.example .env
docker compose up --build
```

Puis ouvrir :

- le site : http://127.0.0.1:8090
- le tableau de bord PocketBase : http://127.0.0.1:8090/_/ (compte de `.env`)

Les scripts téléchargent la version de PocketBase indiquée dans
`pocketbase/VERSION`, pour le bon système et le bon processeur, et vérifient
son empreinte SHA-256. Pour changer de version, modifier ce seul fichier.

### Administrateurs

Il y a deux sortes de comptes :

- le **superutilisateur** du tableau de bord PocketBase, créé à partir de
  `.env` à chaque démarrage ;
- les **joueurs**, inscrits depuis le site. Pour donner à un joueur l'accès
  à la page « Admin » du site : tableau de bord → collection `users` → le
  joueur → champ `role` → `admin`. Un joueur ne peut pas se donner ce rôle
  lui-même (règles d'accès de la collection).

## Structure

```
pocketbase/
├── pb_migrations/      structure de la base (collections, règles, limites)
│   ├── 1790000000_structure.js
│   ├── 1790000001_questions_logos.js   chargement des logos
│   ├── 1790000002_regions_et_logos.js  régions des joueurs, mise à jour des logos
│   ├── 1790000003_modeles.js …         épreuve des modèles (jusqu'à 1790000011)
│   ├── 1790000012_entrainement.js      mode entraînement (état, révisions, journal)
│   ├── 1790000003_pieces.js            épreuve des pièces
│   ├── 1790000004_images_pieces.js     indice et explication des pièces
│   ├── 1790000005_photos_pieces.js     photos Wikimedia Commons des pièces
│   └── 1790000006_recadrage_photos.js  photos des pièces recadrées
├── pb_hooks/           logique côté serveur
│   ├── quiz.pb.js          API du jeu (/api/quiz/…)
│   ├── entrainement.pb.js  API du mode entraînement (/api/quiz/entrainement…)
│   ├── securite.pb.js      politique de mots de passe, en-têtes HTTP
│   └── quiz/               modules partagés (regions.js : difficulté par région,
│                           entrainement.js : alternance, niveaux, révisions)
├── pb_public/          le site : pages, CSS, JS, polices, explorateur 3D
├── donnees/            questions de départ et leurs images (non publiques)
├── outils/simplifier.mjs   allègement des modèles 3D (voir pb_public/anatomie/README.md)
├── outils/importer_modeles.py  import des modèles de voitures (Wikidata, Commons)
├── demarrer.sh / demarrer.ps1, Dockerfile, docker-compose.yml
├── .env.example        réglages propres à chaque machine
├── VERSION             version de PocketBase utilisée
└── pb_data/            base de données et fichiers (créé au lancement, ignoré par git)
backup/                 ancienne version Flask, pour référence
```

Les **migrations** sont appliquées automatiquement au démarrage, une seule
fois chacune : une machine neuve obtient exactement la même base. Pour faire
évoluer la structure, la modifier depuis le tableau de bord : PocketBase
écrit alors lui-même une nouvelle migration dans `pb_migrations/`, à
commiter. Ne pas retoucher une migration déjà appliquée.

### Ajouter des questions

Depuis le tableau de bord, collection `questions` : choisir le mode, la
réponse, l'image, la difficulté (1 à 3) et cocher `actif`. Les épreuves
« modèles » et « pièces » s'ouvrent automatiquement dès leur première
question. La page « Admin » du site permet ensuite d'activer, désactiver ou
recalibrer les questions.

### Importer des modèles

Les 50 premiers modèles ont été choisis et vérifiés à la main. Les autres
viennent de `outils/importer_modeles.py`, qui complète `donnees/modeles.json`
jusqu'au nombre voulu :

```bash
cd pocketbase
pip install pillow
python outils/importer_modeles.py --total 1000
```

- les modèles sont ceux de **Wikidata** qui ont une photo, classés par
  notoriété (nombre d'articles Wikipédia qui leur sont consacrés) ; les plus
  connus sont faciles, les moins connus difficiles ;
- la photo est l'image représentative choisie sur Wikidata, hébergée sur
  **Wikimedia Commons** sous licence libre ; son crédit est conservé. Les
  noms de fichiers qui annoncent un arrière, un intérieur ou un moteur sont
  écartés, et l'image est réduite à 640 px de large ;
- les trois leurres sont des modèles de la même marque, de l'époque la plus
  proche ; les variantes d'un même modèle (« Golf » / « Golf GTI ») ne sont
  jamais proposées ensemble ;
- les réponses des API sont gardées dans `outils/.cache/` (ignoré par git).

Une photo inadaptée passée entre les mailles (nom du modèle lisible, mauvais
véhicule) se désactive depuis la page « Admin ».

### L'épreuve des pièces

Ses images sont des photos tirées des articles Wikipédia de chaque pièce
(Wikimedia Commons, licences libres ; auteur et licence affichés après la
réponse). Les premières versions utilisaient des captures du modèle 3D,
trop pauvres pour certaines pièces. Chaque question
« piece » de `donnees/questions.json` porte un champ `anatomie`
(`{ "modele": "moteur", "piece": "crankshaft" }`) qui la relie à sa fiche :
- les mauvaises réponses sont tirées parmi les pièces du **même modèle**
  (pas de « Roue » proposée pour une pièce du moteur) ;
- une fois la réponse donnée, le bouton « Réviser en 3D » ouvre la fiche de
  la pièce dans l'explorateur. Ce lien n'est envoyé qu'avec la correction,
  puisqu'il contient la solution.

Chaque pièce a aussi un `indice` (sa famille : « Synchronisation »,
« Lubrification »…, choisie pour ne jamais reprendre un mot d'une réponse),
affiché avec la question, et une `explication` d'une phrase (à quoi sert la
pièce), envoyée seulement avec la correction. En fin de partie, un
récapitulatif liste les dix questions avec, pour chaque erreur, le lien de
révision.

Pour ajouter une pièce : choisir une photo sous licence libre sur Wikimedia
Commons, la placer dans `donnees/images/pieces/`, ajouter l'entrée dans
`donnees/questions.json` (avec licence, auteur, source, `anatomie`, `indice`
et `explication`), puis la charger dans la base (nouvelle migration, ou
tableau de bord).

## Comment marche une partie

1. Le navigateur demande une partie (`POST /api/quiz/parties`) en précisant
   l'épreuve et la difficulté.
2. Le serveur tire 10 questions au hasard et, pour chacune, fabrique
   4 propositions : la bonne réponse et trois leurres qui commencent si
   possible par la même lettre (Honda, Hyundai, Horch, Hanomag). Les leurres
   viennent des autres questions de l'épreuve, complétées pour les lettres
   rares par une liste de marques qui ne servent que de leurres
   (`LEURRES_SUPPLEMENTAIRES` dans `pb_hooks/quiz/commun.js`). Ces
   propositions sont **figées en base** au moment du tirage.
3. Le navigateur reçoit l'image et les 4 propositions, **mais jamais
   l'indication de la bonne réponse**. L'image passe par une adresse neutre
   (`/api/quiz/parties/<id>/image`) : le nom du fichier, qui contient souvent
   la marque, n'est jamais exposé.
4. À chaque réponse (`POST /api/quiz/parties/<id>/reponse`), le serveur
   compare, calcule les points et n'envoie qu'ensuite la solution.
5. La question suivante n'est envoyée que lorsque le joueur clique sur
   « Question suivante » (`POST /api/quiz/parties/<id>/question`), ce qui
   démarre son chrono. Le temps passé à lire la correction ne compte donc
   pas, et l'image de la question suivante n'est pas accessible avant.

C'est le point de conception le plus important : si le navigateur
connaissait la réponse à l'avance, n'importe qui pourrait la lire dans les
outils de développement et le classement n'aurait aucune valeur. Pour la
même raison, la collection `questions` n'est pas lisible par l'API standard
de PocketBase : seuls les hooks du jeu et le tableau de bord y accèdent.

### Barème

- 100 points par bonne réponse, multipliés par la difficulté (1 à 3) et
  par le coefficient de l'épreuve : ×1 pour les logos, ×1,5 pour les
  modèles, plus durs à reconnaître (`coefficient` dans `pb_hooks/quiz/commun.js`)
- jusqu'à 100 points de bonus selon la rapidité, dégressif sur 20 secondes
- 20 secondes par question : passé ce délai (plus 1,5 s de tolérance pour le
  réseau), la réponse compte comme fausse. Le chrono affiché n'est
  qu'indicatif : le temps compté est mesuré par le serveur.

### Difficulté des logos

Aucun logo ne montre le nom de la marque : il est recadré ou effacé sur
l'image, et les 24 logos qui *sont* le nom écrit (Ford, Fiat, Jeep…) sont
retirés du quiz. La difficulté dépend donc de la notoriété du symbole :

| Niveau | Exemples |
|---|---|
| Facile (20) | Audi, BMW, Mercedes-Benz, Toyota, Volkswagen |
| Moyen (17) | Alfa Romeo, Aston Martin, Lexus, Maserati, Škoda |
| Difficile (27) | Borgward, Horch, Moskvitch, Perodua, Zastava |

### Difficulté selon la région

Chaque joueur peut renseigner sa région à l'inscription ou sur sa page
« Profil ». Son drapeau s'affiche alors dans l'en-tête et devant son
pseudonyme au classement.

La difficulté ci-dessus est une notoriété « moyenne », qui ne vaut pas
partout : une Subaru est banale au Canada et rare en France, une Dacia
l'inverse. Pour un joueur qui a choisi sa région, la difficulté de chaque
logo est recalculée (`pb_hooks/quiz/regions.js`) : marques nationales du
pays d'abord, puis écarts propres au marché (Europe, Amérique, Asie), sinon
la difficulté de base. Elle est figée au lancement de la partie et sert
autant au filtre Facile / Moyen / Difficile qu'au barème.

### Badges

Chaque marque du quiz des logos a son badge, visible sur la page
« Profil » : bronze après 10 logos de cette marque trouvés, argent
après 50, or après 100. Seules les bonnes réponses comptent, pas les
questions rencontrées. Le compte est calculé à partir des réponses
enregistrées (les parties jouées avant l'ajout des badges comptent donc
aussi), et un message s'affiche en pleine partie quand un palier est
franchi. Les logos trouvés en mode entraînement comptent aussi. Les seuils
sont réglés par `PALIERS_BADGES` dans
`pb_hooks/quiz/commun.js`.

Le logo d'une marque n'apparaît sur son badge qu'une fois trouvé au moins
une fois ; avant, seule son initiale est affichée. Sinon la page des
badges servirait d'antisèche pour le quiz des logos.

### Courbe de progression

La page « Profil » trace le score de chaque partie terminée, de la plus
ancienne à la plus récente (300 dernières au plus), avec en pointillés la
moyenne des 5 dernières parties. Toutes les parties ont 10 questions et la
difficulté comme la rapidité sont comptées dans le score ; les modèles
rapportent 1,5 fois plus, donc pour comparer une épreuve avec elle-même,
mieux vaut la choisir seule dans le sélecteur. Un sélecteur affiche
toutes les épreuves ou une seule ; en vue « Tous les modes », chaque
épreuve a sa couleur et sa forme de point (rond, carré, triangle). Le
survol, le toucher ou les flèches du clavier affichent le détail d'une
partie. Le graphique est dessiné en SVG, sans bibliothèque.

## Mode entraînement

Sur l'accueil, le choix « Partie / Entraînement » donne accès à un
entraînement libre (`entrainement.html`), sur toutes les épreuves ou sur une
seule. Il faut être connecté : les questions à revoir sont gardées par
joueur, d'une séance à l'autre.

- **Ni points ni chrono.** Rien n'est enregistré dans les parties : le
  classement, les statistiques et la courbe du profil ne voient pas
  l'entraînement. Seuls les logos trouvés comptent pour les badges.
- **Les épreuves alternent** : un logo, un modèle, une pièce, un logo…
  (une épreuve sans question est sautée).
- **La difficulté s'adapte**, épreuve par épreuve. Le niveau (facile,
  moyen, difficile) monte quand au moins 80 % des 8 dernières réponses
  sont justes, et descend à 50 % ou moins (après au moins 6 réponses au même
  niveau). La première séance commence au niveau facile.
- **Les questions ratées reviennent** (répétition espacée) : 3 questions plus
  tard, puis 6, 12 et 24 à chaque bonne réponse. Après 4 réussites
  d'affilée, la question est apprise ; une erreur remet l'écart à 3. Une
  question à revoir arrivée à échéance passe avant les nouvelles, avec
  l'étiquette « À revoir ». Sinon, une question jamais vue est tirée au
  niveau de l'épreuve.
- Le bouton **Arrêter** affiche le bilan : réponses justes, niveau atteint
  dans chaque épreuve et nombre de questions encore à revoir.

L'écart se compte en questions d'entraînement du joueur, toutes épreuves et
toutes séances confondues. Avec trois épreuves en alternance, 3, 6, 12 et 24
tombent juste sur le tour de l'épreuve de la question. Les réglages
(`ECART_INITIAL`, `SERIE_APPRISE`, seuils de niveau) sont en tête de
`pb_hooks/quiz/entrainement.js`.

## API

Les comptes utilisent l'API standard de PocketBase
(`/api/collections/users/records` pour l'inscription,
`/api/collections/users/auth-with-password` pour la connexion). Le jeton
obtenu est envoyé dans l'en-tête `Authorization`. Le jeu a sa propre API :

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/quiz/moi` | Joueur connecté |
| PATCH | `/api/quiz/moi` | Changer sa région |
| GET | `/api/quiz/regions` | Régions proposées |
| GET | `/api/quiz/modes` | Épreuves et nombre de questions disponibles |
| POST | `/api/quiz/parties` | Lancer une partie |
| POST | `/api/quiz/parties/<id>/question` | Afficher la question en cours et démarrer son chrono |
| GET | `/api/quiz/parties/<id>/image` | Image de la question en cours |
| POST | `/api/quiz/parties/<id>/reponse` | Répondre à la question en cours |
| GET | `/api/quiz/classement?mode=` | Meilleurs scores |
| GET | `/api/quiz/mes-statistiques` | Statistiques personnelles |
| GET | `/api/quiz/ma-progression` | Score de chaque partie terminée, pour la courbe |
| GET | `/api/quiz/mes-badges` | Badges par marque et progression vers le palier suivant |
| GET | `/api/quiz/mes-badges/<id>/logo` | Logo d'un badge (marque déjà trouvée) |
| POST | `/api/quiz/entrainement` | Démarrer une séance d'entraînement (`modes` : `toutes` ou une épreuve) |
| POST | `/api/quiz/entrainement/question` | Question d'entraînement suivante |
| POST | `/api/quiz/entrainement/reponse` | Répondre ; renvoie quand la question reviendra et le niveau |
| GET | `/api/quiz/entrainement/<id>/image` | Image de la question d'entraînement en cours |
| GET | `/api/quiz/entrainement/bilan` | Bilan de la séance |
| GET | `/api/quiz/admin/questions` | Lister les questions (admin) |
| PATCH | `/api/quiz/admin/questions/<id>` | Activer ou recalibrer une question (admin) |
| GET | `/api/quiz/admin/questions/<id>/image` | Vignette d'une question (admin) |
| GET | `/api/quiz/admin/utilisateurs` | Lister les comptes (admin) |

## Sécurité

- Mots de passe hachés par PocketBase (bcrypt), 10 caractères minimum ;
  refus des mots de passe courants, uniquement numériques, ou contenant le
  pseudonyme ou le courriel (`pb_hooks/quiz/comptes.js`).
- Limites de requêtes par adresse IP, sur 15 minutes : 30 connexions,
  10 inscriptions, 60 parties (réglées dans la migration de structure).
- Connexion par jeton en en-tête, jamais par cookie : pas de faille CSRF
  possible.
- Collections du jeu fermées à l'API standard ; un joueur ne peut ni lire
  les réponses, ni modifier une partie, ni se donner le rôle admin.
- Images des questions en fichiers protégés, servies uniquement par le jeu.
- En-têtes : CSP stricte (une CSP à part pour l'explorateur 3D, avec
  l'empreinte de son importmap calculée au démarrage),
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy`.
- Le contenu venant du serveur est inséré dans les pages avec
  `textContent`, ce qui neutralise le XSS stocké.

## Mise en ligne

Le dossier `pocketbase/` se déploie tel quel chez un hébergeur qui fait
tourner PocketBase (PocketHost, Fly.io, un petit serveur VPS avec Docker…),
derrière HTTPS. Mettre alors `PB_HTTP=0.0.0.0:8090` dans `.env`.

Pour héberger les pages sur **GitHub Pages** et PocketBase ailleurs :
publier le contenu de `pocketbase/pb_public/`, renseigner l'adresse du
serveur dans la constante `SERVEUR` en haut de `pb_public/js/main.js`, et
autoriser le site dans `PB_ORIGINS` (par exemple
`https://zraxtv.github.io`). Le serveur PocketBase doit être en HTTPS.

## Anatomie 3D

`pb_public/anatomie/` contient un explorateur 3D (Three.js) d'une Porsche
911 et de son moteur : vue éclatée, visite guidée au défilement, fiche par
composant. Accessible depuis le menu « Anatomie 3D ». Son code est basé sur
[focus-parts-explorer](https://github.com/Gigadad11/focus-parts-explorer)
de Gigadad11 (licence MIT). Détails, performances et crédits des modèles
dans [pb_public/anatomie/README.md](pocketbase/pb_public/anatomie/README.md).

## Images et licences

Toutes les images de logos viennent de **Wikimedia Commons**, sous licence
libre (domaine public ou Creative Commons). L'auteur, la licence et le lien
vers la page d'origine sont enregistrés avec chaque question et **affichés
dans le jeu après chaque réponse** : pas avant, car le nom de l'auteur est
souvent celui de la marque.

La méthode de sélection (Wikidata, contrôle visuel, recadrage automatique
pour retirer le nom de la marque) est décrite dans
[backup/README.md](backup/README.md) ; les scripts Python correspondants
sont dans `backup/backend/` et restent utilisables pour préparer de
nouvelles images.

Les logos restent des marques déposées. Leur usage ici est pédagogique et
non commercial, sans lien ni approbation des constructeurs.
