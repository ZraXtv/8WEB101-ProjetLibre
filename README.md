# Auto Quiz — projet libre 8WEB101 (Automne 2026)

Jeu de quiz automobile : reconnaître les marques à leur logo, les modèles
sur photo et les pièces mécaniques, et apprendre le vocabulaire automobile
(épreuve « Terminologie », sans points), avec classement, statistiques par joueur
et un explorateur 3D (« Anatomie 3D ») d'une Porsche 911 et de son moteur.

Le serveur est [PocketBase](https://pocketbase.io) : un seul programme qui
gère la base de données, les comptes, le stockage des images et sert le
site. La logique du jeu tourne dans PocketBase sous forme de hooks
JavaScript. L'ancienne version (serveur Flask) est conservée dans
[backup/](backup/).

**Version en ligne : <https://projet.pellev.fr>** (voir
[Mise en ligne](#mise-en-ligne)).

| | |
|---|---|
| ![Accueil : choix Partie classée ou Entraînement, difficulté, épreuves](docs/captures/accueil.jpg) | ![Une question de logos : quatre propositions et le chrono](docs/captures/question.jpg) |
| ![Le Zoom : l'image recule pendant que les points baissent](docs/captures/zoom.jpg) | ![Le profil en mode sombre : statistiques et courbe de progression](docs/captures/profil.jpg) |

## En bref

- **Cinq épreuves** : les logos des marques, les modèles sur photo (près
  de 1 000), les pièces mécaniques, le [Zoom](#lépreuve-zoom) (l'image se
  dévoile peu à peu, répondre tôt rapporte plus) et la
  [Terminologie](#lépreuve-terminologie) (vocabulaire, sans points).
- **Partie classée ou entraînement** : en partie, des points, un chrono et un
  bonus de rapidité ([barème](#barème)) ; en [entraînement](#mode-entraînement),
  ni points ni chrono, et les questions ratées reviennent jusqu'à ce qu'on
  les sache.
- **Difficulté au choix** (Facile, Moyen, Difficile ou les trois), une
  difficulté [Impossible](#difficulté-impossible), et des logos plus ou moins
  difficiles [selon la région du joueur](#difficulté-selon-la-région).
- **[Classement](#classement)** par épreuve, avec sa propre place même hors du top 50.
- **[Profil](#page-profil)** : statistiques, [courbe de progression](#courbe-de-progression),
  [badges](#badges) par marque (bronze, argent, or), région et
  [compte](#mon-compte) (pseudonyme, mot de passe, suppression).
- **[Anatomie 3D](#anatomie-3d)** : une Porsche 911 et son moteur à explorer ; après
  une question de pièce, « Réviser en 3D » montre la pièce dans le moteur.
- **[Fiche de la marque](#fiche-des-marques)** après chaque logo (année, pays, sens du sigle).
- **Confort** : mode sombre, [sons](#sons) qu'on peut couper, site utilisable
  au téléphone, au clavier et au lecteur d'écran ([accessibilité](#accessibilité)).
- **Sûr** : rien ne donne la réponse avant d'avoir répondu, temps mesuré
  par le serveur, limites contre les abus ([sécurité](#sécurité)).

## Technologies

| Rôle | Outil |
|---|---|
| Serveur, base de données, comptes | [PocketBase](https://pocketbase.io) 0.40.5 (hooks JavaScript dans `pb_hooks/`) |
| Pages | HTML, CSS et JavaScript **sans framework** ; police Archivo |
| Courbe de progression | SVG dessiné à la main, sans bibliothèque |
| Sons | Web Audio (sons synthétisés dans le navigateur) |
| Anatomie 3D | [three.js](https://threejs.org), avec Draco, Meshopt et three-mesh-bvh |
| Préparation des images | Python et Pillow (`pocketbase/outils/`) |
| Tests | `node --test` (tests de l'API), axe-core (accessibilité) |
| Mise en ligne | Docker derrière un proxy HTTPS (Caddy) |

## Équipe

Projet libre du cours 8WEB101 *Technologies Web* (UQAC, automne 2026),
réalisé en binôme par **ZraXtv** et **Senku40k8**.

## Sommaire

- [En bref](#en-bref)
- [Technologies](#technologies)
- [Équipe](#équipe)
- [Lancer le projet](#lancer-le-projet)
  - [Administrateurs](#administrateurs)
- [Structure](#structure)
  - [Ajouter des questions](#ajouter-des-questions)
  - [Importer des modèles](#importer-des-modèles)
  - [L'épreuve des pièces](#lépreuve-des-pièces)
  - [L'épreuve Zoom](#lépreuve-zoom)
  - [Tests automatisés](#tests-automatisés)
  - [L'épreuve Terminologie](#lépreuve-terminologie)
  - [Sons](#sons)
  - [Fiche des marques](#fiche-des-marques)
- [Comment marche une partie](#comment-marche-une-partie)
  - [Classement](#classement)
  - [Barème](#barème)
  - [Difficulté des logos](#difficulté-des-logos)
  - [Difficulté selon la région](#difficulté-selon-la-région)
  - [Difficulté Impossible](#difficulté-impossible)
  - [Badges](#badges)
  - [Page Profil](#page-profil)
  - [Courbe de progression](#courbe-de-progression)
  - [Mon compte](#mon-compte)
- [Mode entraînement](#mode-entraînement)
- [API](#api)
- [Accessibilité](#accessibilité)
- [Sécurité](#sécurité)
  - [Réglages de sécurité pour la mise en ligne (`.env`)](#réglages-de-sécurité-pour-la-mise-en-ligne-env)
  - [Bilan de sécurité (décembre 2026)](#bilan-de-sécurité-décembre-2026)
- [Mise en ligne](#mise-en-ligne)
  - [La version en ligne : projet.pellev.fr](#la-version-en-ligne--projetpellevfr)
- [Anatomie 3D](#anatomie-3d)
- [Images et licences](#images-et-licences)
  - [Crédits des sons](#crédits-des-sons)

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

Le bruit de turbo (`pb_public/assets/sons/turbo.mp3`) est un extrait de
[*Peugeot 406 Turbo (turbocharged, HKS blow-off valve) - engine and exhaust
sound*](https://commons.wikimedia.org/wiki/File:Peugeot_406_Turbo_(turbocharged,_HKS_blow-off_valve)_-_engine_and_exhaust_sound_(YouTube_kx0Tvu4_K04).opus),
par nick7100 (YouTube), sous licence CC BY 3.0 : 2,7 s, ramenées en mono
et au même volume que les autres sons.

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

La page « Admin » du site a deux onglets :

- **Questions** : recherche (sans tenir compte des accents), filtres par
  épreuve, statut (actives, inactives, à recalibrer) et difficulté, tri en
  cliquant sur les en-têtes, pagination par 50. Pour chaque question, le
  nombre de fois où elle a été posée et son taux de réussite ; une pastille
  signale celles qui semblent mal calibrées (réussies à 85 % ou plus mais
  pas en Facile, à 25 % ou moins mais pas en Difficile, dès 5 réponses).
  Avec le statut « À recalibrer », un bouton les passe toutes, après
  confirmation, à la difficulté suggérée : Facile pour les premières,
  Difficile pour les secondes. Cases à cocher et actions
  groupées : activer, désactiver, changer la difficulté de toute la
  sélection, éventuellement sur tout le filtre.
- **Joueurs** (`admin.html#joueurs`) : les comptes avec leur région, leur
  rôle, leur nombre de parties, leur meilleur score et leur dernière
  partie, avec recherche et tri. Lecture seule : les rôles se changent dans
  le tableau de bord.

## Structure

```
pocketbase/
├── pb_migrations/      structure de la base (collections, règles, limites)
│   ├── 1790000000_structure.js
│   ├── 1790000001_questions_logos.js   chargement des logos
│   ├── 1790000002_regions_et_logos.js  régions des joueurs, mise à jour des logos
│   ├── 1790000003_modeles.js …         épreuve des modèles (jusqu'à 1790000011)
│   ├── 1790000014_entrainement.js      mode entraînement (état, révisions, journal)
│   ├── 1790000003_pieces.js            épreuve des pièces
│   ├── 1790000004_images_pieces.js     indice et explication des pièces
│   ├── 1790000005_photos_pieces.js     photos Wikimedia Commons des pièces
│   ├── 1790000006_recadrage_photos.js  photos des pièces recadrées
│   ├── 1790000012_infos_logos.js       fiche des marques (fondation, pays, sigle)
│   ├── 1790000013_terminologie.js      épreuve Terminologie
│   ├── …                               entraînement, Impossible, terminologie, limites
│   └── 1790000022_zoom.js              épreuve Zoom
├── pb_hooks/           logique côté serveur
│   ├── quiz.pb.js          API du jeu (/api/quiz/…)
│   ├── entrainement.pb.js  API du mode entraînement (/api/quiz/entrainement…)
│   ├── securite.pb.js      politique de mots de passe, en-têtes HTTP
│   ├── nettoyage.pb.js     suppression des parties abandonnées
│   └── quiz/               modules partagés (regions.js : difficulté par région,
│                           entrainement.js : alternance, niveaux, révisions,
│                           zoom.js : épreuve Zoom)
├── pb_public/          le site : pages, CSS, JS, polices, explorateur 3D
├── donnees/            questions de départ et leurs images (non publiques)
├── outils/simplifier.mjs   allègement des modèles 3D (voir pb_public/anatomie/README.md)
├── outils/importer_modeles.py  import des modèles de voitures (Wikidata, Commons)
├── outils/decouper_zoom.py     gros plans de l'épreuve Zoom
├── tests/              tests automatisés (node --test "tests/*.test.mjs")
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

### L'épreuve Zoom

L'image commence par un **gros plan** sur un détail (le cheval de Ferrari,
le moyeu d'une jante, la calandre d'une voiture), puis la vue **recule en
continu** pendant 20 secondes jusqu'à l'image entière. Une bonne réponse
rapporte **400 points tout au début**, puis de moins en moins jusqu'à 100 :
il faut choisir entre répondre tôt et attendre de mieux voir.

- Les questions mélangent logos, pièces et modèles faciles (381 images),
  à tour de rôle ; les mauvaises réponses viennent de la même épreuve.
- `outils/sources_hd.py` récupère sur Wikimedia Commons une version en
  haute définition de chaque image (1280 px ; rendu des SVG pour les logos,
  recadré comme le logo du jeu par comparaison d'images), gardée hors du
  dépôt dans `outils/.cache/`. Les photos floutées à la main (badge qui
  donnait la réponse) gardent l'image du jeu.
- `outils/decouper_zoom.py` en tire, dans `donnees/images/zoom/<épreuve>/`,
  trois gros plans emboîtés centrés sur la zone la plus riche en détails, et
  `cadres.json`, la position de chaque cadrage. Le départ montre 30 % de
  l'image (plus si l'image est petite, pour rester net) ; les niveaux
  s'espacent régulièrement jusqu'à l'image entière. Une image trop petite
  pour un vrai zoom n'est pas jouable en Zoom.
- Anti-triche : le serveur ne sert chaque image (gros plans, puis image
  entière) qu'au début de son palier de 5 secondes (403 avant), et calcule
  les points à partir du temps qu'il a mesuré lui-même.
- Recul continu : la vue remplit tout le cadre, quelles que soient ses
  proportions (ordinateur ou mobile). La page calcule à chaque image la
  partie de l'image entière à montrer, toujours comprise dans le gros plan
  reçu : pas de vide, pas de saut d'une image à la suivante. Sans mouvement
  si le système demande de réduire les animations.
- Tests : `tests/zoom.test.mjs`.

### Tests automatisés

Avec le lanceur intégré à Node (rien à installer), contre un serveur lancé :

```
cd pocketbase
node --test "tests/*.test.mjs"
```

`TEST_URL` (par défaut `http://127.0.0.1:8090`) et `TEST_DB` (par défaut
`pb_data/data.db`, lue sans être modifiée pour connaître les bonnes
réponses) permettent de viser un autre serveur.

| Fichier | Ce qui est vérifié |
|---|---|
| `securite.test.mjs` | pas de réponse ni de crédit dans la question, pas de rôle admin, pas d'accès au compte d'un autre, collections fermées, pas de réponse dans la partie d'un autre, pas d'injection SQL |
| `zoom.test.mjs` | mélange des épreuves, niveaux refusés avant leur palier, barème 400 / 300 |
| `terminologie.test.mjs` | familles sans mot commun avec une réponse, 0 point, explication, propositions de la même famille |
| `pieces.test.mjs` | piston et bielle jamais ensemble, lien de révision après la réponse |
| `classement.test.mjs` | ligne « moi », position hors top 50 |
| `compte.test.mjs` | pseudonyme, mot de passe (ancien exigé, règles), suppression en cascade |

26 tests, une douzaine de secondes. Chaque fichier crée au plus deux comptes
de test (adresses en `.test`) : la limite de 10 inscriptions par quart
d'heure vaut aussi pour eux, donc relancer la suite plusieurs fois de suite
peut demander d'attendre ou de redémarrer le serveur. À lancer sur une base
de développement, pas en production.

### L'épreuve Terminologie

Une définition s'affiche à la place de l'image, et il faut retrouver le
terme parmi quatre (cylindrée, couple, sous-virage, empattement…). Elle ne
rapporte **aucun point**, même sur une bonne réponse : c'est pour apprendre
le vocabulaire. Ses parties n'entrent ni dans le classement ni dans la
courbe de progression ; le résultat final se lit en bonnes réponses (7 / 10).

Comme pour les pièces, chaque terme a un **indice**, sa famille
(« Suralimentation », « Types de carrosserie »… douze en tout, sans jamais
reprendre un mot d'une réponse), et les mauvaises réponses sont tirées
d'abord dans cette famille, pour que l'indice ne suffise pas. Après la
réponse, un encadré « Le saviez-vous » donne un exemple ou une précision.

Les 70 termes sont dans `donnees/terminologie.json` (`reponse`,
`definition`, `difficulte`, `indice`, `explication`), chargés par les
migrations `1790000013` et `1790000017` (termes), `1790000019` (familles)
et `1790000020` (explications).

### Sons

Chaque réponse validée joue un petit son : deux notes qui montent pour une
bonne réponse, deux notes graves pour une erreur ou un temps écoulé. Ils
sont synthétisés par le navigateur (Web Audio), sans fichier audio. Le
bouton 🔊 / 🔇 à côté du mode sombre les coupe ; le réglage est gardé dans
le navigateur. Les navigateurs bloquent tout son avant le premier clic ou
la première touche sur la page : d'ici là le bouton affiche 🔈 (« son en
attente »), et un clic dessus active le son au lieu de le couper.

### Fiche des marques

Après chaque logo, le jeu affiche la fiche de la marque : année de
fondation, pays d'origine et, quand le nom est un sigle, ce qu'il veut dire
(BMW : Bayerische Motoren Werke). Champ `infos` des questions de logos dans
`donnees/questions.json`, envoyé seulement avec la correction : le sigle
donnerait la réponse.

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

### Classement

Les 50 meilleurs joueurs, toutes épreuves confondues ou par épreuve (hors
terminologie). La ligne du joueur connecté est surlignée avec une pastille
« vous » ; s'il n'est pas dans les 50 premiers, sa position s'ajoute en bas
du tableau après « … » (deux joueurs ex æquo ont le même rang). Sur
téléphone, les colonnes « Parties » et « Bonnes réponses » passent en petit
sous le nom, pour que le tableau tienne dans la largeur de l'écran.

### Barème

- 100 points par bonne réponse, multipliés par la difficulté (1 à 3) et
  par le coefficient de l'épreuve : ×1 pour les logos, ×1,5 pour les
  modèles, plus durs à reconnaître, ×0 pour la terminologie (`coefficient`
  dans `pb_hooks/quiz/commun.js`)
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

### Difficulté Impossible

Une cinquième pastille sur l'accueil, avec une seule épreuve : les photos de
modèles. On ne voit qu'**un quart de la photo** (haut-gauche, haut-droite,
bas-gauche ou bas-droite, tiré au sort) **pendant une seconde**, puis on
**écrit** sa réponse.

- **Modèle trouvé : 100 × 3 points**, marque seule : 100 × 1, plus le bonus
  de rapidité. Le modèle seul suffit (« 205 » vaut « Peugeot 205 »).
- Majuscules, accents, espaces et tirets ne comptent pas, une lettre d'écart
  est tolérée (jamais un chiffre : « 206 » n'est pas « 205 »), et les noms
  courants des marques sont acceptés (VW, Mercedes, Alfa…). La vraie
  écriture est affichée après la réponse, avec la photo entière et le quart
  montré encadré.
- Pendant la question, le serveur n'envoie **que le quart** : la photo
  entière ne quitte pas le serveur avant la réponse. Les quarts sont préparés
  à l'avance par `outils/decouper_quarts.py` (dans `donnees/images/quarts/`) ;
  le relancer après avoir remplacé une photo.
- La comparaison des réponses est dans `pb_hooks/quiz/impossible.js`.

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

Pour que le profil reste court, seules deux rangées de badges sont
affichées, les mieux placés d'abord (or, argent, bronze, puis les marques
les plus proches de leur prochain palier) ; « Voir les N badges » déplie
le reste.

### Page Profil

Le profil garde en haut le nom du joueur et ses quatre chiffres clés
(meilleur score, parties, réussite, bonnes réponses), puis trois onglets
pour ne pas tout empiler sur une page très longue :

- **Progression** : la courbe, les résultats par épreuve et les parties
  récentes ;
- **Badges** : les badges des marques ;
- **Paramètres** : la région, puis « Mon compte ».

L'onglet ouvert suit l'adresse (`profil.html#badges`, `#parametres`) :
un lien peut mener directement au bon onglet. Au clavier, les flèches
gauche et droite passent d'un onglet à l'autre.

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

### Mon compte

Dans l'onglet « Paramètres » du profil, la section « Mon compte » permet de :

- **changer de pseudonyme** (celui du classement) ;
- **changer de mot de passe** : il faut le mot de passe actuel, et les
  règles de l'inscription s'appliquent. PocketBase déconnecte alors toutes
  les sessions du compte ; le joueur est reconnecté aussitôt sur l'appareil
  utilisé, les autres restent déconnectés ;
- **supprimer son compte** : il faut taper « SUPPRIMER » et redonner son
  mot de passe, vérifié par le serveur. Les parties, badges et données
  d'entraînement sont effacés avec le compte (suppression en cascade).

Tout passe par l'API des comptes de PocketBase
(`/api/collections/users/records/<id>`), dont les règles n'autorisent un
joueur qu'à modifier ou supprimer son propre compte, et jamais à changer
son rôle. Le courriel, lui, ne se change pas depuis le site (PocketBase
demanderait une vérification par courrier).

## Mode entraînement

En haut de l'accueil, deux pastilles « Partie classée / Entraînement »
(aussi dans le petit menu « Jouer », et l'adresse `?type=entrainement`)
donnent accès à un
entraînement libre (`entrainement.html`), sur toutes les épreuves ou sur une
seule. Il faut être connecté : les questions à revoir sont gardées par
joueur, d'une séance à l'autre.

- **Ni points ni chrono.** Rien n'est enregistré dans les parties : le
  classement, les statistiques et la courbe du profil ne voient pas
  l'entraînement. Seuls les logos trouvés comptent pour les badges.
- **Les épreuves alternent** : un logo, un modèle, une pièce, un terme de
  terminologie, un logo… (une épreuve sans question est sautée).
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
- **Rien n'est perdu en quittant la page** : chaque réponse est enregistrée
  aussitôt. La question laissée en suspens revient au retour, et le bilan
  d'une séance quittée sans « Arrêter » est rappelé au-dessus de la première
  question.

L'écart se compte en questions d'entraînement du joueur, toutes épreuves et
toutes séances confondues. Avec plusieurs épreuves en alternance, une
question à revoir attend le prochain tour de son épreuve une fois l'écart écoulé. Les réglages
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
| GET | `/api/quiz/classement?mode=` | Meilleurs scores (50 premiers ; la ligne du joueur connecté est marquée `moi`) |
| GET | `/api/quiz/classement/moi?mode=` | Rang du joueur connecté, même hors des 50 premiers |
| GET | `/api/quiz/mes-statistiques` | Statistiques personnelles |
| GET | `/api/quiz/ma-progression` | Score de chaque partie terminée, pour la courbe |
| GET | `/api/quiz/mes-badges` | Badges par marque et progression vers le palier suivant |
| GET | `/api/quiz/mes-badges/<id>/logo` | Logo d'un badge (marque déjà trouvée) |
| POST | `/api/quiz/entrainement` | Démarrer une séance d'entraînement (`modes` : `toutes` ou une épreuve) |
| POST | `/api/quiz/entrainement/question` | Question d'entraînement suivante |
| POST | `/api/quiz/entrainement/reponse` | Répondre ; renvoie quand la question reviendra et le niveau |
| GET | `/api/quiz/entrainement/<id>/image` | Image de la question d'entraînement en cours |
| POST | `/api/quiz/entrainement/arreter` | Clore la séance (bouton Arrêter) et renvoyer son bilan |
| GET | `/api/quiz/entrainement/bilan` | Bilan de la séance, sans la clore |
| GET | `/api/quiz/admin/questions` | Lister les questions, avec leurs réponses et réussites (admin) |
| PATCH | `/api/quiz/admin/questions/<id>` | Activer ou recalibrer une question (admin) |
| POST | `/api/quiz/admin/questions/lot` | Activer, désactiver ou recalibrer plusieurs questions (admin) |
| GET | `/api/quiz/admin/questions/<id>/image` | Vignette d'une question (admin) |
| GET | `/api/quiz/admin/utilisateurs` | Lister les comptes, avec parties et meilleur score (admin) |

## Accessibilité

Le site a été audité avec [axe-core](https://github.com/dequelabs/axe-core)
(règles WCAG 2.1 A et AA) sur toutes ses pages, en thème clair et sombre :
aucune violation. Au-delà de ce que l'outil peut vérifier :

- la bonne et la mauvaise réponse sont signalées par une marque ✓ / ✗, pas
  seulement par la couleur ;
- la correction (« Bonne réponse ! Plus 299 points. », « Raté, c'était
  Alpine ») et « Plus que 5 secondes » sont annoncées aux lecteurs d'écran
  par une zone invisible (fonction `annoncer`) ;
- à chaque question, le focus va sur l'énoncé, lu avec son numéro
  (« Question 3 sur 10. ») ; le jeu se joue entièrement au clavier (1 à 4,
  Entrée) ;
- texte alternatif des images selon l'épreuve, sans donner la réponse ;
  titres de page pour les lecteurs d'écran (classe `.visuellement-cache`) ;
- onglets de la page admin aux flèches, Début et Fin ;
- les animations et défilements respectent le réglage « réduire les
  animations » du système.

## Sécurité

- Mots de passe hachés par PocketBase (bcrypt), 10 caractères minimum ;
  refus des mots de passe courants, uniquement numériques, ou contenant le
  pseudonyme ou le courriel (`pb_hooks/quiz/comptes.js`).
- Limites de requêtes par adresse IP, sur 15 minutes : 30 connexions,
  10 inscriptions, 60 parties (migration de structure), 20 modifications de
  compte et 5 suppressions (migration `1790000021`), plus 300 requêtes par
  10 secondes sur toute l'API.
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
- Rien de ce que reçoit le navigateur avant de répondre ne donne la
  solution : ni le nom du fichier image (servi sous le nom « image »), ni
  son crédit (l'auteur d'un logo est souvent la marque), envoyé avec la
  correction.
- Parties non terminées depuis plus de 24 heures supprimées chaque nuit et
  au démarrage (`pb_hooks/nettoyage.pb.js`) : sans compte, n'importe qui peut
  en lancer, et la base ne grossit plus sans fin.

### Réglages de sécurité pour la mise en ligne (`.env`)

- `PB_PROXY_IP_HEADER` : derrière un proxy HTTPS, l'en-tête où il transmet
  la vraie adresse IP (en général `X-Forwarded-For`). Sans lui, toutes les
  requêtes semblent venir du proxy et les limites par adresse s'appliquent
  au site entier. À laisser vide sans proxy.
- `PB_SUPERUSER_IPS` : adresses autorisées à ouvrir le tableau de bord
  (`/_/`), qui donne accès à toute la base.
- `PB_ORIGINS` : sites autorisés à appeler l'API depuis un autre domaine.
- HTTPS et l'en-tête `Strict-Transport-Security` sont à régler sur le proxy.

### Bilan de sécurité (décembre 2026)

Tentatives menées contre une copie de la base, toutes bloquées : se créer
un compte admin ou se donner le rôle, se marquer « vérifié », changer de
courriel ou de mot de passe sans confirmation, lire, renommer ou supprimer
le compte d'un autre, lire les collections du jeu, répondre dans la partie
d'un autre ou hors des propositions, injection SQL dans les filtres,
contournement de la redirection après connexion. Le bilan a corrigé : la
fuite du crédit des images avant la réponse, l'absence de limite sur le
changement de mot de passe, les limites par adresse inopérantes derrière
un proxy, le tableau de bord ouvert à tous, et l'accumulation des parties
abandonnées.

## Mise en ligne

Le dossier `pocketbase/` se déploie tel quel chez un hébergeur qui fait
tourner PocketBase (PocketHost, Fly.io, un petit serveur VPS avec Docker…),
derrière HTTPS. Mettre alors `PB_HTTP=0.0.0.0:8090` dans `.env`.

### La version en ligne : projet.pellev.fr

Le site tourne sur un VPS personnel, à l'adresse
<https://projet.pellev.fr> :

- **Docker** : le dossier `pocketbase/` est copié dans une image Docker
  (PocketBase, hooks, migrations, pages et données du jeu), lancée en
  conteneur qui redémarre tout seul.
- **Reverse proxy HTTPS** (Caddy) devant le conteneur : certificat HTTPS
  automatique, en-tête `Strict-Transport-Security`, protection contre les
  abus. Le conteneur n'est pas exposé directement sur Internet.
- **Base de données** : dans un volume Docker, séparé de l'image. Elle
  survit aux mises à jour et aux reconstructions.
- **Tableau de bord PocketBase** (`/_/`) : fermé au public (réponse 404),
  accessible seulement depuis un accès privé à l'administration.
- **Réglages** : le fichier `.env` du serveur (variables décrites plus
  haut), jamais versionné.

**Mettre le site à jour.** Le serveur n'a pas de clone git : on y recopie
le dossier `pocketbase/` du dépôt, **sans** `pb_data/` (la base) ni `.env`
(les réglages du serveur), puis on reconstruit le conteneur :

```bash
docker compose up -d --build
```

Les fichiers étant copiés dans l'image, **toute** modification, même une
simple page de `pb_public/`, demande cette reconstruction. Les migrations
s'appliquent toutes seules au démarrage.

**Sauvegarder.** Aucune sauvegarde n'est automatique : avant une mise à
jour importante ou une séance de tests, archiver le volume de la base, par
exemple :

```bash
docker run --rm -v <volume-de-la-base>:/donnees -v "$PWD":/sauvegarde alpine \
  tar czf /sauvegarde/pb_data-$(date +%F).tar.gz -C /donnees .
```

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

Les chiens des pages d'erreur (page 404, partie impossible à lancer)
viennent de [HTTP Status Dogs](https://httpstatusdogs.com/) : l'image est
chargée depuis leur site (autorisé dans la CSP, pour les images seulement).

Les logos restent des marques déposées. Leur usage ici est pédagogique et
non commercial, sans lien ni approbation des constructeurs.

### Crédits des sons

Les détonations de l'animation cachée du logo
(`pb_public/assets/sons/coups-de-feu.ogg`) viennent de
[« Gunshots 8 »](https://commons.wikimedia.org/wiki/File:Gunshots_8.ogg),
par aradlaw, sur Wikimedia Commons, dans le **domaine public**. Le bruit du
moteur, du turbo, des pneus et l'écho sont synthétisés dans le navigateur
(Web Audio API), sans fichier.
