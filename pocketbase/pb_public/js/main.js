const MODES = {
  logo: { icone: "🏷️", titre: "Les logos", texte: "Reconnaissez la marque à partir de son emblème." },
  modele: { icone: "🚙", titre: "Les modèles", texte: "Identifiez le modèle d'après une photo." },
  piece: { icone: "🔧", titre: "Les pièces", texte: "Nommez la pièce mécanique présentée." },
  zoom: {
    icone: "🔍", titre: "Zoom",
    texte: "Un gros plan qui s'élargit toutes les 5 secondes : plus vous reconnaissez tôt, plus vous gagnez.",
  },
  terminologie: {
    icone: "📖", titre: "Terminologie", sansPoints: true,
    texte: "Retrouvez le terme à partir de sa définition. Sans points : pour apprendre le vocabulaire.",
  },
};

const DIFFICULTES = [
  ["toutes", "Toutes"],
  ["facile", "Facile"],
  ["moyen", "Moyen"],
  ["difficile", "Difficile"],
  // Photos de modèles seulement, un quart pendant une seconde, réponse écrite.
  ["impossible", "Impossible"],
];

/* Adresse du serveur PocketBase. Vide quand PocketBase sert lui-même le site
   (cas normal) ; à renseigner, par exemple "https://mon-quiz.pockethost.io",
   si les pages sont hébergées ailleurs (GitHub Pages). */
const SERVEUR = "";

// Jeton de connexion PocketBase : envoyé en en-tête, jamais en cookie, ce qui
// rend la protection CSRF inutile.
const CLE_JETON = "jeton_quiz";

const PAGES_INTERNES = new Set([
  "index.html", "jeu.html", "entrainement.html", "classement.html", "profil.html",
  "connexion.html", "inscription.html", "admin.html",
]);

/* ==========================================================================
   Utilitaires
   ========================================================================== */

// Tout le contenu venant du serveur est inséré via textContent : construire du
// HTML par concaténation laisserait une réponse piégée s'exécuter.
function el(balise, classe, texte) {
  const element = document.createElement(balise);
  if (classe) element.className = classe;
  if (texte !== undefined && texte !== null) element.textContent = texte;
  return element;
}

function lireJeton() {
  try { return localStorage.getItem(CLE_JETON) || ""; } catch { return ""; }
}

function ecrireJeton(jeton) {
  try {
    if (jeton) localStorage.setItem(CLE_JETON, jeton);
    else localStorage.removeItem(CLE_JETON);
  } catch { /* navigation privée : la connexion ne survivra pas à la page */ }
}

function destinationSure(valeur) {
  if (!valeur) return null;
  return PAGES_INTERNES.has(valeur.split("?")[0]) ? valeur : null;
}

function libelleMode(mode) {
  return (MODES[mode] || {}).titre || mode;
}

function pourcentage(bonnes, total) {
  return total ? Math.round((bonnes / total) * 100) : 0;
}

/* Régions : la liste vient du serveur, qui s'en sert pour la difficulté. Les
   drapeaux sont des images, les émojis de drapeaux s'affichant comme deux
   lettres sous Windows. */

let promesseRegions = null;

function chargerRegions() {
  if (!promesseRegions) {
    promesseRegions = api("/regions")
      .then((regions) => regions.sort((a, b) => a.nom.localeCompare(b.nom, "fr")))
      .catch(() => []);
  }
  return promesseRegions;
}

function creerDrapeau(code, regions) {
  const region = regions.find((r) => r.code === code);
  if (!region) return null;
  const image = el("img", "drapeau");
  image.src = `assets/drapeaux/${region.code}.png`;
  image.alt = region.nom;
  image.title = region.nom;
  return image;
}

async function remplirChoixRegion(select, valeur) {
  const regions = await chargerRegions();
  select.replaceChildren(
    new Option("Non précisée", ""),
    ...regions.map((region) => new Option(region.nom, region.code)),
  );
  select.value = valeur || "";
}

async function afficherDrapeauNav(region) {
  const lien = document.querySelector("#nav-profil a");
  if (!lien) return;
  lien.querySelector(".drapeau")?.remove();
  if (!region) return;
  const drapeau = creerDrapeau(region, await chargerRegions());
  if (drapeau) lien.prepend(drapeau);
}

function dateCourte(valeur) {
  if (!valeur) return "";
  // PocketBase stocke en UTC (« 2026-10-08 12:00:00.000Z ») : le format ISO
  // garde le fuseau.
  return new Date(String(valeur).replace(" ", "T"))
    .toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" });
}

/* Messages en français pour les erreurs propres à PocketBase (comptes), qui
   répond en anglais et champ par champ. */
function messageErreur(statut, corps) {
  if (corps && corps.erreur) return corps.erreur;
  if (statut === 429) return "Trop de tentatives, réessayez dans quelques minutes.";
  const champs = (corps && corps.data) || {};
  if (champs.email) {
    return champs.email.code === "validation_not_unique"
      ? "Un compte existe déjà avec ce courriel." : "Adresse courriel invalide.";
  }
  if (champs.oldPassword) return "Le mot de passe actuel est incorrect.";
  if (champs.passwordConfirm) return "Les deux mots de passe ne correspondent pas.";
  if (champs.password) return "Le mot de passe doit faire entre 10 et 71 caractères.";
  if (champs.name) return "Le pseudonyme est requis (40 caractères au plus).";
  if (champs.region) return "Région inconnue.";
  if (champs.identity) return "Courriel ou mot de passe invalide.";
  // Nos propres refus (politique de mots de passe) sont déjà en français.
  if (corps && corps.message && !/^(Failed|Something|The request)/.test(corps.message)) return corps.message;
  if (statut === 400 && corps && /authenticate/i.test(corps.message || "")) return "Courriel ou mot de passe invalide.";
  return "Une erreur est survenue.";
}

/* Appel au serveur. Les chemins commençant par « /api/ » sont pris tels
   quels ; les autres sont ceux de l'API du quiz (/api/quiz/…). */
async function api(chemin, options = {}) {
  const entetes = { "Content-Type": "application/json", ...options.headers };
  const jeton = lireJeton();
  if (jeton) entetes.Authorization = jeton;

  const url = `${SERVEUR}${chemin.startsWith("/api/") ? chemin : `/api/quiz${chemin}`}`;
  const reponse = await fetch(url, { ...options, headers: entetes });

  const corps = reponse.status === 204 ? null : await reponse.json().catch(() => null);

  if (!reponse.ok) {
    // Jeton expiré ou compte supprimé : on oublie la connexion.
    if (reponse.status === 401 && jeton) ecrireJeton("");
    const erreur = new Error(messageErreur(reponse.status, corps));
    erreur.status = reponse.status;
    throw erreur;
  }
  return corps;
}

function zoneToasts() {
  let zone = document.querySelector(".zone-toasts");
  if (!zone) {
    zone = el("div", "zone-toasts");
    zone.setAttribute("role", "status");
    zone.setAttribute("aria-live", "polite");
    document.body.appendChild(zone);
  }
  return zone;
}

function toast(message, type = "info") {
  const element = el("div", `toast ${type}`);
  element.appendChild(el("span", null, { succes: "✅", erreur: "⚠️" }[type] || "ℹ️"));
  element.appendChild(el("span", null, message));
  zoneToasts().appendChild(element);
  setTimeout(() => {
    element.classList.add("sortie");
    element.addEventListener("animationend", () => element.remove(), { once: true });
  }, 4000);
}

function afficherErreur(id, message) {
  const zone = document.getElementById(id);
  if (!zone) return;
  zone.textContent = message;
  zone.hidden = !message;
}

/* Chien de httpstatusdogs.com pour un code d'erreur HTTP (404, 409, 429,
   500…), ou null si le code est absent (pas de réseau) ou inconnu. */
function creerChienHttp(statut) {
  if (!Number.isInteger(statut) || statut < 400 || statut > 599) return null;
  const image = el("img", "chien-http");
  image.src = `https://httpstatusdogs.com/img/${statut}.jpg`;
  image.alt = `Erreur ${statut}`;
  // Code sans chien sur le site : on retombe sur l'icône.
  image.addEventListener("error", () => image.remove());
  return image;
}

function creerEtatVide({ icone, titre, message, lien, libelleLien, statut }) {
  const bloc = el("div", "etat-vide");
  const chien = creerChienHttp(statut);
  bloc.appendChild(chien || el("div", "etat-vide-icone", icone));
  bloc.appendChild(el("h2", null, titre));
  bloc.appendChild(el("p", null, message));
  if (lien) {
    const action = el("a", "btn btn-primary", libelleLien);
    action.href = lien;
    bloc.appendChild(action);
  }
  return bloc;
}

/* ==========================================================================
   Accueil : choix du mode et de la difficulté
   ========================================================================== */

let difficulteChoisie = "toutes";

// Début de la phrase d'accueil, selon la difficulté choisie.
const INTRO_EPREUVES = {
  toutes: "Cinq épreuves",
  facile: "Cinq épreuves faciles",
  moyen: "Cinq épreuves de difficulté moyenne",
  difficile: "Cinq épreuves difficiles",
  impossible: "Une épreuve impossible",
};

// Suite de la phrase d'accueil : Impossible ne montre que des photos de modèles.
const SUITE_IMPOSSIBLE = " : un quart de photo pendant une seconde, et le nom du modèle à écrire.";
let suiteNormale = null;

function afficherIntroEpreuves() {
  const intro = document.getElementById("intro-epreuves");
  if (intro) intro.textContent = INTRO_EPREUVES[difficulteChoisie] || INTRO_EPREUVES.toutes;
  const suite = document.getElementById("intro-suite");
  if (!suite) return;
  if (suiteNormale === null) suiteNormale = suite.textContent;
  suite.textContent = difficulteChoisie === "impossible" ? SUITE_IMPOSSIBLE : suiteNormale;
}

function construireChoixDifficulte(quandChange) {
  const zone = document.getElementById("choix-difficulte");
  if (!zone) return;
  afficherIntroEpreuves();

  zone.replaceChildren(...DIFFICULTES.map(([cle, libelle]) => {
    const puce = el("button", "puce", libelle);
    puce.type = "button";
    puce.setAttribute("aria-pressed", String(cle === difficulteChoisie));
    puce.addEventListener("click", () => {
      difficulteChoisie = cle;
      try {
        localStorage.setItem("difficulte", cle);
      } catch { /* navigation privée */ }
      zone.querySelectorAll(".puce").forEach((autre, index) => {
        autre.setAttribute("aria-pressed", String(DIFFICULTES[index][0] === cle));
      });
      afficherIntroEpreuves();
      // Impossible n'a qu'une carte : les cartes changent avec la difficulté.
      if (quandChange) quandChange();
    });
    return puce;
  }));
}

/* Partie classée (points, chrono, classement) ou entraînement libre. En
   entraînement, la difficulté s'adapte toute seule : pas de choix de niveau.
   Le choix se fait en haut de l'accueil (deux pastilles) ou dans le
   menu « Jouer » ; l'adresse le garde : ?type=entrainement. */
let typeJeu = "partie";

function typeJeuDeLAdresse() {
  return new URLSearchParams(window.location.search).get("type") === "entrainement" ? "entrainement" : "partie";
}

function lancerEntrainement(modes) {
  window.location.href = `entrainement.html?modes=${encodeURIComponent(modes)}`;
}

function appliquerTypeJeu() {
  const entrainement = typeJeu === "entrainement";
  const bascules = [
    ["intro-partie", entrainement], ["choix-difficulte", entrainement],
    ["intro-entrainement", !entrainement], ["entrainement-tout", !entrainement],
  ];
  for (const [id, cache] of bascules) {
    const element = document.getElementById(id);
    if (element) element.hidden = cache;
  }
  document.querySelectorAll("#choix-type button").forEach((bouton) => {
    bouton.setAttribute("aria-pressed", String(bouton.dataset.type === typeJeu));
  });
}

async function initAccueil() {
  const grille = document.getElementById("grille-modes");
  if (!grille) return;

  try {
    difficulteChoisie = localStorage.getItem("difficulte") || "toutes";
  } catch { difficulteChoisie = "toutes"; }
  if (!DIFFICULTES.some(([cle]) => cle === difficulteChoisie)) difficulteChoisie = "toutes";
  typeJeu = typeJeuDeLAdresse();
  appliquerTypeJeu();

  let modes = [];
  construireChoixDifficulte(() => afficherCartesModes(grille, modes));
  // Bascule partie / entraînement sans recharger ; l'adresse suit le choix.
  document.querySelectorAll("#choix-type button").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      if (typeJeu === bouton.dataset.type) return;
      typeJeu = bouton.dataset.type;
      const adresse = new URL(window.location.href);
      if (typeJeu === "entrainement") adresse.searchParams.set("type", "entrainement");
      else adresse.searchParams.delete("type");
      history.replaceState(null, "", adresse);
      appliquerTypeJeu();
      if (modes.length) afficherCartesModes(grille, modes);
    });
  });
  document.getElementById("entrainement-tout")?.addEventListener("click", () => lancerEntrainement("toutes"));

  try {
    modes = await api("/modes");
  } catch {
    toast("Impossible de charger les épreuves.", "erreur");
    return;
  }

  afficherCartesModes(grille, modes);
}

/** Carte unique de la difficulté Impossible (photos de modèles). */
function carteImpossible(infos) {
  const item = el("li");
  const carte = el("button", "carte-mode carte-impossible");
  carte.type = "button";
  carte.appendChild(el("span", "carte-mode-icone", "💀"));
  carte.appendChild(el("h2", null, "Impossible"));
  carte.appendChild(el("p", null,
    "Un quart de photo pendant une seconde, puis écrivez le modèle. Le modèle rapporte ×3, la marque seule ×1."));
  const pied = el("div", "carte-mode-pied");
  const etiquettes = el("span", "etiquettes");
  const pret = (infos?.questions || 0) >= 1;
  etiquettes.appendChild(el("span", `etiquette ${pret ? "pret" : "vide"}`,
    pret ? `${infos.questions} photos` : "bientôt disponible"));
  const pastille = el("span", "etiquette coefficient", "×3");
  pastille.title = "Points triplés pour le modèle (×1 pour la marque seule)";
  etiquettes.appendChild(pastille);
  pied.appendChild(etiquettes);
  pied.appendChild(el("span", "carte-mode-jouer", pret ? "Jouer →" : ""));
  carte.appendChild(pied);
  carte.disabled = !pret;
  carte.addEventListener("click", () => {
    window.location.href = "jeu.html?mode=modele&difficulte=impossible";
  });
  item.appendChild(carte);
  return item;
}

function afficherCartesModes(grille, modes) {
  const entrainement = typeJeu === "entrainement";
  // Impossible : une seule épreuve, les photos de modèles.
  const impossible = !entrainement && difficulteChoisie === "impossible";
  grille.classList.toggle("grille-impossible", impossible);
  if (impossible) {
    grille.replaceChildren(carteImpossible(modes.find((m) => m.mode === "modele")));
    return;
  }
  grille.replaceChildren(...modes.map((infos) => {
    const details = MODES[infos.mode] || {};
    const item = el("li");
    const carte = el("button", "carte-mode");
    carte.type = "button";

    carte.appendChild(el("span", "carte-mode-icone", details.icone || "❓"));
    carte.appendChild(el("h2", null, details.titre || infos.titre));
    carte.appendChild(el("p", null, details.texte || ""));

    const pied = el("div", "carte-mode-pied");
    // Les modèles ont leurs propres mauvaises réponses : une seule question
    // suffit pour jouer.
    const pret = infos.questions >= 1;
    const etiquettes = el("span", "etiquettes");
    etiquettes.appendChild(el("span", `etiquette ${pret ? "pret" : "vide"}`,
      pret ? `${infos.questions} question${infos.questions > 1 ? "s" : ""}` : "bientôt disponible"));
    // Coefficient dans sa propre pastille : collé au nombre de questions, le
    // texte ne tenait plus sur une ligne avec quatre cartes côte à côte. Pas
    // en entraînement : il n'y a pas de points.
    if (pret && infos.coefficient > 1 && !entrainement) {
      const coefficient = String(infos.coefficient).replace(".", ",");
      const pastille = el("span", "etiquette coefficient", `×${coefficient}`);
      pastille.title = `Points multipliés par ${coefficient}`;
      etiquettes.appendChild(pastille);
    }
    pied.appendChild(etiquettes);
    pied.appendChild(el("span", "carte-mode-jouer", pret ? (entrainement ? "S'entraîner →" : "Jouer →") : ""));
    carte.appendChild(pied);

    carte.disabled = !pret;
    if (pret) {
      carte.addEventListener("click", () => {
        if (typeJeu === "entrainement") {
          lancerEntrainement(infos.mode);
          return;
        }
        window.location.href =
          `jeu.html?mode=${encodeURIComponent(infos.mode)}&difficulte=${encodeURIComponent(difficulteChoisie)}`;
      });
    }

    item.appendChild(carte);
    return item;
  }));
}

/* ==========================================================================
   Écran de jeu
   ========================================================================== */

// « historique » : une ligne par question répondue, pour le récapitulatif de fin.
const partie = { id: null, mode: null, score: 0, bonnes: 0, total: 0, verrou: false, historique: [] };

// Le chrono affiché n'est qu'indicatif : c'est le serveur qui mesure le temps
// réellement compté. Celui-ci part au moment où la question s'affiche.
const chrono = { minuterie: null };

function arreterChrono() {
  clearInterval(chrono.minuterie);
  chrono.minuterie = null;
  arreterZoom();
}

/* ---- Zoom : la vue recule en continu, du gros plan à l'image entière ----
   Le serveur ne sert chaque image (niveaux 1 à 4) qu'au début de son palier
   (403 avant) : l'image entière ne quitte jamais le serveur en avance.

   Le recul est calculé ici, image par image (requestAnimationFrame) :
   - les positions sont en « unités image » : l'image entière va de 0 à A
     en largeur (A = largeur / hauteur) et de 0 à 1 en hauteur ;
   - la « fenêtre » est la partie de l'image entière que montre la vue, aux
     proportions de la vue (quelles qu'elles soient : ordinateur, mobile) ;
   - pendant le palier n, la fenêtre s'élargit de la plus grande fenêtre
     tenant dans le cadrage n-1 à la plus grande tenant dans le cadrage n
     (cadres.json, transmis avec la question). Les cadrages étant emboîtés,
     la fenêtre reste toujours dans l'image affichée : jamais de vide, et
     le passage d'une image à la suivante ne se voit pas ;
   - au dernier palier, elle finit sur l'image entière, en entier.
   Les points en jeu baissent en même temps, comme au serveur (400 à 100). */
const zoomEnCours = { minuteries: [], intervalle: null, animation: 0, actif: false };

function arreterZoom() {
  zoomEnCours.actif = false;
  zoomEnCours.minuteries.splice(0).forEach(clearTimeout);
  clearInterval(zoomEnCours.intervalle);
  zoomEnCours.intervalle = null;
  cancelAnimationFrame(zoomEnCours.animation);
}

/** Cadrage [gauche, haut, droite, bas] (fractions) en unités image. */
function enUnites([g, h, d, b], A) {
  return { x0: g * A, y0: h, x1: d * A, y1: b };
}

/** Plus grande fenêtre aux proportions de la vue (largeur / hauteur = v)
    qui tient dans le rectangle r, centrée dans r. */
function fenetreDans(r, v) {
  const l = r.x1 - r.x0, h = r.y1 - r.y0;
  const [fl, fh] = l / h >= v ? [h * v, h] : [l, l / v];
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  return { x0: cx - fl / 2, y0: cy - fh / 2, x1: cx + fl / 2, y1: cy + fh / 2 };
}

/** Plus petite fenêtre aux proportions de la vue qui contient toute
    l'image (bandes blanches sur les côtés ou en haut et en bas). */
function fenetreAutour(A, v) {
  const [fl, fh] = A >= v ? [A, A / v] : [v, 1];
  return { x0: (A - fl) / 2, y0: (1 - fh) / 2, x1: (A + fl) / 2, y1: (1 + fh) / 2 };
}

/** Fenêtre entre a et b, p de 0 à 1. La taille suit une progression
    géométrique (vitesse de recul constante à l'œil) ; les bords bougent
    tous ensemble, donc la fenêtre reste dans tout rectangle qui contient
    a et b. */
function fenetreEntre(a, b, p) {
  const la = a.x1 - a.x0, lb = b.x1 - b.x0;
  const q = Math.abs(lb - la) < 1e-9 ? p : (la * (lb / la) ** p - la) / (lb - la);
  const m = (u, w) => u + (w - u) * q;
  return { x0: m(a.x0, b.x0), y0: m(a.y0, b.y0), x1: m(a.x1, b.x1), y1: m(a.y1, b.y1) };
}

/** Place l'image (qui couvre le rectangle r de l'image entière) pour que la
    vue montre exactement la fenêtre f. */
function placerDansVue(image, vue, r, f) {
  const s = vue.clientWidth / (f.x1 - f.x0); // pixels par unité image
  image.style.left = `${(r.x0 - f.x0) * s}px`;
  image.style.top = `${(r.y0 - f.y0) * s}px`;
  image.style.width = `${(r.x1 - r.x0) * s}px`;
  image.style.height = `${(r.y1 - r.y0) * s}px`;
}

function demarrerZoom(cadre, image, question) {
  const { niveaux, paliersMs, points, cadres } = question.zoom;
  arreterZoom();
  zoomEnCours.actif = true;
  cadre.classList.add("cadre-zoom");
  cadre.dataset.image = question.image;
  const debut = performance.now();
  // Sans mouvement si le système demande de réduire les animations : la vue
  // passe d'un cadrage à l'autre à chaque palier.
  const animer = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const vue = el("div", "zoom-vue");
  image.classList.add("zoom-image");
  cadre.replaceChildren(vue);
  vue.appendChild(image);

  const indicateur = el("div", "indicateur-zoom");
  const texte = el("span", "indicateur-zoom-texte");
  const reperes = el("span", "indicateur-zoom-reperes");
  reperes.setAttribute("aria-hidden", "true");
  for (let n = 1; n <= niveaux; n++) reperes.appendChild(el("span", "repere-zoom"));
  indicateur.append(texte, reperes);
  cadre.appendChild(indicateur);

  const [maximum, minimum] = points;
  const dureeTotale = niveaux * paliersMs;
  const afficherPoints = () => {
    const avancement = Math.min(1, (performance.now() - debut) / dureeTotale);
    texte.textContent = `${Math.round((maximum - (maximum - minimum) * avancement) / 10) * 10} pts en jeu`;
  };
  afficherPoints();
  zoomEnCours.intervalle = setInterval(afficherPoints, 200);

  // Proportions de l'image entière, déduites d'un cadrage carré :
  // (d - g) × largeur = (b - h) × hauteur.
  const A = cadres ? (cadres[1][3] - cadres[1][1]) / (cadres[1][2] - cadres[1][0]) : 1;
  // Rectangle couvert par l'image de chaque niveau (1 à 3 : un cadrage ;
  // 4 : l'image entière) et cadrage de départ (niveau 0).
  const couvert = (n) => (n >= niveaux ? { x0: 0, y0: 0, x1: A, y1: 1 } : enUnites(cadres[n], A));
  // Fenêtre en fin de palier n (n = 0 : au tout début).
  const fenetreFin = (n, v) => (n >= niveaux ? fenetreAutour(A, v) : fenetreDans(enUnites(cadres[n], A), v));
  const etat = { niveau: 0, arrivee: 0 };

  const dessiner = () => {
    if (!zoomEnCours.actif) return;
    zoomEnCours.animation = requestAnimationFrame(dessiner);
    const n = etat.niveau;
    if (!n || !vue.clientWidth || !vue.clientHeight) return;
    const v = vue.clientWidth / vue.clientHeight;
    // Le palier n va de l'arrivée de son image à la fin de son palier.
    const fin = n * paliersMs;
    const p = animer ? Math.min(1, Math.max(0, (performance.now() - debut - etat.arrivee) / Math.max(1, fin - etat.arrivee))) : 1;
    placerDansVue(image, vue, couvert(n), fenetreEntre(fenetreFin(n - 1, v), fenetreFin(n, v), p));
  };

  const charger = async (n, essai = 0) => {
    if (!zoomEnCours.actif) return;
    try {
      const reponse = await fetch(`${SERVEUR}${question.image}&niveau=${n}`);
      if (reponse.status === 403 && essai < 8) {
        zoomEnCours.minuteries.push(setTimeout(() => charger(n, essai + 1), 200));
        return;
      }
      if (!reponse.ok || !zoomEnCours.actif) return;
      const adresse = URL.createObjectURL(await reponse.blob());
      const chargee = new Image();
      chargee.src = adresse;
      await chargee.decode();
      if (!zoomEnCours.actif || n < etat.niveau) return;
      const ancienne = image.src;
      image.src = adresse;
      if (ancienne.startsWith("blob:")) URL.revokeObjectURL(ancienne);
      if (cadres) {
        etat.niveau = n;
        etat.arrivee = performance.now() - debut;
        dessiner();
      }
      reperes.querySelectorAll(".repere-zoom").forEach((r, i) => r.classList.toggle("atteint", i < n));
      image.alt = n < niveaux ? `Gros plan, niveau ${n} sur ${niveaux}, de l'image à reconnaître` : "Image entière à reconnaître";
    } catch { /* réseau coupé : l'image précédente reste affichée */ }
  };

  // Sans cadrages (gros plans d'une ancienne version) : chaque image
  // s'affiche entière dans la vue, sans recul.
  vue.classList.toggle("sans-cadrages", !cadres);
  charger(1);
  for (let n = 2; n <= niveaux; n++) {
    zoomEnCours.minuteries.push(setTimeout(() => charger(n), (n - 1) * paliersMs + 50));
  }
}

/* Après la réponse : l'image entière, en entier, sans animation, et les
   points. */
function devoilerZoom(carte, resultat) {
  const cadre = carte.querySelector(".cadre-zoom");
  if (!cadre) return;
  const vue = cadre.querySelector(".zoom-vue");
  const image = cadre.querySelector("img");
  vue.classList.add("sans-cadrages");
  for (const propriete of ["left", "top", "width", "height"]) image.style.removeProperty(propriete);
  image.src = `${SERVEUR}${cadre.dataset.image}&entiere=1`;
  image.alt = resultat.bonneReponse;
  const texte = cadre.querySelector(".indicateur-zoom-texte");
  if (texte) texte.textContent = resultat.correcte ? `Trouvé : +${resultat.points} pts` : "Image entière";
  cadre.querySelectorAll(".repere-zoom").forEach((r) => r.classList.add("atteint"));
}

function construireChrono(limiteMs, quandEcoule) {
  const bloc = el("div", "chrono");
  bloc.setAttribute("role", "timer");
  bloc.setAttribute("aria-label", "Temps restant");
  const texte = el("span", "chrono-texte");
  const jauge = el("div", "chrono-jauge");
  const remplissage = el("div", "chrono-remplissage");
  jauge.appendChild(remplissage);
  bloc.append(texte, jauge);

  const depart = performance.now();
  // Le chrono se met à jour dix fois par seconde : le faire lire en continu
  // serait inaudible. Une seule annonce, à cinq secondes de la fin.
  let alerteDonnee = false;
  const rafraichir = () => {
    const restant = Math.max(0, limiteMs - (performance.now() - depart));
    if (!alerteDonnee && restant > 0 && restant <= 5000) {
      alerteDonnee = true;
      annoncer("Plus que 5 secondes.");
    }
    const fraction = restant / limiteMs;
    texte.textContent = `${Math.ceil(restant / 1000)} s`;
    remplissage.style.width = `${fraction * 100}%`;
    bloc.classList.toggle("urgent", fraction <= 0.25);
    if (restant === 0) {
      arreterChrono();
      quandEcoule();
    }
  };

  // Seulement l'ancien chrono : arreterChrono() couperait aussi le zoom de
  // la nouvelle question, démarré juste avant.
  clearInterval(chrono.minuterie);
  rafraichir();
  chrono.minuterie = setInterval(rafraichir, 100);
  return bloc;
}

/* Défilement animé, sauf si le système demande de réduire les animations
   (réglage d'accessibilité : les mouvements peuvent gêner, voire donner la
   nausée). Les animations CSS suivent déjà ce réglage. */
function defilement() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/* Nouvelle question : le focus va sur l'énoncé. Sans cela, il retombait
   en haut de la page (le bouton cliqué a disparu) et un lecteur d'écran ne
   lisait pas la question. Les raccourcis 1 à 4 marchent toujours. */
function placerFocusEnonce(carte) {
  const enonce = carte.querySelector(".enonce");
  if (!enonce) return;
  enonce.tabIndex = -1;
  enonce.focus({ preventScroll: true });
}

/* Annonce pour les lecteurs d'écran, dans une zone invisible créée une fois
   par page. Après un clic sur une réponse, le focus part sur « Question
   suivante » : sans cette annonce, le joueur aveugle n'entendait ni « Bonne
   réponse » ni la correction. */
function annoncer(texte) {
  let zone = document.getElementById("annonce-lecteur");
  if (!zone) {
    zone = el("div", "visuellement-cache");
    zone.id = "annonce-lecteur";
    zone.setAttribute("role", "status");
    zone.setAttribute("aria-live", "polite");
    document.body.appendChild(zone);
  }
  // Vider puis remplir au tour suivant : un même texte deux fois de suite
  // (« Bonne réponse ! ») est ainsi annoncé à nouveau.
  zone.textContent = "";
  setTimeout(() => { zone.textContent = texte; }, 50);
}

/* Bonne ou mauvaise réponse : la couleur seule (vert, rouge) ne suffit pas
   à une personne daltonienne. Une marque ✓ / ✗ s'ajoute au bouton, et un
   texte masqué le dit aux lecteurs d'écran. */
function marquerProposition(bouton, etat) {
  bouton.classList.add(etat);
  const correcte = etat === "correcte";
  const marque = el("span", "marque-proposition", correcte ? "✓" : "✗");
  marque.setAttribute("aria-hidden", "true");
  bouton.append(marque, el("span", "visuellement-cache", correcte ? " : bonne réponse" : " : votre réponse, fausse"));
}

function construireCadreImage(question) {
  // Terminologie : pas d'image, la définition prend sa place.
  if (!question.image) {
    const cadre = el("div", "cadre-image cadre-definition");
    cadre.appendChild(el("p", "definition", question.definition || ""));
    return cadre;
  }
  const cadre = el("div", "cadre-image");
  const image = el("img");
  // Zoom : l'image arrive niveau par niveau (demarrerZoom).
  if (!question.zoom) image.src = `${SERVEUR}${question.image}`;
  // Texte alternatif qui dit ce qu'il faut reconnaître, sans donner la
  // réponse (« Image à identifier » ne disait pas si c'était un logo, une
  // voiture ou une pièce).
  image.alt = {
    logo: "Logo de la marque à reconnaître",
    modele: "Photo du modèle de voiture à reconnaître",
    piece: "Photo de la pièce mécanique à reconnaître",
  }[question.mode] || "Image à reconnaître";
  cadre.appendChild(image);
  if (question.zoom) demarrerZoom(cadre, image, question);
  return cadre;
}

function construireCredit(credit) {
  if (!credit || !credit.licence) return null;

  const bloc = el("p", "credit-image");
  bloc.appendChild(document.createTextNode(
    `Image : ${credit.auteur || "auteur inconnu"} — ${credit.licence} · `));
  if (credit.source) {
    const lien = el("a", null, /wikimedia\.org/.test(credit.source) ? "Wikimedia Commons" : "source");
    lien.href = credit.source;
    lien.target = "_blank";
    lien.rel = "noopener";
    bloc.appendChild(lien);
  }
  return bloc;
}

function afficherQuestion(question) {
  if (question.impossible) {
    afficherQuestionImpossible(question);
    return;
  }
  const zone = document.getElementById("zone-jeu");
  partie.verrou = false;

  const barre = el("div", "barre-jeu");
  barre.appendChild(el("span", null, `Question ${question.position + 1} / ${question.total}`));
  barre.appendChild(el("span", "score-actuel", question.sansPoints ? "Sans points" : `${partie.score} pts`));

  const jauge = el("div", "jauge");
  const remplissage = el("div", "jauge-remplissage");
  remplissage.style.width = `${(question.position / question.total) * 100}%`;
  jauge.appendChild(remplissage);

  // Sur ordinateur (flexbox) : chrono et question en haut, l'image à gauche,
  // les réponses et le retour à droite. Sur mobile, tout s'empile.
  const carte = el("div", "carte-question disposition-jeu");
  const enonce = el("p", "enonce");
  enonce.append(el("span", "visuellement-cache", `Question ${question.position + 1} sur ${question.total}. `),
    question.question);
  carte.appendChild(enonce);
  if (question.indice) carte.appendChild(el("p", "indice-question", `Indice : ${question.indice}`));

  const corps = el("div", "corps-jeu");
  corps.appendChild(construireCadreImage(question));
  const colonne = el("div", "colonne-reponses");

  // Chaque réponse porte son numéro : les touches 1 à 4 la choisissent.
  const propositions = el("div", "propositions");
  question.propositions.forEach((choix, index) => {
    const bouton = el("button", "proposition");
    bouton.type = "button";
    bouton.dataset.choix = choix;
    const touche = el("kbd", "touche", String(index + 1));
    touche.setAttribute("aria-hidden", "true");
    bouton.append(touche, el("span", "proposition-texte", choix));
    bouton.addEventListener("click", () => repondre(choix, propositions, carte));
    propositions.appendChild(bouton);
  });
  colonne.appendChild(propositions);

  // Place réservée au retour et au crédit : sans elle, la carte grandit à
  // chaque réponse puis rétrécit à la question suivante, et la page saute.
  // Les logos (fiche de la marque), les modèles (astuce) et les pièces
  // (explication) affichent un texte de plus : leur zone est plus haute.
  const avecTexte = ["logo", "modele", "piece", "terminologie"].includes(partie.mode);
  const zoneRetour = el("div", `zone-retour${avecTexte ? " avec-astuce" : ""}`);
  // Rappel des raccourcis, visible seulement sur ordinateur.
  zoneRetour.appendChild(el("p", "retour-attente", "Touches 1 à 4 pour répondre, Entrée pour continuer."));
  colonne.appendChild(zoneRetour);

  corps.appendChild(colonne);
  carte.appendChild(corps);
  carte.insertBefore(
    construireChrono(question.tempsLimiteMs, () => repondre("", propositions, carte)),
    carte.firstChild,
  );


  zone.replaceChildren(barre, jauge, carte);
  // La page a pu défiler pendant la correction : on remonte, sinon le chrono
  // de la nouvelle question reste hors de vue.
  window.scrollTo({ top: 0 });
  placerFocusEnonce(carte);
}

async function repondre(choix, zonePropositions, carte) {
  if (partie.verrou) return;
  partie.verrou = true;
  arreterChrono();

  let resultat;
  try {
    resultat = await api(`/parties/${partie.id}/reponse`, {
      method: "POST",
      body: JSON.stringify({ choix }),
    });
  } catch (erreur) {
    toast(erreur.message, "erreur");
    partie.verrou = false;
    return;
  }

  partie.score = resultat.score;
  partie.bonnes = resultat.bonnesReponses;
  jouerSon(resultat.correcte ? "bonne" : "mauvaise");
  partie.historique.push({
    reponse: resultat.bonneReponse, choix, correcte: resultat.correcte, revision: resultat.revision,
  });

  if (resultat.badgeDebloque) {
    const { marque, palier } = resultat.badgeDebloque;
    const infos = PALIERS_BADGES[palier];
    toast(`${infos.icone} Badge ${infos.libelle.toLowerCase()} débloqué : ${marque} !`, "succes");
  }

  zonePropositions.querySelectorAll(".proposition").forEach((bouton) => {
    bouton.disabled = true;
    if (bouton.dataset.choix === resultat.bonneReponse) marquerProposition(bouton, "correcte");
    else if (bouton.dataset.choix === choix) marquerProposition(bouton, "incorrecte");
  });

  carte.querySelector(".chrono")?.classList.add("fige");

  let message = "Bonne réponse !";
  if (resultat.tempsEcoule) message = `Temps écoulé — c'était ${resultat.bonneReponse}`;
  else if (!resultat.correcte) message = `Raté — c'était ${resultat.bonneReponse}`;
  annoncer(resultat.correcte && !MODES[partie.mode]?.sansPoints
    ? `Bonne réponse ! Plus ${resultat.points} points.`
    : message.replace(" — ", ", "));

  const retour = el("div", "retour-reponse");
  const texte = el("span", `retour-texte ${resultat.correcte ? "gagne" : "perdu"}`, message);
  retour.appendChild(texte);

  if (resultat.correcte && !MODES[partie.mode]?.sansPoints) {
    const secondes = (resultat.dureeMs / 1000).toFixed(1).replace(".", ",");
    const points = el("span", "retour-points", `+${resultat.points} pts`);
    // Zoom : le niveau fait le barème, il n'y a pas de bonus de rapidité.
    points.appendChild(el("span", "retour-bonus", resultat.niveauZoom
      ? ` trouvé en ${secondes} s`
      : ` dont +${resultat.bonusRapidite} rapidité (${secondes} s)`));
    retour.appendChild(points);
  }
  devoilerZoom(carte, resultat);

  const boutons = el("div", "retour-actions");

  const suite = el("button", "btn btn-primary btn-suite",
    resultat.terminee ? "Voir le résultat" : "Question suivante");
  suite.type = "button";
  suite.addEventListener("click", async () => {
    if (resultat.terminee) {
      afficherResultat();
      return;
    }
    suite.disabled = true;
    try {
      const { question } = await api(`/parties/${partie.id}/question`, { method: "POST" });
      afficherQuestion(question);
    } catch (erreur) {
      toast(erreur.message, "erreur");
      suite.disabled = false;
    }
  });
  if (resultat.revision) {
    // Nouvel onglet : la partie en cours reste ouverte.
    const reviser = el("a", "btn btn-secondary", "Réviser en 3D");
    reviser.href = resultat.revision;
    reviser.target = "_blank";
    reviser.rel = "noopener";
    boutons.appendChild(reviser);
  }
  boutons.appendChild(suite);
  retour.appendChild(boutons);

  const zoneRetour = carte.querySelector(".zone-retour") || carte;
  zoneRetour.querySelector(".retour-attente")?.remove();
  zoneRetour.appendChild(retour);
  ajouterSuiteReponse(zoneRetour, resultat, carte);

  suite.focus({ preventScroll: true });
  retour.scrollIntoView({ block: "nearest", behavior: defilement() });
}

/* Après la réponse (partie ou entraînement) : fiche de la marque, à quoi sert
   la pièce, comment reconnaître le modèle, puis le crédit de l'image. */
function ajouterSuiteReponse(zoneRetour, resultat, carte) {
  // Logos : fiche de la marque, dans le même encadré que l'astuce des modèles.
  if (resultat.infos) {
    const { fondation, pays, sigle } = resultat.infos;
    const fiche = el("p", "astuce fiche-marque");
    fiche.appendChild(el("strong", null, `${resultat.bonneReponse} : `));
    fiche.appendChild(document.createTextNode(`fondée en ${fondation} · ${pays}`));
    if (sigle) {
      fiche.appendChild(el("br"));
      fiche.appendChild(el("span", "fiche-sigle", sigle));
    }
    zoneRetour.appendChild(fiche);
  }

  // Pièces (à quoi sert la pièce) et terminologie (un exemple, une
  // précision), dans le même encadré que l'astuce des modèles.
  if (resultat.explication) {
    const explication = el("p", "astuce");
    const libelle = resultat.modeQuestion === "terminologie" ? "Le saviez-vous : " : "À quoi ça sert : ";
    explication.appendChild(el("strong", null, libelle));
    explication.appendChild(document.createTextNode(resultat.explication));
    zoneRetour.appendChild(explication);
  }

  // Comment reconnaître le modèle, montré une fois la réponse donnée.
  if (resultat.astuce) {
    const astuce = el("p", "astuce");
    astuce.appendChild(el("strong", null, "Comment le reconnaître : "));
    astuce.appendChild(document.createTextNode(resultat.astuce));
    zoneRetour.appendChild(astuce);
  }

  // Le crédit n'arrive qu'avec la correction : le nom de l'auteur est
  // souvent celui de la marque.
  const blocCredit = construireCredit(resultat.credit);
  if (blocCredit) zoneRetour.appendChild(blocCredit);
}

/* Difficulté Impossible : le quart de photo s'affiche une seconde (comptée
   à partir de son chargement), puis disparaît ; la réponse s'écrit. */
function afficherQuestionImpossible(question) {
  const zone = document.getElementById("zone-jeu");
  partie.verrou = false;

  const barre = el("div", "barre-jeu");
  barre.appendChild(el("span", null, `Question ${question.position + 1} / ${question.total}`));
  barre.appendChild(el("span", "score-actuel", `${partie.score} pts`));
  const jauge = el("div", "jauge");
  const remplissage = el("div", "jauge-remplissage");
  remplissage.style.width = `${(question.position / question.total) * 100}%`;
  jauge.appendChild(remplissage);

  const carte = el("div", "carte-question disposition-jeu question-impossible");
  carte.appendChild(el("p", "enonce", question.question));
  carte.appendChild(el("p", "indice-question", "Le modèle seul suffit · la marque seule rapporte ×1"));

  const corps = el("div", "corps-jeu");
  const cadre = el("div", "cadre-image cadre-quart");
  const image = el("img");
  image.alt = "Quart de la photo à identifier";
  const masque = el("div", "masque-quart", "?");
  masque.setAttribute("aria-hidden", "true");
  cadre.append(image, masque);
  // La seconde ne commence qu'une fois le quart affiché : sur une connexion
  // lente, le joueur ne doit pas la perdre pendant le chargement.
  image.addEventListener("load", () => {
    setTimeout(() => cadre.classList.add("cache"), question.affichageMs || 1000);
  }, { once: true });
  image.addEventListener("error", () => cadre.classList.add("cache"), { once: true });
  image.src = `${SERVEUR}${question.image}`;
  corps.appendChild(cadre);

  const colonne = el("div", "colonne-reponses");
  const formulaire = el("form", "reponse-ecrite");
  const champ = el("input");
  champ.type = "text";
  champ.name = "reponse";
  champ.autocomplete = "off";
  champ.spellcheck = false;
  champ.maxLength = 100;
  champ.placeholder = "Marque et modèle, ou le modèle seul";
  champ.setAttribute("aria-label", "Votre réponse");
  const valider = el("button", "btn btn-primary", "Valider");
  valider.type = "submit";
  formulaire.append(champ, valider);
  formulaire.addEventListener("submit", (evenement) => {
    evenement.preventDefault();
    repondreImpossible(champ.value, carte);
  });
  colonne.appendChild(formulaire);

  const zoneRetour = el("div", "zone-retour avec-astuce");
  zoneRetour.appendChild(el("p", "retour-attente", "Entrée pour valider. Majuscules, accents et tirets ne comptent pas."));
  colonne.appendChild(zoneRetour);
  corps.appendChild(colonne);
  carte.appendChild(corps);
  // Temps écoulé : ce qui a été tapé est envoyé (le serveur tranche).
  carte.insertBefore(construireChrono(question.tempsLimiteMs, () => repondreImpossible(champ.value, carte)), carte.firstChild);

  zone.replaceChildren(barre, jauge, carte);
  window.scrollTo({ top: 0 });
  champ.focus({ preventScroll: true });
}

async function repondreImpossible(saisie, carte) {
  if (partie.verrou) return;
  partie.verrou = true;
  arreterChrono();
  carte.querySelectorAll(".reponse-ecrite input, .reponse-ecrite button").forEach((e) => { e.disabled = true; });

  let resultat;
  try {
    resultat = await api(`/parties/${partie.id}/reponse`, { method: "POST", body: JSON.stringify({ choix: saisie }) });
  } catch (erreur) {
    toast(erreur.message, "erreur");
    carte.querySelectorAll(".reponse-ecrite input, .reponse-ecrite button").forEach((e) => { e.disabled = false; });
    partie.verrou = false;
    return;
  }

  const ecrit = String(saisie || "").trim();
  const infos = resultat.impossible || {};
  const trouve = infos.trouve || 0;
  partie.score = resultat.score;
  partie.bonnes = resultat.bonnesReponses;
  jouerSon(trouve > 0 ? "bonne" : "mauvaise");
  partie.historique.push({ reponse: resultat.bonneReponse, choix: ecrit, correcte: trouve === 2, trouve });
  carte.querySelector(".chrono")?.classList.add("fige");

  // La photo entière, enfin servie, avec le quart qui avait été montré.
  const cadre = carte.querySelector(".cadre-quart");
  if (cadre && infos.imageEntiere) {
    const photo = el("div", `photo-entiere quart-${infos.quart}`);
    const image = el("img");
    image.alt = resultat.bonneReponse;
    image.src = `${SERVEUR}${infos.imageEntiere}`;
    photo.append(image, el("span", "repere-quart"));
    cadre.classList.remove("cache");
    cadre.replaceChildren(photo);
  }

  let message = `Raté — c'était ${resultat.bonneReponse}`;
  if (trouve === 2) message = "Modèle trouvé !";
  else if (trouve === 1) message = `Marque trouvée — c'était ${resultat.bonneReponse}`;
  else if (resultat.tempsEcoule) message = `Temps écoulé — c'était ${resultat.bonneReponse}`;
  annoncer(message.replace(" — ", ", "));

  const retour = el("div", "retour-reponse");
  retour.appendChild(el("span", `retour-texte ${trouve === 2 ? "gagne" : trouve === 1 ? "partiel" : "perdu"}`, message));
  if (trouve > 0) {
    const secondes = (resultat.dureeMs / 1000).toFixed(1).replace(".", ",");
    const points = el("span", "retour-points", `+${resultat.points} pts`);
    points.appendChild(el("span", "retour-bonus",
      ` ${trouve === 2 ? "modèle ×3" : "marque ×1"}, dont +${resultat.bonusRapidite} rapidité (${secondes} s)`));
    retour.appendChild(points);
    // Majuscules, accents et petites fautes ne coûtent rien : on montre
    // simplement la vraie écriture.
    if (ecrit !== resultat.bonneReponse) {
      retour.appendChild(el("span", "retour-ecriture", `Écriture exacte : ${resultat.bonneReponse}`));
    }
  } else if (ecrit) {
    retour.appendChild(el("span", "retour-ecriture", `Vous avez écrit : « ${ecrit} »`));
  }

  const boutons = el("div", "retour-actions");
  const suite = el("button", "btn btn-primary btn-suite", resultat.terminee ? "Voir le résultat" : "Question suivante");
  suite.type = "button";
  suite.addEventListener("click", async () => {
    if (resultat.terminee) {
      afficherResultat();
      return;
    }
    suite.disabled = true;
    try {
      const { question } = await api(`/parties/${partie.id}/question`, { method: "POST" });
      afficherQuestion(question);
    } catch (erreur) {
      toast(erreur.message, "erreur");
      suite.disabled = false;
    }
  });
  boutons.appendChild(suite);
  retour.appendChild(boutons);

  const zoneRetour = carte.querySelector(".zone-retour") || carte;
  zoneRetour.querySelector(".retour-attente")?.remove();
  zoneRetour.appendChild(retour);
  ajouterSuiteReponse(zoneRetour, resultat, carte);
  suite.focus({ preventScroll: true });
  retour.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/* Récapitulatif de fin : chaque question avec la bonne réponse et, en cas
   d'erreur, ce qui avait été choisi et le lien pour réviser la pièce. */
function construireRecapitulatif() {
  if (!partie.historique.length) return null;
  const liste = el("ol", "recap");
  partie.historique.forEach((ligne) => {
    // Impossible : la marque seule vaut une demi-réussite (½).
    const partielle = !ligne.correcte && ligne.trouve === 1;
    const item = el("li", `recap-ligne ${ligne.correcte ? "gagne" : partielle ? "partiel" : "perdu"}`);
    item.appendChild(el("span", "recap-marque", ligne.correcte ? "✓" : partielle ? "½" : "✗"));
    const texte = el("span", "recap-texte");
    texte.appendChild(el("strong", null, ligne.reponse));
    if (!ligne.correcte) {
      texte.appendChild(el("span", "recap-choix", ligne.choix ? ` — vous : ${ligne.choix}` : " — temps écoulé"));
    }
    item.appendChild(texte);
    if (!ligne.correcte && ligne.revision) {
      const lien = el("a", "recap-lien", "Réviser en 3D");
      lien.href = ligne.revision;
      lien.target = "_blank";
      lien.rel = "noopener";
      item.appendChild(lien);
    }
    liste.appendChild(item);
  });
  return liste;
}

function afficherResultat() {
  const zone = document.getElementById("zone-jeu");
  const reussite = pourcentage(partie.bonnes, partie.total);

  const carte = el("div", "carte-resultat");
  carte.appendChild(el("p", null, "Partie terminée"));
  // Terminologie : pas de points, le score est le nombre de bonnes réponses.
  carte.appendChild(el("div", "resultat-score", MODES[partie.mode]?.sansPoints
    ? `${partie.bonnes} / ${partie.total}` : `${partie.score} pts`));
  carte.appendChild(el("p", "resultat-detail",
    `${partie.bonnes} bonne${partie.bonnes > 1 ? "s" : ""} réponse${partie.bonnes > 1 ? "s" : ""} sur ${partie.total} — ${reussite} %`));

  let commentaire = "Il y a de la marge de progression.";
  if (reussite === 100) commentaire = "Sans faute. Impressionnant.";
  else if (reussite >= 80) commentaire = "Excellent résultat !";
  else if (reussite >= 50) commentaire = "Pas mal, continuez.";
  carte.appendChild(el("p", "resultat-detail", commentaire));


  const actions = el("div", "resultat-actions");
  const rejouer = el("button", "btn btn-primary", "Rejouer");
  rejouer.type = "button";
  rejouer.addEventListener("click", () => window.location.reload());
  actions.appendChild(rejouer);

  const classement = el("a", "btn btn-secondary", "Voir le classement");
  classement.href = "classement.html";
  actions.appendChild(classement);

  const accueil = el("a", "btn btn-secondary", "Changer d'épreuve");
  accueil.href = "index.html";
  actions.appendChild(accueil);

  carte.appendChild(actions);
  // Après les boutons, pour qu'ils restent visibles sans défiler.
  const recap = construireRecapitulatif();
  if (recap) carte.appendChild(recap);
  zone.replaceChildren(carte);
  window.scrollTo({ top: 0 });
}

/* Raccourcis clavier pendant une partie : 1 à 4 choisissent une réponse,
   Entrée passe à la question suivante (ou au résultat). */
function raccourcisJeu(evenement) {
  if (evenement.ctrlKey || evenement.altKey || evenement.metaKey || evenement.repeat) return;
  const cible = evenement.target;
  if (cible.closest && cible.closest("input, textarea, select, [contenteditable]")) return;

  const zone = document.getElementById("zone-jeu");
  if (/^[1-4]$/.test(evenement.key)) {
    const bouton = zone.querySelectorAll(".proposition")[Number(evenement.key) - 1];
    if (bouton && !bouton.disabled) {
      evenement.preventDefault();
      bouton.click();
    }
    return;
  }

  // Entrée sur un bouton déjà sélectionné : le navigateur le déclenche seul.
  if (evenement.key === "Enter" && !(cible instanceof HTMLButtonElement || cible instanceof HTMLAnchorElement)) {
    // Le bouton « Question suivante », pas « Réviser en 3D » placé avant lui.
    const suite = zone.querySelector(".retour-reponse .btn-suite");
    if (suite && !suite.disabled) {
      evenement.preventDefault();
      suite.click();
    }
  }
}

async function initJeu(promesseUtilisateur) {
  const zone = document.getElementById("zone-jeu");
  // La page d'entraînement a la même zone de jeu, gérée par initEntrainement.
  if (!zone || zone.hasAttribute("data-entrainement")) return;

  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const difficulte = params.get("difficulte") || "toutes";

  if (!MODES[mode]) {
    window.location.href = "index.html";
    return;
  }

  document.addEventListener("keydown", raccourcisJeu);

  const chargement = el("div", "carte-question");
  chargement.appendChild(el("div", "squelette", " "));
  zone.replaceChildren(creerEtatVide({
    icone: "⏳", titre: "Préparation de la partie", message: "Un instant...",
  }));

  let debut;
  try {
    [debut] = await Promise.all([
      api("/parties", { method: "POST", body: JSON.stringify({ mode, difficulte }) }),
      promesseUtilisateur,
    ]);
  } catch (erreur) {
    zone.replaceChildren(creerEtatVide({
      icone: "🚧",
      titre: "Partie impossible",
      message: erreur.message,
      statut: erreur.status,
      lien: "index.html",
      libelleLien: "Retour aux épreuves",
    }));
    return;
  }

  partie.id = debut.partieId;
  partie.mode = debut.mode;
  partie.score = 0;
  partie.bonnes = 0;
  partie.historique = [];
  partie.total = debut.question.total;

  document.title = `${debut.titre} — Auto Quiz`;
  document.getElementById("titre-jeu").textContent = `Partie : ${libelleMode(debut.mode)}`;
  afficherQuestion(debut.question);
}

/* ==========================================================================
   Entraînement : sans points ni chrono. Le serveur choisit l'épreuve (en
   alternance), le niveau (selon les réussites) et ramène les questions ratées.
   ========================================================================== */

const NIVEAUX = { 1: "facile", 2: "moyen", 3: "difficile" };
const entrainement = { modes: "toutes", seance: null, verrou: false, rappel: null };

/** Encadré « Dernière séance… », pour une séance quittée sans « Arrêter ».
    Montré au-dessus de la première question, puis oublié. */
function construireRappelSeance(rappel) {
  const { bonnes, ratees, aRevoir, fin } = rappel;
  const total = bonnes + ratees;
  const bloc = el("div", "rappel-seance");
  bloc.setAttribute("role", "status");
  const texte = el("p", null);
  texte.appendChild(el("strong", null, `Dernière séance${fin ? `, le ${dateCourte(fin)}` : ""} : `));
  texte.appendChild(document.createTextNode(
    `${bonnes} bonne${bonnes > 1 ? "s" : ""} réponse${bonnes > 1 ? "s" : ""} sur ${total}`
    + ` — ${aRevoir ? `${aRevoir} question${aRevoir > 1 ? "s" : ""} à revoir` : "aucune question à revoir"}.`));
  const fermer = el("button", "rappel-seance-fermer", "×");
  fermer.type = "button";
  fermer.setAttribute("aria-label", "Fermer");
  fermer.addEventListener("click", () => bloc.remove());
  bloc.append(texte, fermer);
  return bloc;
}

/** Ce qui attend la question après cette réponse, en une phrase (ou null). */
function texteDevenir(resultat) {
  const devenir = resultat.devenir || {};
  if (devenir.vientDetre) return "Apprise ! Elle ne reviendra plus en révision.";
  if (devenir.apprise) return null;
  if (!resultat.correcte) return `Elle reviendra dans ${devenir.dans} questions.`;
  const restantes = devenir.restantes;
  return `Elle reviendra dans ${devenir.dans} questions : encore ${restantes} `
    + `réussite${restantes > 1 ? "s" : ""} pour l'apprendre.`;
}

function afficherQuestionEntrainement(question) {
  const zone = document.getElementById("zone-jeu");
  entrainement.verrou = false;

  // Épreuve, numéro dans la séance, niveau de l'épreuve, « À revoir ».
  const niveau = (entrainement.seance?.niveaux || {})[question.mode] || 2;
  const barre = el("div", "barre-jeu barre-entrainement");
  const infos = el("div", "barre-entrainement-infos");
  infos.appendChild(el("span", null, `${libelleMode(question.mode)} · question ${question.numeroSeance}`));
  infos.appendChild(el("span", "etiquette niveau-entrainement", `Niveau ${NIVEAUX[niveau]}`));
  if (question.aRevoir) infos.appendChild(el("span", "etiquette a-revoir", "À revoir"));
  const arreter = el("button", "btn btn-secondary btn-arreter", "Arrêter");
  arreter.type = "button";
  arreter.addEventListener("click", afficherBilanEntrainement);
  barre.append(infos, arreter);

  // Les épreuves alternent : même place réservée pour toutes (ligne d'indice,
  // zone de retour haute), sinon la carte change de taille à chaque question.
  const carte = el("div", "carte-question disposition-jeu");
  carte.appendChild(el("p", "enonce", question.question));
  const indice = el("p", `indice-question${question.indice ? "" : " indice-vide"}`,
    question.indice ? `Indice : ${question.indice}` : "Indice");
  if (!question.indice) indice.setAttribute("aria-hidden", "true");
  carte.appendChild(indice);

  const corps = el("div", "corps-jeu");
  corps.appendChild(construireCadreImage(question));
  const colonne = el("div", "colonne-reponses");

  const propositions = el("div", "propositions");
  question.propositions.forEach((choix, index) => {
    const bouton = el("button", "proposition");
    bouton.type = "button";
    bouton.dataset.choix = choix;
    const touche = el("kbd", "touche", String(index + 1));
    touche.setAttribute("aria-hidden", "true");
    bouton.append(touche, el("span", "proposition-texte", choix));
    bouton.addEventListener("click", () => repondreEntrainement(choix, propositions, carte));
    propositions.appendChild(bouton);
  });
  colonne.appendChild(propositions);

  const zoneRetour = el("div", "zone-retour avec-astuce");
  zoneRetour.appendChild(el("p", "retour-attente", "Touches 1 à 4 pour répondre, Entrée pour continuer."));
  colonne.appendChild(zoneRetour);

  corps.appendChild(colonne);
  carte.appendChild(corps);

  zone.replaceChildren(barre, carte);
  placerFocusEnonce(carte);
  if (entrainement.rappel) {
    zone.insertBefore(construireRappelSeance(entrainement.rappel), barre);
    entrainement.rappel = null;
  }
  window.scrollTo({ top: 0 });
}

async function repondreEntrainement(choix, zonePropositions, carte) {
  if (entrainement.verrou) return;
  entrainement.verrou = true;

  let resultat;
  try {
    resultat = await api("/entrainement/reponse", { method: "POST", body: JSON.stringify({ choix }) });
  } catch (erreur) {
    toast(erreur.message, "erreur");
    entrainement.verrou = false;
    return;
  }
  entrainement.seance = resultat.seance;
  // Même petit jingle que dans les parties (il respecte « Couper le son »).
  jouerSon(resultat.correcte ? "bonne" : "mauvaise");

  if (resultat.niveau?.change) {
    const monte = resultat.niveau.change > 0;
    toast(`${libelleMode(resultat.mode)} : ${monte ? "vous passez au" : "retour au"} niveau ${NIVEAUX[resultat.niveau.niveau]}`,
      monte ? "succes" : "info");
  }
  if (resultat.badgeDebloque) {
    const { marque, palier } = resultat.badgeDebloque;
    const infos = PALIERS_BADGES[palier];
    toast(`${infos.icone} Badge ${infos.libelle.toLowerCase()} débloqué : ${marque} !`, "succes");
  }

  zonePropositions.querySelectorAll(".proposition").forEach((bouton) => {
    bouton.disabled = true;
    if (bouton.dataset.choix === resultat.bonneReponse) marquerProposition(bouton, "correcte");
    else if (bouton.dataset.choix === choix) marquerProposition(bouton, "incorrecte");
  });

  annoncer(resultat.correcte ? "Bonne réponse !" : `Raté, c'était ${resultat.bonneReponse}`);
  const retour = el("div", "retour-reponse");
  retour.appendChild(el("span", `retour-texte ${resultat.correcte ? "gagne" : "perdu"}`,
    resultat.correcte ? "Bonne réponse !" : `Raté — c'était ${resultat.bonneReponse}`));
  const devenir = texteDevenir(resultat);
  if (devenir) retour.appendChild(el("span", "retour-devenir", devenir));

  const boutons = el("div", "retour-actions");
  const suite = el("button", "btn btn-primary btn-suite", "Question suivante");
  suite.type = "button";
  suite.addEventListener("click", async () => {
    suite.disabled = true;
    try {
      const { question, seance } = await api("/entrainement/question", { method: "POST" });
      entrainement.seance = seance;
      afficherQuestionEntrainement(question);
    } catch (erreur) {
      toast(erreur.message, "erreur");
      suite.disabled = false;
    }
  });
  if (resultat.revision) {
    const reviser = el("a", "btn btn-secondary", "Réviser en 3D");
    reviser.href = resultat.revision;
    reviser.target = "_blank";
    reviser.rel = "noopener";
    boutons.appendChild(reviser);
  }
  boutons.appendChild(suite);
  retour.appendChild(boutons);

  const zoneRetour = carte.querySelector(".zone-retour") || carte;
  zoneRetour.querySelector(".retour-attente")?.remove();
  zoneRetour.appendChild(retour);
  ajouterSuiteReponse(zoneRetour, resultat, carte);

  suite.focus({ preventScroll: true });
  retour.scrollIntoView({ block: "nearest", behavior: defilement() });
}

async function afficherBilanEntrainement() {
  const zone = document.getElementById("zone-jeu");
  let bilan;
  try {
    // Arrêter clôt la séance : son bilan ne sera pas rappelé au retour.
    bilan = await api("/entrainement/arreter", { method: "POST" });
  } catch (erreur) {
    toast(erreur.message, "erreur");
    return;
  }

  const total = bilan.bonnes + bilan.ratees;
  const carte = el("div", "carte-resultat");
  carte.appendChild(el("p", null, "Séance terminée"));
  carte.appendChild(el("div", "resultat-score", `${bilan.bonnes} / ${total}`));
  carte.appendChild(el("p", "resultat-detail", total
    ? `${bilan.bonnes} bonne${bilan.bonnes > 1 ? "s" : ""} réponse${bilan.bonnes > 1 ? "s" : ""} — ${pourcentage(bilan.bonnes, total)} %`
    : "Aucune question répondue pendant cette séance."));

  // Niveau atteint dans chaque épreuve travaillée.
  const epreuves = entrainement.modes === "toutes" ? Object.keys(MODES) : [entrainement.modes];
  const niveaux = el("ul", "bilan-niveaux");
  for (const mode of epreuves) {
    const ligne = el("li");
    ligne.appendChild(el("span", null, libelleMode(mode)));
    ligne.appendChild(el("strong", null, `niveau ${NIVEAUX[bilan.niveaux[mode]] || "moyen"}`));
    niveaux.appendChild(ligne);
  }
  carte.appendChild(niveaux);

  carte.appendChild(el("p", "resultat-detail", bilan.aRevoir
    ? `${bilan.aRevoir} question${bilan.aRevoir > 1 ? "s" : ""} à revoir : elle${bilan.aRevoir > 1 ? "s" : ""} reviendr${bilan.aRevoir > 1 ? "ont" : "a"} à la prochaine séance.`
    : "Aucune question à revoir. Bravo !"));

  const actions = el("div", "resultat-actions");
  const reprendre = el("button", "btn btn-primary", "Reprendre l'entraînement");
  reprendre.type = "button";
  reprendre.addEventListener("click", () => window.location.reload());
  actions.appendChild(reprendre);
  const accueil = el("a", "btn btn-secondary", "Changer d'épreuve");
  accueil.href = "index.html";
  actions.appendChild(accueil);
  carte.appendChild(actions);

  zone.replaceChildren(carte);
  window.scrollTo({ top: 0 });
}

async function initEntrainement(promesseUtilisateur) {
  const zone = document.getElementById("zone-jeu");
  if (!zone || !zone.hasAttribute("data-entrainement")) return;

  const modes = new URLSearchParams(window.location.search).get("modes") || "toutes";
  entrainement.modes = modes === "toutes" || MODES[modes] ? modes : "toutes";

  // Les questions à revoir sont gardées par joueur : il faut un compte.
  const utilisateur = await promesseUtilisateur;
  if (!utilisateur) {
    const ici = `entrainement.html?modes=${entrainement.modes}`;
    window.location.href = `connexion.html?suivant=${encodeURIComponent(ici)}`;
    return;
  }

  document.addEventListener("keydown", raccourcisJeu);
  zone.replaceChildren(creerEtatVide({
    icone: "⏳", titre: "Préparation de l'entraînement", message: "Un instant...",
  }));

  try {
    const { question, seance, seancePrecedente } = await api("/entrainement", {
      method: "POST", body: JSON.stringify({ modes: entrainement.modes }),
    });
    entrainement.seance = seance;
    // Séance précédente quittée sans « Arrêter » : on en rappelle le bilan.
    entrainement.rappel = seancePrecedente ? { ...seancePrecedente, aRevoir: seance.aRevoir } : null;
    afficherQuestionEntrainement(question);
  } catch (erreur) {
    zone.replaceChildren(creerEtatVide({
      icone: "🚧",
      titre: "Entraînement impossible",
      message: erreur.message,
      lien: "index.html",
      libelleLien: "Retour aux épreuves",
    }));
  }
}

/* ==========================================================================
   Classement
   ========================================================================== */

let modeClassement = "";

/* Une ligne du classement. Sur téléphone, les colonnes « secondaires » sont
   masquées et leur contenu passe en petit sous le nom du joueur. */
function ligneClassement(ligne, rang, regions) {
  const tr = el("tr");
  const celluleRang = el("td");
  const medailles = ["or", "argent", "bronze"];
  celluleRang.appendChild(el("span", `rang ${medailles[rang - 1] || ""}`.trim(), String(rang)));
  tr.appendChild(celluleRang);
  const celluleJoueur = el("td", "cellule-joueur");
  const drapeau = creerDrapeau(ligne.region, regions);
  if (drapeau) celluleJoueur.appendChild(drapeau);
  celluleJoueur.appendChild(el("span", "nom-joueur", ligne.nom));
  const parties = `${ligne.parties_jouees} partie${ligne.parties_jouees > 1 ? "s" : ""}`;
  const bonnes = `${ligne.total_bonnes} bonne${ligne.total_bonnes > 1 ? "s" : ""} réponse${ligne.total_bonnes > 1 ? "s" : ""}`;
  celluleJoueur.appendChild(el("span", "detail-mobile", `${parties} · ${bonnes}`));
  tr.appendChild(celluleJoueur);
  if (ligne.moi) {
    tr.classList.add("ligne-moi");
    celluleJoueur.querySelector(".nom-joueur").after(el("span", "etiquette etiquette-moi", "vous"));
  }
  tr.appendChild(el("td", "cellule-score", `${ligne.meilleur_score} pts`));
  tr.appendChild(el("td", "col-secondaire", String(ligne.parties_jouees)));
  tr.appendChild(el("td", "col-secondaire", String(ligne.total_bonnes)));
  return tr;
}

async function chargerClassement() {
  const zone = document.getElementById("zone-classement");
  if (!zone) return;

  let lignes = [];
  let regions = [];
  try {
    [lignes, regions] = await Promise.all([
      api(`/classement${modeClassement ? `?mode=${modeClassement}` : ""}`),
      chargerRegions(),
    ]);
  } catch {
    lignes = [];
  }

  if (!lignes.length) {
    zone.replaceChildren(creerEtatVide({
      icone: "🏁",
      titre: "Aucun score enregistré",
      message: "Soyez la première personne à terminer une partie dans cette épreuve.",
      lien: "index.html",
      libelleLien: "Jouer maintenant",
    }));
    return;
  }

  // Sur téléphone, les colonnes « secondaires » sont masquées et leur
  // contenu passe en petit sous le nom du joueur : le tableau tient alors
  // dans la largeur de l'écran, sans défilement horizontal.
  const table = el("table", "table-classement");
  const entete = el("thead");
  const ligneEntete = el("tr");
  // Le rang n'a pas de libellé visible (les pastilles 1, 2, 3 suffisent à
  // l'œil), mais un lecteur d'écran doit pouvoir nommer la colonne.
  [["Rang", "visuellement-cache"], ["Joueur", ""], ["Meilleur score", ""], ["Parties", "col-secondaire"], ["Bonnes réponses", "col-secondaire"]]
    .forEach(([titre, classe]) => {
      const th = el("th", null);
      th.scope = "col";
      if (classe === "visuellement-cache") th.appendChild(el("span", classe, titre));
      else {
        if (classe) th.className = classe;
        th.textContent = titre;
      }
      ligneEntete.appendChild(th);
    });
  entete.appendChild(ligneEntete);
  table.appendChild(entete);

  const corps = el("tbody");
  lignes.forEach((ligne, index) => corps.appendChild(ligneClassement(ligne, index + 1, regions)));

  // Joueur connecté absent des 50 premiers : sa position, après « … ».
  if (lireJeton() && !lignes.some((ligne) => ligne.moi)) {
    try {
      const moi = await api(`/classement/moi${modeClassement ? `?mode=${modeClassement}` : ""}`);
      if (moi) {
        const separation = el("tr", "ligne-separation");
        const cellule = el("td", null, "…");
        cellule.colSpan = 5;
        separation.appendChild(cellule);
        corps.append(separation, ligneClassement(moi, moi.rang, regions));
      }
    } catch { /* pas de position à montrer */ }
  }
  table.appendChild(corps);

  const cadre = el("div", "table-wrapper");
  cadre.appendChild(table);
  zone.replaceChildren(cadre);
}

function initClassement() {
  const filtre = document.getElementById("filtre-mode");
  if (!filtre) return;

  // Les épreuves sans points n'ont pas de classement.
  const options = [["", "Toutes les épreuves"],
    ...Object.keys(MODES).filter((m) => !MODES[m].sansPoints).map((m) => [m, libelleMode(m)])];
  filtre.replaceChildren(...options.map(([cle, libelle]) => {
    const puce = el("button", "puce", libelle);
    puce.type = "button";
    puce.setAttribute("aria-pressed", String(cle === modeClassement));
    puce.addEventListener("click", () => {
      modeClassement = cle;
      filtre.querySelectorAll(".puce").forEach((autre, index) => {
        autre.setAttribute("aria-pressed", String(options[index][0] === cle));
      });
      chargerClassement();
    });
    return puce;
  }));

  chargerClassement();
}

/* ==========================================================================
   Profil
   ========================================================================== */

function carteStat(valeur, libelle) {
  const carte = el("div", "carte-stat");
  carte.appendChild(el("div", "carte-stat-valeur", valeur));
  carte.appendChild(el("div", "carte-stat-libelle", libelle));
  return carte;
}

/* Onglets du profil (Progression, Badges, Paramètres) : une seule partie à
   la fois, la page reste courte. L'onglet ouvert suit l'adresse
   (profil.html#badges), pour y revenir ou y envoyer un lien. Clavier :
   flèches gauche et droite, Début et Fin, comme des onglets classiques. */
function initOngletsProfil() {
  const liste = document.querySelector(".onglets-profil");
  if (!liste) return;
  const onglets = [...liste.querySelectorAll('[role="tab"]')];
  const nomDe = (onglet) => onglet.id.replace("onglet-", "");

  const ouvrir = (onglet, { focus = false, adresse = true } = {}) => {
    for (const autre of onglets) {
      const actif = autre === onglet;
      autre.setAttribute("aria-selected", String(actif));
      autre.tabIndex = actif ? 0 : -1;
      document.getElementById(autre.getAttribute("aria-controls")).hidden = !actif;
    }
    if (focus) onglet.focus();
    if (adresse) history.replaceState(null, "", `#${nomDe(onglet)}`);
  };

  onglets.forEach((onglet, i) => {
    onglet.addEventListener("click", () => ouvrir(onglet));
    onglet.addEventListener("keydown", (evenement) => {
      const cible = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: onglets.length - 1 }[evenement.key];
      if (cible === undefined) return;
      evenement.preventDefault();
      ouvrir(onglets[(cible + onglets.length) % onglets.length], { focus: true });
    });
  });

  const depuisAdresse = () => {
    const demande = onglets.find((o) => `#${nomDe(o)}` === location.hash);
    ouvrir(demande || onglets[0], { adresse: false });
  };
  window.addEventListener("hashchange", depuisAdresse);
  depuisAdresse();
}

async function initProfil(utilisateur) {
  const zone = document.getElementById("stats-globales");
  if (!zone) return;

  if (!utilisateur) {
    window.location.href = "connexion.html?suivant=profil.html";
    return;
  }

  document.getElementById("titre-profil").textContent = `Profil de ${utilisateur.nom}`;
  initOngletsProfil();
  initFormulaireRegion(utilisateur);
  initFormulairePseudonyme(utilisateur);
  initFormulaireMotDePasse(utilisateur);
  initFormulaireSuppression(utilisateur);
  initProgression();
  initBadges();

  let stats;
  try {
    stats = await api("/mes-statistiques");
  } catch {
    toast("Impossible de charger vos statistiques.", "erreur");
    return;
  }

  const global = stats.global_;
  document.getElementById("sous-titre-profil").textContent =
    global.parties ? `${global.parties} partie${global.parties > 1 ? "s" : ""} terminée${global.parties > 1 ? "s" : ""}`
                   : "Aucune partie terminée pour l'instant.";

  zone.replaceChildren(
    carteStat(String(global.meilleur), "meilleur score"),
    carteStat(String(global.parties), "parties jouées"),
    carteStat(`${pourcentage(global.bonnes, global.posees)} %`, "de réussite"),
    carteStat(String(global.bonnes), "bonnes réponses"),
  );

  const zoneModes = document.getElementById("stats-modes");
  if (!stats.parMode.length) {
    zoneModes.replaceChildren(creerEtatVide({
      icone: "🎯",
      titre: "Pas encore de partie terminée",
      message: "Lancez une épreuve pour voir vos statistiques apparaître ici.",
      lien: "index.html",
      libelleLien: "Jouer",
    }));
  } else {
    const grille = el("div", "grille-stats");
    stats.parMode.forEach((ligne) => {
      const carte = el("div", "carte-stat");
      // Terminologie : pas de points, on montre le taux de réussite.
      carte.appendChild(el("div", "carte-stat-valeur", MODES[ligne.mode]?.sansPoints
        ? `${pourcentage(ligne.bonnes, ligne.posees)} %` : `${ligne.meilleur} pts`));
      carte.appendChild(el("div", "carte-stat-libelle",
        `${libelleMode(ligne.mode)} — ${pourcentage(ligne.bonnes, ligne.posees)} % sur ${ligne.parties} partie(s)`));
      grille.appendChild(carte);
    });
    zoneModes.replaceChildren(grille);
  }

  const zoneRecentes = document.getElementById("parties-recentes");
  // Pas de partie : le titre seul, sans rien dessous, faisait vide.
  document.getElementById("titre-recentes").hidden = !stats.recentes.length;
  if (!stats.recentes.length) {
    zoneRecentes.replaceChildren();
    return;
  }

  const table = el("table");
  const entete = el("thead");
  const ligneEntete = el("tr");
  ["Épreuve", "Score", "Réussite", "Date"].forEach((t) => ligneEntete.appendChild(el("th", null, t)));
  entete.appendChild(ligneEntete);
  table.appendChild(entete);

  const corps = el("tbody");
  stats.recentes.forEach((ligne) => {
    const tr = el("tr");
    tr.appendChild(el("td", null, libelleMode(ligne.mode)));
    tr.appendChild(el("td", null, MODES[ligne.mode]?.sansPoints ? "sans points" : `${ligne.score} pts`));
    tr.appendChild(el("td", null,
      `${ligne.bonnes_reponses}/${ligne.nb_questions}`));
    tr.appendChild(el("td", null, dateCourte(ligne.date_fin)));
    corps.appendChild(tr);
  });
  table.appendChild(corps);

  const cadre = el("div", "table-wrapper");
  cadre.appendChild(table);
  zoneRecentes.replaceChildren(cadre);
}

/* Courbe de progression : en abscisse les parties dans l'ordre, en ordonnée
   leur score (difficulté et rapidité comprises). Les modèles rapportent
   1,5 fois plus : le sélecteur permet de suivre une épreuve seule. Dessinée en
   SVG, sans bibliothèque. */

const FILTRES_PROGRESSION = [
  ["tous", "Tous les modes"],
  ["logo", "Les logos"],
  ["modele", "Les modèles"],
  ["piece", "Les pièces"],
];

const FENETRE_MOYENNE = 5;
const NS_SVG = "http://www.w3.org/2000/svg";

function noeudSvg(balise, attributs = {}, classe = "") {
  const noeud = document.createElementNS(NS_SVG, balise);
  for (const [nom, valeur] of Object.entries(attributs)) noeud.setAttribute(nom, valeur);
  if (classe) noeud.setAttribute("class", classe);
  return noeud;
}

// Forme du point selon l'épreuve : rond, carré ou triangle, pour que la
// couleur ne soit jamais le seul moyen de les distinguer.
function formePoint(mode, x, y, r, classe) {
  if (mode === "modele") {
    return noeudSvg("rect", { x: x - r, y: y - r, width: 2 * r, height: 2 * r, rx: 1.5 }, classe);
  }
  if (mode === "piece") {
    const h = r * 1.25;
    return noeudSvg("path", { d: `M${x} ${y - h}L${x + h} ${y + h * 0.8}L${x - h} ${y + h * 0.8}Z` }, classe);
  }
  return noeudSvg("circle", { cx: x, cy: y, r }, classe);
}

// Moyenne des FENETRE_MOYENNE dernières parties, à partir de la 5e.
function moyenneGlissante(valeurs) {
  return valeurs.map((_, i) => {
    if (i < FENETRE_MOYENNE - 1) return null;
    const tranche = valeurs.slice(i - FENETRE_MOYENNE + 1, i + 1);
    return tranche.reduce((somme, v) => somme + v, 0) / tranche.length;
  });
}

function points(nombre) {
  return `${Math.round(nombre).toLocaleString("fr-FR")} pts`;
}

function libelleDifficulte(cle) {
  const trouvee = DIFFICULTES.find(([valeur]) => valeur === cle);
  return trouvee ? trouvee[1] : cle;
}

function pasGraduation(nombre) {
  return [1, 2, 5, 10, 20, 50, 100].find((pas) => nombre / pas <= 8) || 100;
}

function elementLegende(forme, texte) {
  const item = el("li");
  const icone = noeudSvg("svg", { width: 18, height: 12, "aria-hidden": "true" });
  icone.appendChild(forme);
  item.appendChild(icone);
  item.appendChild(document.createTextNode(texte));
  return item;
}

function dessinerProgression(zone, legende, parties, filtre) {
  const tous = filtre === "tous";
  const serie = tous ? parties : parties.filter((p) => p.mode === filtre);

  legende.replaceChildren();
  if (!serie.length) {
    zone.replaceChildren(creerEtatVide({
      icone: "📈",
      titre: tous ? "Pas encore de partie terminée" : `Aucune partie terminée pour ${libelleMode(filtre).toLowerCase()}`,
      message: "Terminez une partie pour voir votre courbe de progression.",
      lien: "index.html",
      libelleLien: "Jouer",
    }));
    return;
  }

  const scores = serie.map((p) => p.score);
  const moyennes = moyenneGlissante(scores);
  const avecMoyenne = serie.length >= FENETRE_MOYENNE;

  // Légende : les épreuves présentes (vue « Tous les modes »), puis la moyenne.
  if (tous) {
    Object.keys(MODES).filter((mode) => serie.some((p) => p.mode === mode)).forEach((mode) => {
      legende.appendChild(elementLegende(formePoint(mode, 9, 6, 4.5, `legende-forme serie-${mode}`), libelleMode(mode)));
    });
  }
  if (avecMoyenne) {
    legende.appendChild(elementLegende(
      noeudSvg("path", { d: "M0 6H18" }, "courbe-moyenne"),
      `Moyenne sur ${FENETRE_MOYENNE} parties`,
    ));
  }

  // Dimensions en pixels réels : le texte garde sa taille quelle que soit la largeur.
  const largeur = Math.max(280, Math.round(zone.clientWidth));
  const hauteur = largeur < 520 ? 220 : 260;
  const marge = { haut: 12, droite: 14, bas: 28, gauche: 48 };
  const utileL = largeur - marge.gauche - marge.droite;
  const utileH = hauteur - marge.haut - marge.bas;

  const maxScore = Math.max(...scores);
  const pasY = maxScore > 2000 ? 1000 : 500;
  const maxY = Math.max(pasY * 2, Math.ceil(maxScore / pasY) * pasY);
  const n = serie.length;
  const xDe = (i) => marge.gauche + (n === 1 ? utileL / 2 : (i * utileL) / (n - 1));
  const yDe = (v) => marge.haut + utileH - (v / maxY) * utileH;

  const dessin = noeudSvg("svg", {
    viewBox: `0 0 ${largeur} ${hauteur}`, width: largeur, height: hauteur,
    role: "img", tabindex: "0",
    "aria-label": `Score de vos ${n} dernières parties, de ${points(Math.min(...scores))} à ${points(maxScore)}. `
      + "Flèches gauche et droite pour parcourir les parties.",
  });

  // Grille horizontale et graduations des scores.
  for (let v = 0; v <= maxY; v += pasY) {
    dessin.appendChild(noeudSvg("line", { x1: marge.gauche, x2: largeur - marge.droite, y1: yDe(v), y2: yDe(v) }, "courbe-grille"));
    const texte = noeudSvg("text", { x: marge.gauche - 8, y: yDe(v) + 4, "text-anchor": "end" }, "courbe-axe-texte");
    texte.textContent = v.toLocaleString("fr-FR");
    dessin.appendChild(texte);
  }

  // Graduations des parties (numéro de partie).
  const pas = pasGraduation(n);
  serie.forEach((_, i) => {
    if (n > 1 && i !== 0 && (i + 1) % pas !== 0) return;
    const texte = noeudSvg("text", { x: xDe(i), y: hauteur - 8, "text-anchor": "middle" }, "courbe-axe-texte");
    texte.textContent = String(i + 1);
    dessin.appendChild(texte);
  });

  const trace = (valeurs) => valeurs
    .map((v, i) => (v === null ? null : `${xDe(i)} ${yDe(v)}`))
    .filter(Boolean)
    .map((p, i) => `${i ? "L" : "M"}${p}`).join("");

  // Un mode : ligne à sa couleur. Tous les modes : liaison neutre, la couleur
  // reste sur les points.
  if (n > 1) {
    dessin.appendChild(noeudSvg("path", { d: trace(scores) },
      tous ? "courbe-liaison" : `courbe-ligne serie-${filtre}`));
  }
  if (avecMoyenne) dessin.appendChild(noeudSvg("path", { d: trace(moyennes) }, "courbe-moyenne"));

  const repere = noeudSvg("line", { y1: marge.haut, y2: marge.haut + utileH }, "courbe-repere");
  dessin.appendChild(repere);

  const rayon = n > 60 ? 3.5 : 4.5;
  const marques = serie.map((p, i) => {
    const marque = formePoint(p.mode, xDe(i), yDe(p.score), rayon, `courbe-point serie-${p.mode}`);
    dessin.appendChild(marque);
    return marque;
  });

  // Bulle d'information : au survol, au doigt ou au clavier.
  const bulle = el("div", "bulle-courbe");
  bulle.hidden = true;
  let actif = -1;

  const montrer = (i) => {
    if (actif >= 0) marques[actif].classList.remove("actif");
    actif = i;
    const p = serie[i];
    marques[i].classList.add("actif");
    repere.setAttribute("x1", xDe(i));
    repere.setAttribute("x2", xDe(i));
    repere.classList.add("visible");

    const titre = el("div", "bulle-titre");
    const icone = noeudSvg("svg", { width: 12, height: 12, "aria-hidden": "true" });
    icone.appendChild(formePoint(p.mode, 6, 6, 4.5, `legende-forme serie-${p.mode}`));
    titre.appendChild(icone);
    titre.appendChild(document.createTextNode(`Partie ${i + 1} · ${libelleMode(p.mode)}`));
    bulle.replaceChildren(
      titre,
      el("strong", null, points(p.score)),
      el("div", null, `${p.bonnes_reponses}/${p.nb_questions} bonnes réponses`),
      el("div", null, `Difficulté : ${libelleDifficulte(p.difficulte).toLowerCase()}`),
      el("div", null, dateCourte(p.date_fin)),
    );
    if (moyennes[i] !== null) bulle.appendChild(el("div", null, `Moyenne : ${points(moyennes[i])}`));
    bulle.hidden = false;

    // Bulle à droite du point, ou à gauche si elle déborderait.
    const x = xDe(i);
    const gauche = x + 14 + bulle.offsetWidth > largeur ? x - 14 - bulle.offsetWidth : x + 14;
    const haut = Math.min(Math.max(0, yDe(p.score) - bulle.offsetHeight / 2), hauteur - bulle.offsetHeight);
    bulle.style.transform = `translate(${Math.max(0, gauche)}px, ${haut}px)`;
  };

  const cacher = () => {
    if (actif >= 0) marques[actif].classList.remove("actif");
    actif = -1;
    repere.classList.remove("visible");
    bulle.hidden = true;
  };

  // Partie la plus proche du pointeur en abscisse : la cible est toute la
  // colonne, pas seulement le petit point.
  const suivrePointeur = (evenement) => {
    const cadre = dessin.getBoundingClientRect();
    const x = ((evenement.clientX - cadre.left) / cadre.width) * largeur;
    const i = n === 1 ? 0 : Math.round(((x - marge.gauche) / utileL) * (n - 1));
    montrer(Math.min(n - 1, Math.max(0, i)));
  };
  // pointerdown : un simple appui du doigt ne déclenche pas pointermove.
  dessin.addEventListener("pointermove", suivrePointeur);
  dessin.addEventListener("pointerdown", suivrePointeur);
  dessin.addEventListener("pointerleave", cacher);
  dessin.addEventListener("blur", cacher);
  dessin.addEventListener("keydown", (evenement) => {
    if (evenement.key !== "ArrowLeft" && evenement.key !== "ArrowRight") return;
    evenement.preventDefault();
    const sens = evenement.key === "ArrowRight" ? 1 : -1;
    montrer(actif < 0 ? n - 1 : Math.min(n - 1, Math.max(0, actif + sens)));
  });

  zone.replaceChildren(dessin, bulle);
}

function resumeProgression(parties, filtre) {
  const serie = filtre === "tous" ? parties : parties.filter((p) => p.mode === filtre);
  if (!serie.length) return "";
  const nb = `${serie.length} partie${serie.length > 1 ? "s" : ""}`;
  if (serie.length < FENETRE_MOYENNE * 2) {
    return `${nb}. Meilleur score : ${points(Math.max(...serie.map((p) => p.score)))}.`;
  }
  const moyenne = (tranche) => tranche.reduce((s, p) => s + p.score, 0) / tranche.length;
  const recentes = moyenne(serie.slice(-FENETRE_MOYENNE));
  const avant = moyenne(serie.slice(-FENETRE_MOYENNE * 2, -FENETRE_MOYENNE));
  const ecart = Math.round(recentes - avant);
  const tendance = ecart === 0 ? "stable" : `${ecart > 0 ? "+" : "−"}${points(Math.abs(ecart))}`;
  return `${nb}. Moyenne des ${FENETRE_MOYENNE} dernières : ${points(recentes)} `
    + `(${tendance} par rapport aux ${FENETRE_MOYENNE} précédentes).`;
}

async function initProgression() {
  const zone = document.getElementById("courbe-progression");
  if (!zone) return;
  const legende = document.getElementById("legende-progression");
  const resume = document.getElementById("resume-progression");

  let parties;
  try {
    ({ parties } = await api("/ma-progression"));
  } catch {
    toast("Impossible de charger votre progression.", "erreur");
    return;
  }

  let filtre = "tous";
  const afficher = () => {
    resume.textContent = resumeProgression(parties, filtre);
    dessinerProgression(zone, legende, parties, filtre);
  };

  const zoneFiltre = document.getElementById("filtre-progression");
  zoneFiltre.replaceChildren(...FILTRES_PROGRESSION.map(([cle, libelle]) => {
    const puce = el("button", "puce", libelle);
    puce.type = "button";
    puce.setAttribute("aria-pressed", String(cle === filtre));
    puce.addEventListener("click", () => {
      filtre = cle;
      zoneFiltre.querySelectorAll(".puce").forEach((autre, index) => {
        autre.setAttribute("aria-pressed", String(FILTRES_PROGRESSION[index][0] === cle));
      });
      afficher();
    });
    return puce;
  }));

  afficher();

  // Redessine à la bonne largeur quand la fenêtre change de taille.
  let largeurConnue = zone.clientWidth;
  new ResizeObserver(() => {
    if (Math.abs(zone.clientWidth - largeurConnue) < 2) return;
    largeurConnue = zone.clientWidth;
    afficher();
  }).observe(zone);
}

/* Badges : un par marque du quiz des logos, en bronze, argent puis or selon
   le nombre de logos trouvés. Les seuils viennent du serveur. */

const PALIERS_BADGES = {
  bronze: { libelle: "Bronze", icone: "🥉" },
  argent: { libelle: "Argent", icone: "🥈" },
  or: { libelle: "Or", icone: "🥇" },
};

const FILTRES_BADGES = [
  ["tous", "Tous"],
  ["obtenus", "Obtenus"],
  ["a-debloquer", "À débloquer"],
];

/* Comme les images des questions, les logos ne sont pas publics : ils sont
   téléchargés avec le jeton du joueur, puis affichés. */
async function chargerLogoBadge(image, chemin) {
  try {
    const reponse = await fetch(`${SERVEUR}${chemin}`, { headers: { Authorization: lireJeton() } });
    if (!reponse.ok) return;
    image.src = URL.createObjectURL(await reponse.blob());
  } catch { /* logo absent : la médaille reste vide */ }
}

function carteBadge(badge) {
  const carte = el("article", `badge ${badge.palier ? `badge-${badge.palier}` : "badge-verrouille"}`);

  const medaille = el("div", "badge-medaille");
  if (badge.logo) {
    const logo = el("img");
    logo.alt = "";
    chargerLogoBadge(logo, badge.logo);
    medaille.appendChild(logo);
  } else {
    // Marque jamais trouvée : son logo la trahirait dans le quiz.
    medaille.appendChild(el("span", "badge-initiale", badge.marque.charAt(0)));
  }
  carte.appendChild(medaille);

  carte.appendChild(el("div", "badge-nom", badge.marque));
  carte.appendChild(el("div", "badge-palier",
    badge.palier ? PALIERS_BADGES[badge.palier].libelle : "À débloquer"));

  const jauge = el("div", "badge-jauge");
  const remplissage = el("div", "badge-jauge-remplissage");
  const cible = badge.prochain ? badge.prochain.seuil : badge.bonnes;
  remplissage.style.width = `${cible ? Math.min(100, (badge.bonnes / cible) * 100) : 0}%`;
  jauge.appendChild(remplissage);
  carte.appendChild(jauge);

  carte.appendChild(el("div", "badge-compte", badge.prochain
    ? `${badge.bonnes} / ${badge.prochain.seuil} vers ${PALIERS_BADGES[badge.prochain.nom].libelle.toLowerCase()}`
    : `${badge.bonnes} logos trouvés`));

  carte.title = `${badge.marque} : ${badge.bonnes} logo${badge.bonnes > 1 ? "s" : ""} trouvé${badge.bonnes > 1 ? "s" : ""}`;
  return carte;
}

async function initBadges() {
  const grille = document.getElementById("grille-badges");
  if (!grille) return;

  let donnees;
  try {
    donnees = await api("/mes-badges");
  } catch {
    toast("Impossible de charger vos badges.", "erreur");
    return;
  }

  const { badges, paliers } = donnees;
  const parPalier = (nom) => badges.filter((b) => b.palier === nom).length;
  const obtenus = badges.filter((b) => b.palier).length;
  const decompte = paliers.slice().reverse()
    .map((p) => `${PALIERS_BADGES[p.nom].icone} ${parPalier(p.nom)}`).join("   ");
  const regle = paliers
    .map((p) => `${PALIERS_BADGES[p.nom].libelle.toLowerCase()} à ${p.seuil}`).join(", ");
  document.getElementById("resume-badges").textContent =
    `${obtenus} badge${obtenus > 1 ? "s" : ""} sur ${badges.length} marques   ${decompte}. `
    + `Logos d'une même marque à trouver : ${regle}.`;

  // Les plus beaux d'abord : or, argent, bronze, puis les marques les plus
  // proches de leur prochain palier.
  const rang = { or: 3, argent: 2, bronze: 1 };
  const avancement = (b) => (b.prochain ? b.bonnes / b.prochain.seuil : 1);
  badges.sort((a, b) => (rang[b.palier] || 0) - (rang[a.palier] || 0)
    || avancement(b) - avancement(a) || a.marque.localeCompare(b.marque, "fr"));

  // Deux rangées seulement, puis « Voir les N badges » : 64 cartes d'un coup
  // allongeaient la page du profil pour rien.
  const bouton = el("button", "btn btn-secondary voir-badges");
  bouton.type = "button";
  grille.after(bouton);
  let deplie = false;
  const colonnes = () => getComputedStyle(grille).gridTemplateColumns.split(" ").filter(Boolean).length || 1;
  const replier = () => {
    const cartes = [...grille.querySelectorAll(".badge")];
    const limite = colonnes() * 2;
    cartes.forEach((carte, i) => { carte.hidden = !deplie && i >= limite; });
    bouton.hidden = cartes.length <= limite;
    bouton.textContent = deplie ? "Réduire" : `Voir les ${cartes.length} badges`;
    bouton.setAttribute("aria-expanded", String(deplie));
  };
  bouton.addEventListener("click", () => {
    deplie = !deplie;
    replier();
    if (!deplie) grille.scrollIntoView({ block: "nearest" });
  });
  new ResizeObserver(() => replier()).observe(grille);

  let filtre = "tous";
  const afficher = () => {
    deplie = false;
    const visibles = badges.filter((b) =>
      filtre === "tous" || (filtre === "obtenus" ? b.palier : !b.palier));
    if (!visibles.length) {
      grille.replaceChildren(creerEtatVide({
        icone: "🏅",
        titre: filtre === "obtenus" ? "Aucun badge pour l'instant" : "Tous les badges sont débloqués",
        message: filtre === "obtenus"
          ? `Trouvez ${paliers[0].seuil} fois le logo d'une même marque pour gagner son badge bronze.`
          : "Visez maintenant l'or pour chaque marque !",
        lien: filtre === "obtenus" ? "index.html" : null,
        libelleLien: "Jouer",
      }));
      bouton.hidden = true;
      return;
    }
    grille.replaceChildren(...visibles.map(carteBadge));
    replier();
  };

  const zoneFiltre = document.getElementById("filtre-badges");
  zoneFiltre.replaceChildren(...FILTRES_BADGES.map(([cle, libelle]) => {
    const puce = el("button", "puce", libelle);
    puce.type = "button";
    puce.setAttribute("aria-pressed", String(cle === filtre));
    puce.addEventListener("click", () => {
      filtre = cle;
      zoneFiltre.querySelectorAll(".puce").forEach((autre, index) => {
        autre.setAttribute("aria-pressed", String(FILTRES_BADGES[index][0] === cle));
      });
      afficher();
    });
    return puce;
  }));

  afficher();
}

function initFormulaireRegion(utilisateur) {
  const formulaire = document.getElementById("form-region");
  if (!formulaire) return;

  const select = formulaire.elements.region;
  remplirChoixRegion(select, utilisateur.region);

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    const bouton = formulaire.querySelector("button[type='submit']");
    bouton.disabled = true;
    try {
      const misAJour = await api("/moi", {
        method: "PATCH",
        body: JSON.stringify({ region: select.value }),
      });
      afficherDrapeauNav(misAJour.region);
      toast("Région enregistrée.", "succes");
    } catch (erreur) {
      toast(erreur.message, "erreur");
    }
    bouton.disabled = false;
  });
}

/* Section « Mon compte » du profil. Les modifications passent par l'API
   des comptes de PocketBase (collection users), dont les règles n'autorisent
   un joueur qu'à modifier son propre compte, et jamais son rôle. */
function initFormulairePseudonyme(utilisateur) {
  const formulaire = document.getElementById("form-pseudonyme");
  if (!formulaire) return;
  const champ = formulaire.elements.nom;
  champ.value = utilisateur.nom;

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    const nom = champ.value.trim();
    if (nom === utilisateur.nom) {
      toast("C'est déjà votre pseudonyme.");
      return;
    }
    const bouton = formulaire.querySelector("button[type='submit']");
    bouton.disabled = true;
    try {
      const compte = await api(`/api/collections/users/records/${utilisateur.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: nom }),
      });
      utilisateur.nom = compte.name;
      champ.value = compte.name;
      document.getElementById("titre-profil").textContent = `Profil de ${compte.name}`;
      toast("Pseudonyme changé.", "succes");
    } catch (erreur) {
      toast(erreur.message, "erreur");
    }
    bouton.disabled = false;
  });
}

/* Changer de mot de passe : PocketBase exige l'ancien, puis invalide toutes
   les sessions du compte (jetons). On se reconnecte aussitôt avec le nouveau
   mot de passe, pour que le joueur reste connecté sur cet appareil ; ses
   autres appareils, eux, sont déconnectés. */
function initFormulaireMotDePasse(utilisateur) {
  const formulaire = document.getElementById("form-mot-de-passe");
  if (!formulaire) return;
  const { actuel, nouveau, confirmation } = formulaire.elements;

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    if (nouveau.value !== confirmation.value) {
      toast("Les deux mots de passe ne correspondent pas.", "erreur");
      confirmation.focus();
      return;
    }
    if (nouveau.value === actuel.value) {
      toast("Le nouveau mot de passe doit être différent de l'actuel.", "erreur");
      nouveau.focus();
      return;
    }
    const bouton = formulaire.querySelector("button[type='submit']");
    bouton.disabled = true;
    try {
      const compte = await api(`/api/collections/users/records/${utilisateur.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          oldPassword: actuel.value,
          password: nouveau.value,
          passwordConfirm: confirmation.value,
        }),
      });
      await seConnecter(compte.email, nouveau.value);
      formulaire.reset();
      toast("Mot de passe changé.", "succes");
    } catch (erreur) {
      toast(erreur.message, "erreur");
    }
    bouton.disabled = false;
  });
}

/* Supprimer son compte. Irréversible : le bouton reste grisé tant que
   « SUPPRIMER » n'est pas tapé, et le mot de passe est vérifié par le serveur
   avant la suppression (une session restée ouverte ne suffit pas). Les
   parties, badges et données d'entraînement partent avec le compte
   (suppression en cascade). */
function initFormulaireSuppression(utilisateur) {
  const formulaire = document.getElementById("form-suppression");
  if (!formulaire) return;
  const { confirmation, motDePasse } = formulaire.elements;
  const bouton = formulaire.querySelector("button[type='submit']");
  confirmation.addEventListener("input", () => {
    bouton.disabled = confirmation.value.trim() !== "SUPPRIMER";
  });

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    if (confirmation.value.trim() !== "SUPPRIMER") return;
    bouton.disabled = true;
    try {
      const compte = await api(`/api/collections/users/records/${utilisateur.id}`);
      try {
        await api("/api/collections/users/auth-with-password", {
          method: "POST",
          body: JSON.stringify({ identity: compte.email, password: motDePasse.value }),
        });
      } catch {
        throw new Error("Mot de passe incorrect : le compte n'a pas été supprimé.");
      }
      await api(`/api/collections/users/records/${utilisateur.id}`, { method: "DELETE" });
    } catch (erreur) {
      toast(erreur.message, "erreur");
      bouton.disabled = false;
      return;
    }
    ecrireJeton("");
    messageDiffere("Votre compte a été supprimé. À bientôt !");
    window.location.href = "index.html";
  });
}

/* Message à afficher sur la page suivante, après une redirection (le toast
   de la page quittée disparaîtrait avec elle). */
function messageDiffere(texte) {
  try { sessionStorage.setItem("message_differe", texte); } catch { /* navigation privée */ }
}

function afficherMessageDiffere() {
  let texte = null;
  try {
    texte = sessionStorage.getItem("message_differe");
    sessionStorage.removeItem("message_differe");
  } catch { texte = null; }
  if (texte) toast(texte, "succes");
}

/* ==========================================================================
   Administration
   ========================================================================== */

/* Les images ne sont pas publiques (leur nom donnerait la réponse) : la
   vignette est téléchargée avec le jeton d'administrateur, puis affichée. */
/** Vrai si la vignette est chargée, ou s'il est inutile de réessayer. */
async function chargerVignette(image, questionId) {
  try {
    const reponse = await fetch(`${SERVEUR}/api/quiz/admin/questions/${questionId}/image`, {
      headers: { Authorization: lireJeton() },
    });
    if (reponse.status === 429) return false;
    if (!reponse.ok) return true;
    image.src = URL.createObjectURL(await reponse.blob());
  } catch { /* vignette absente, la ligne reste utilisable */ }
  return true;
}

/* Plus d'un millier de questions : charger toutes les vignettes d'un coup
   envoyait autant de requêtes, au-delà de la limite de l'API (429). Chaque
   vignette n'est donc demandée que si sa ligne reste à l'écran, six à la
   fois au plus ; une vignette déjà sortie de l'écran quand vient son tour attend
   qu'on y revienne, et une réponse 429 est retentée un peu plus tard. */
const vignettes = { visibles: new Set(), file: [], enCours: 0, observateur: null };

function vignetteDifferee(image, questionId) {
  image.dataset.question = questionId;
  if (!("IntersectionObserver" in window)) {
    chargerVignette(image, questionId);
    return;
  }
  if (!vignettes.observateur) {
    vignettes.observateur = new IntersectionObserver((entrees) => {
      for (const entree of entrees) {
        const image = entree.target;
        if (!entree.isIntersecting) {
          vignettes.visibles.delete(image);
          continue;
        }
        vignettes.visibles.add(image);
        // Seulement si la ligne reste à l'écran un quart de seconde : un
        // défilement rapide ne demande pas les centaines de lignes traversées.
        setTimeout(() => {
          if (vignettes.visibles.has(image) && !vignettes.file.includes(image)) {
            vignettes.file.push(image);
            traiterFileVignettes();
          }
        }, 250);
      }
    }, { rootMargin: "300px 0px" });
  }
  vignettes.observateur.observe(image);
}

function traiterFileVignettes() {
  while (vignettes.enCours < 6 && vignettes.file.length) {
    const image = vignettes.file.shift();
    if (!vignettes.visibles.has(image)) continue;
    vignettes.enCours++;
    chargerVignette(image, image.dataset.question).then((ok) => {
      vignettes.enCours--;
      if (ok) {
        vignettes.observateur.unobserve(image);
        vignettes.visibles.delete(image);
      } else {
        // Refusée (trop de requêtes) : nouvel essai dans deux secondes.
        setTimeout(() => {
          if (vignettes.visibles.has(image)) vignettes.file.push(image);
          traiterFileVignettes();
        }, 2000);
      }
      traiterFileVignettes();
    });
  }
}

/* La page d'administration garde toutes les questions en mémoire et
   redessine le tableau à chaque changement de filtre : un seul appel à l'API
   au chargement. */
const admin = {
  questions: [],
  filtres: { texte: "", mode: "", etat: "", difficulte: "" },
  // Tri : colonne et sens (1 croissant, -1 décroissant).
  tri: { cle: "mode", sens: 1 },
  page: 1,
  // Identifiants des questions cochées, gardés d'une page à l'autre.
  selection: new Set(),
  // Questions de la page affichée, pour la case « toute la page ».
  pageCourante: [],
};

// Lignes par page : plus de mille questions d'un bloc alourdissaient la page.
const ADMIN_PAR_PAGE = 50;

const ORDRE_MODES = Object.keys(MODES);

/* Valeur de tri de chaque colonne. Une question jamais posée n'a pas de taux
   de réussite : elle passe toujours en fin de liste. */
const CLES_TRI_ADMIN = {
  mode: (q) => ORDRE_MODES.indexOf(q.mode),
  reponse: (q) => sansAccents(q.reponse),
  difficulte: (q) => q.difficulte,
  posees: (q) => q.posees,
  reussite: (q) => tauxReussite(q),
  actif: (q) => (q.actif ? 1 : 0),
};

function trierQuestionsAdmin(liste) {
  const { cle, sens } = admin.tri;
  const valeur = CLES_TRI_ADMIN[cle];
  return liste.slice().sort((a, b) => {
    const va = valeur(a), vb = valeur(b);
    if (va === null && vb !== null) return 1;
    if (vb === null && va !== null) return -1;
    if (va < vb) return -sens;
    if (va > vb) return sens;
    // Même taux de réussite : la plus posée d'abord, son taux est plus fiable.
    if (cle === "reussite" && a.posees !== b.posees) return b.posees - a.posees;
    // À égalité, ordre alphabétique des réponses.
    return sansAccents(a.reponse).localeCompare(sansAccents(b.reponse), "fr");
  });
}

/* En-têtes cliquables : un bouton dans chaque <th> triable, et aria-sort
   pour les lecteurs d'écran. Un second clic inverse le sens. */
function initTriAdmin() {
  document.querySelectorAll("#section-questions th[data-tri]").forEach((th) => {
    const cle = th.dataset.tri;
    const bouton = el("button", "bouton-tri", th.textContent);
    bouton.type = "button";
    bouton.appendChild(el("span", "fleche-tri"));
    bouton.addEventListener("click", () => {
      // Premier clic : décroissant pour les nombres (les plus posées, les
      // mieux réussies d'abord), croissant pour le texte.
      if (admin.tri.cle === cle) admin.tri.sens = -admin.tri.sens;
      else admin.tri = { cle, sens: ["posees", "reussite", "actif"].includes(cle) ? -1 : 1 };
      admin.page = 1;
      afficherAdmin();
    });
    th.replaceChildren(bouton);
  });
}

function marquerTriAdmin() {
  document.querySelectorAll("#section-questions th[data-tri]").forEach((th) => {
    const actif = th.dataset.tri === admin.tri.cle;
    th.setAttribute("aria-sort", actif ? (admin.tri.sens > 0 ? "ascending" : "descending") : "none");
    const fleche = th.querySelector(".fleche-tri");
    if (fleche) fleche.textContent = actif ? (admin.tri.sens > 0 ? " ▲" : " ▼") : "";
  });
}

// Taux de réussite jugé assez fiable à partir de ce nombre de réponses.
const ADMIN_MIN_REPONSES = 5;

function sansAccents(texte) {
  return String(texte).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function questionsFiltrees() {
  const { texte, mode, etat, difficulte } = admin.filtres;
  const recherche = sansAccents(texte.trim());
  return admin.questions.filter((q) => (!recherche || sansAccents(q.reponse).includes(recherche))
    && (!mode || q.mode === mode)
    && (!etat || (etat === "recalibrer" ? !!alerteCalibrage(q) : (etat === "actives") === q.actif))
    && (!difficulte || q.difficulte === Number(difficulte)));
}

function tauxReussite(question) {
  return question.posees ? question.bonnes / question.posees : null;
}

/* Avertissement quand la réussite contredit la difficulté : une question
   « difficile » réussie 9 fois sur 10 est sans doute facile. Seulement avec
   assez de réponses pour que le taux veuille dire quelque chose. « cible » :
   la difficulté suggérée, celle qui fait disparaître l'avertissement. */
function alerteCalibrage(question) {
  const taux = tauxReussite(question);
  if (taux === null || question.posees < ADMIN_MIN_REPONSES) return null;
  if (taux >= 0.85 && question.difficulte > 1) return { classe: "trop-facile", texte: "Plus facile que prévu", cible: 1 };
  if (taux <= 0.25 && question.difficulte < 3) return { classe: "trop-dure", texte: "Plus dure que prévu", cible: 3 };
  return null;
}

function celluleReussite(question) {
  const td = el("td", "cellule-reussite");
  const taux = tauxReussite(question);
  if (taux === null) {
    td.appendChild(el("span", "texte-doux", "—"));
    return td;
  }
  td.appendChild(document.createTextNode(`${Math.round(taux * 100)} %`));
  td.appendChild(el("span", "texte-doux", ` (${question.bonnes}/${question.posees})`));
  const alerte = alerteCalibrage(question);
  if (alerte) td.appendChild(el("span", `etiquette alerte-calibrage ${alerte.classe}`, alerte.texte));
  return td;
}

function ligneQuestionAdmin(question) {
  const tr = el("tr");
  if (!question.actif) tr.classList.add("inactive");

  const celluleChoix = el("td", "colonne-choix");
  const choix = el("input");
  choix.type = "checkbox";
  choix.checked = admin.selection.has(question.id);
  choix.setAttribute("aria-label", `Sélectionner ${question.reponse}`);
  choix.addEventListener("change", () => {
    if (choix.checked) admin.selection.add(question.id);
    else admin.selection.delete(question.id);
    tr.classList.toggle("choisie", choix.checked);
    afficherSelectionAdmin();
  });
  tr.classList.toggle("choisie", choix.checked);
  celluleChoix.appendChild(choix);
  tr.appendChild(celluleChoix);

  const celluleImage = el("td");
  const vignette = el("img");
  vignette.alt = "";
  vignette.width = 64;
  // Terminologie : pas d'image, pas de requête.
  if (question.image) vignetteDifferee(vignette, question.id);
  celluleImage.appendChild(vignette);
  tr.appendChild(celluleImage);

  tr.appendChild(el("td", null, libelleMode(question.mode)));
  tr.appendChild(el("td", "cellule-reponse", question.reponse));

  const celluleDifficulte = el("td");
  const selection = el("select");
  selection.setAttribute("aria-label", `Difficulté de ${question.reponse}`);
  [[1, "Facile"], [2, "Moyen"], [3, "Difficile"]].forEach(([valeur, libelle]) => {
    const option = el("option", null, libelle);
    option.value = String(valeur);
    if (question.difficulte === valeur) option.selected = true;
    selection.appendChild(option);
  });
  selection.addEventListener("change", async () => {
    const precedente = question.difficulte;
    try {
      await api(`/admin/questions/${question.id}`, {
        method: "PATCH",
        body: JSON.stringify({ difficulte: Number(selection.value) }),
      });
      question.difficulte = Number(selection.value);
      toast("Difficulté mise à jour.", "succes");
      afficherAdmin();
    } catch (erreur) {
      toast(erreur.message, "erreur");
      selection.value = String(precedente);
    }
  });
  celluleDifficulte.appendChild(selection);
  tr.appendChild(celluleDifficulte);

  tr.appendChild(el("td", null, String(question.posees)));
  tr.appendChild(celluleReussite(question));
  tr.appendChild(el("td", "texte-doux", question.licence || "—"));

  const celluleActif = el("td");
  const bascule = el("input");
  bascule.type = "checkbox";
  bascule.checked = Boolean(question.actif);
  bascule.setAttribute("aria-label", `Activer ${question.reponse}`);
  bascule.addEventListener("change", async () => {
    try {
      await api(`/admin/questions/${question.id}`, {
        method: "PATCH",
        body: JSON.stringify({ actif: bascule.checked }),
      });
      question.actif = bascule.checked;
      tr.classList.toggle("inactive", !question.actif);
      afficherStatsAdmin();
      toast(bascule.checked ? "Question activée." : "Question désactivée.", "succes");
    } catch (erreur) {
      toast(erreur.message, "erreur");
      bascule.checked = !bascule.checked;
    }
  });
  celluleActif.appendChild(bascule);
  tr.appendChild(celluleActif);
  return tr;
}

function afficherStatsAdmin() {
  const zoneStats = document.getElementById("admin-stats");
  const actives = admin.questions.filter((q) => q.actif).length;
  const aRevoir = admin.questions.filter(alerteCalibrage).length;
  const parMode = {};
  admin.questions.forEach((q) => { parMode[q.mode] = (parMode[q.mode] || 0) + 1; });
  zoneStats.replaceChildren(
    carteStat(String(admin.questions.length), "questions au total"),
    carteStat(String(actives), "questions actives"),
    carteStat(String(aRevoir), "à recalibrer"),
    ...Object.entries(parMode).map(([mode, n]) => carteStat(String(n), libelleMode(mode))),
  );
}

function afficherAdmin() {
  const corps = document.getElementById("corps-questions");
  const liste = trierQuestionsAdmin(questionsFiltrees());
  marquerTriAdmin();
  const pages = Math.max(1, Math.ceil(liste.length / ADMIN_PAR_PAGE));
  admin.page = Math.min(admin.page, pages);
  const debut = (admin.page - 1) * ADMIN_PAR_PAGE;
  const page = liste.slice(debut, debut + ADMIN_PAR_PAGE);

  const total = `${liste.length} question${liste.length > 1 ? "s" : ""}`;
  document.getElementById("admin-compte").textContent = liste.length > ADMIN_PAR_PAGE
    ? `${debut + 1} à ${debut + page.length} sur ${total} (${admin.questions.length} en tout)`
    : `${total} sur ${admin.questions.length}`;
  afficherPaginationAdmin(pages);

  admin.pageCourante = page;
  admin.listeFiltree = liste;
  afficherSelectionAdmin();
  afficherBoutonRecalibrer(liste);
  if (!liste.length) {
    const tr = el("tr");
    const td = el("td", "admin-vide", "Aucune question ne correspond à ces filtres.");
    td.colSpan = 9;
    tr.appendChild(td);
    corps.replaceChildren(tr);
    return;
  }
  corps.replaceChildren(...page.map(ligneQuestionAdmin));
}

/* Barre d'actions groupées : visible dès qu'une question est cochée. */
function afficherSelectionAdmin() {
  const n = admin.selection.size;
  const barre = document.getElementById("admin-actions");
  barre.hidden = n === 0;
  document.getElementById("admin-selection").textContent =
    `${n} question${n > 1 ? "s" : ""} sélectionnée${n > 1 ? "s" : ""}`;
  const filtrees = admin.listeFiltree || [];
  const toutFiltre = document.getElementById("admin-tout-filtre");
  toutFiltre.hidden = !filtrees.length || filtrees.every((q) => admin.selection.has(q.id));
  toutFiltre.textContent = `Sélectionner les ${filtrees.length} questions filtrées`;

  const casePage = document.getElementById("admin-choix-page");
  const cochees = admin.pageCourante.filter((q) => admin.selection.has(q.id)).length;
  casePage.checked = cochees > 0 && cochees === admin.pageCourante.length;
  casePage.indeterminate = cochees > 0 && cochees < admin.pageCourante.length;
}

/* « libelle » : participe au singulier (« activée », « passée en facile ») ;
   accordé ici au nombre de questions. */
async function appliquerLotAdmin(modification, libelle) {
  const ids = [...admin.selection];
  try {
    await api("/admin/questions/lot", { method: "POST", body: JSON.stringify({ ids, ...modification }) });
  } catch (erreur) {
    toast(erreur.message, "erreur");
    return;
  }
  const choisies = new Set(ids);
  for (const q of admin.questions) {
    if (!choisies.has(q.id)) continue;
    if ("actif" in modification) q.actif = modification.actif;
    if ("difficulte" in modification) q.difficulte = modification.difficulte;
  }
  const pluriel = ids.length > 1;
  const accorde = pluriel ? libelle.replace(/^(\S+)/, "$1s") : libelle;
  toast(`${ids.length} question${pluriel ? "s" : ""} ${accorde}.`, "succes");
  admin.selection.clear();
  afficherStatsAdmin();
  afficherAdmin();
}

/* Bouton « Recalibrer », affiché avec le filtre « À recalibrer » : passe
   chaque question listée à la difficulté suggérée (Facile si elle est
   presque toujours réussie, Difficile si elle est presque toujours ratée).
   Les autres filtres (épreuve, difficulté, recherche) restent appliqués. */
function afficherBoutonRecalibrer(liste) {
  const bouton = document.getElementById("admin-recalibrer");
  const n = liste.length;
  bouton.hidden = admin.filtres.etat !== "recalibrer" || n === 0;
  bouton.textContent = n > 1 ? `Recalibrer les ${n} questions` : "Recalibrer la question";
}

async function recalibrerAdmin() {
  const parCible = new Map();
  for (const q of admin.listeFiltree || []) {
    const alerte = alerteCalibrage(q);
    if (!alerte) continue;
    if (!parCible.has(alerte.cible)) parCible.set(alerte.cible, []);
    parCible.get(alerte.cible).push(q);
  }
  const total = [...parCible.values()].reduce((somme, liste) => somme + liste.length, 0);
  if (!total) return;
  const detail = [...parCible].map(([cible, liste]) =>
    `${liste.length} en ${cible === 1 ? "Facile" : "Difficile"}`).join(", ");
  if (!window.confirm(`Recalibrer ${total} question${total > 1 ? "s" : ""} : ${detail} ?`)) return;

  const bouton = document.getElementById("admin-recalibrer");
  bouton.disabled = true;
  try {
    // Une requête par difficulté cible : chacune est tout ou rien côté serveur.
    for (const [cible, liste] of parCible) {
      await api("/admin/questions/lot", {
        method: "POST", body: JSON.stringify({ ids: liste.map((q) => q.id), difficulte: cible }),
      });
      liste.forEach((q) => { q.difficulte = cible; });
    }
    toast(`${total} question${total > 1 ? "s" : ""} recalibrée${total > 1 ? "s" : ""} (${detail}).`, "succes");
  } catch (erreur) {
    toast(erreur.message, "erreur");
  } finally {
    bouton.disabled = false;
    afficherStatsAdmin();
    afficherAdmin();
  }
}

function initActionsAdmin() {
  document.getElementById("admin-recalibrer").addEventListener("click", recalibrerAdmin);
  document.getElementById("admin-choix-page").addEventListener("change", (evenement) => {
    for (const q of admin.pageCourante) {
      if (evenement.target.checked) admin.selection.add(q.id);
      else admin.selection.delete(q.id);
    }
    afficherAdmin();
  });
  document.querySelector('[data-lot="activer"]').addEventListener("click",
    () => appliquerLotAdmin({ actif: true }, "activée"));
  document.querySelector('[data-lot="desactiver"]').addEventListener("click",
    () => appliquerLotAdmin({ actif: false }, "désactivée"));
  const difficulte = document.getElementById("admin-lot-difficulte");
  difficulte.addEventListener("change", () => {
    if (!difficulte.value) return;
    const libelle = difficulte.options[difficulte.selectedIndex].text.toLowerCase();
    appliquerLotAdmin({ difficulte: Number(difficulte.value) }, `passée en ${libelle}`);
    difficulte.value = "";
  });
  document.getElementById("admin-tout-filtre").addEventListener("click", () => {
    (admin.listeFiltree || []).forEach((q) => admin.selection.add(q.id));
    afficherAdmin();
  });
  document.getElementById("admin-vider-selection").addEventListener("click", () => {
    admin.selection.clear();
    afficherAdmin();
  });
}

function afficherPaginationAdmin(pages) {
  const nav = document.getElementById("admin-pagination");
  if (pages <= 1) {
    nav.replaceChildren();
    return;
  }
  const aller = (numero) => {
    admin.page = numero;
    afficherAdmin();
    document.querySelector(".table-admin").scrollIntoView({ block: "start", behavior: defilement() });
  };
  const bouton = (libelle, numero, desactive) => {
    const b = el("button", "btn btn-secondary", libelle);
    b.type = "button";
    b.disabled = desactive;
    b.addEventListener("click", () => aller(numero));
    return b;
  };
  nav.replaceChildren(
    bouton("← Précédente", admin.page - 1, admin.page === 1),
    el("span", "pagination-etat", `Page ${admin.page} / ${pages}`),
    bouton("Suivante →", admin.page + 1, admin.page === pages),
  );
}

function initFiltresAdmin() {
  const selectMode = document.getElementById("admin-filtre-mode");
  Object.keys(MODES).forEach((mode) => selectMode.appendChild(new Option(libelleMode(mode), mode)));

  const champs = {
    texte: document.getElementById("admin-recherche"),
    mode: selectMode,
    etat: document.getElementById("admin-filtre-etat"),
    difficulte: document.getElementById("admin-filtre-difficulte"),
  };
  for (const [cle, champ] of Object.entries(champs)) {
    champ.addEventListener(cle === "texte" ? "input" : "change", () => {
      admin.filtres[cle] = champ.value;
      admin.page = 1;
      afficherAdmin();
    });
  }
  document.getElementById("admin-reinitialiser").addEventListener("click", () => {
    for (const [cle, champ] of Object.entries(champs)) {
      champ.value = "";
      admin.filtres[cle] = "";
    }
    admin.page = 1;
    afficherAdmin();
  });
}

/* Onglet « Joueurs » : liste en lecture seule, recherche et tri. */
const joueursAdmin = { liste: [], texte: "", tri: { cle: "date_creation", sens: -1 }, regions: [] };

function afficherJoueursAdmin() {
  const recherche = sansAccents(joueursAdmin.texte.trim());
  const { cle, sens } = joueursAdmin.tri;
  const liste = joueursAdmin.liste
    .filter((j) => !recherche || sansAccents(`${j.nom} ${j.courriel}`).includes(recherche))
    .sort((a, b) => {
      const va = typeof a[cle] === "string" ? sansAccents(a[cle]) : a[cle];
      const vb = typeof b[cle] === "string" ? sansAccents(b[cle]) : b[cle];
      // Pas encore joué : toujours en fin de liste, quel que soit le sens.
      if (cle === "derniere_partie" && !va !== !vb) return va ? -1 : 1;
      return va < vb ? -sens : va > vb ? sens : 0;
    });

  document.getElementById("admin-compte-joueurs").textContent =
    `${liste.length} joueur${liste.length > 1 ? "s" : ""} sur ${joueursAdmin.liste.length}`;
  document.querySelectorAll("#section-joueurs th[data-tri]").forEach((th) => {
    const actif = th.dataset.tri === cle;
    th.setAttribute("aria-sort", actif ? (sens > 0 ? "ascending" : "descending") : "none");
    const fleche = th.querySelector(".fleche-tri");
    if (fleche) fleche.textContent = actif ? (sens > 0 ? " ▲" : " ▼") : "";
  });

  const corps = document.getElementById("corps-joueurs");
  if (!liste.length) {
    const tr = el("tr");
    const td = el("td", "admin-vide", "Aucun joueur ne correspond à cette recherche.");
    td.colSpan = 7;
    tr.appendChild(td);
    corps.replaceChildren(tr);
    return;
  }
  corps.replaceChildren(...liste.map((j) => {
    const tr = el("tr");
    const celluleNom = el("td", "cellule-joueur cellule-reponse");
    const drapeau = creerDrapeau(j.region, joueursAdmin.regions);
    if (drapeau) celluleNom.appendChild(drapeau);
    celluleNom.appendChild(document.createTextNode(j.nom));
    tr.appendChild(celluleNom);
    tr.appendChild(el("td", "texte-doux", j.courriel));
    tr.appendChild(el("td", null, j.role === "admin" ? "Administrateur" : "Membre"));
    tr.appendChild(el("td", null, dateCourte(j.date_creation)));
    tr.appendChild(el("td", null, String(j.parties)));
    tr.appendChild(el("td", null, j.parties ? `${j.meilleur_score} pts` : "—"));
    tr.appendChild(el("td", null, j.derniere_partie ? dateCourte(j.derniere_partie) : "—"));
    return tr;
  }));
}

async function chargerJoueursAdmin() {
  try {
    [joueursAdmin.liste, joueursAdmin.regions] = await Promise.all([api("/admin/utilisateurs"), chargerRegions()]);
  } catch (erreur) {
    toast(erreur.message, "erreur");
    return;
  }
  const actifs = joueursAdmin.liste.filter((j) => j.parties > 0).length;
  document.getElementById("admin-stats-joueurs").replaceChildren(
    carteStat(String(joueursAdmin.liste.length), "comptes"),
    carteStat(String(actifs), "ont terminé une partie"),
    carteStat(String(joueursAdmin.liste.filter((j) => j.role === "admin").length), "administrateurs"),
  );

  document.querySelectorAll("#section-joueurs th[data-tri]").forEach((th) => {
    const cle = th.dataset.tri;
    const bouton = el("button", "bouton-tri", th.textContent);
    bouton.type = "button";
    bouton.appendChild(el("span", "fleche-tri"));
    bouton.addEventListener("click", () => {
      if (joueursAdmin.tri.cle === cle) joueursAdmin.tri.sens = -joueursAdmin.tri.sens;
      else joueursAdmin.tri = { cle, sens: ["nom", "courriel", "role"].includes(cle) ? 1 : -1 };
      afficherJoueursAdmin();
    });
    th.replaceChildren(bouton);
  });
  document.getElementById("admin-recherche-joueur").addEventListener("input", (evenement) => {
    joueursAdmin.texte = evenement.target.value;
    afficherJoueursAdmin();
  });
  afficherJoueursAdmin();
}

/* Onglets Questions / Joueurs. L'onglet ouvert est gardé dans l'adresse
   (#joueurs) ; la liste des joueurs n'est chargée qu'à la première ouverture. */
function initOngletsAdmin() {
  const onglets = { questions: document.getElementById("onglet-questions"), joueurs: document.getElementById("onglet-joueurs") };
  let joueursCharges = false;
  const ouvrir = (nom) => {
    for (const [cle, onglet] of Object.entries(onglets)) {
      const actif = cle === nom;
      onglet.setAttribute("aria-selected", String(actif));
      onglet.tabIndex = actif ? 0 : -1;
      document.getElementById(`section-${cle}`).hidden = !actif;
    }
    history.replaceState(null, "", nom === "joueurs" ? "#joueurs" : location.pathname + location.search);
    if (nom === "joueurs" && !joueursCharges) {
      joueursCharges = true;
      chargerJoueursAdmin();
    }
  };
  for (const [cle, onglet] of Object.entries(onglets)) onglet.addEventListener("click", () => ouvrir(cle));
  // Clavier, comme des onglets classiques : flèches gauche / droite, Début
  // et Fin passent d'un onglet à l'autre (un seul est dans l'ordre de Tab).
  const cles = Object.keys(onglets);
  document.querySelector(".onglets-admin").addEventListener("keydown", (evenement) => {
    const actuel = cles.findIndex((cle) => onglets[cle] === document.activeElement);
    if (actuel === -1) return;
    const cible = { ArrowRight: actuel + 1, ArrowLeft: actuel - 1, Home: 0, End: cles.length - 1 }[evenement.key];
    if (cible === undefined) return;
    evenement.preventDefault();
    const cle = cles[(cible + cles.length) % cles.length];
    ouvrir(cle);
    onglets[cle].focus();
  });
  ouvrir(location.hash === "#joueurs" ? "joueurs" : "questions");
}

async function chargerAdmin() {
  const corps = document.getElementById("corps-questions");
  if (!corps) return;

  try {
    admin.questions = await api("/admin/questions");
  } catch (erreur) {
    toast(erreur.message, "erreur");
    admin.questions = [];
  }
  initFiltresAdmin();
  initTriAdmin();
  initActionsAdmin();
  initOngletsAdmin();
  afficherStatsAdmin();
  afficherAdmin();
}

function initAdmin(utilisateur) {
  const corps = document.getElementById("corps-questions");
  if (!corps) return;

  if (!utilisateur) {
    window.location.href = "connexion.html?suivant=admin.html";
    return;
  }
  if (utilisateur.role !== "admin") {
    window.location.href = "index.html";
    return;
  }
  chargerAdmin();
}

/* ==========================================================================
   Formulaires
   ========================================================================== */

async function seConnecter(courriel, motDePasse) {
  const reponse = await api("/api/collections/users/auth-with-password", {
    method: "POST",
    body: JSON.stringify({
      identity: String(courriel || "").trim().toLowerCase(),
      password: motDePasse,
    }),
  });
  ecrireJeton(reponse.token);
}

function initFormulaireConnexion() {
  const formulaire = document.getElementById("form-connexion");
  if (!formulaire) return;

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    const donnees = new FormData(formulaire);
    const bouton = formulaire.querySelector("button[type='submit']");
    bouton.disabled = true;

    try {
      await seConnecter(donnees.get("courriel"), donnees.get("mot-de-passe"));
      const suivant = destinationSure(new URLSearchParams(window.location.search).get("suivant"));
      window.location.href = suivant || "index.html";
    } catch (erreur) {
      afficherErreur("message-erreur", erreur.message);
      bouton.disabled = false;
    }
  });
}

function initFormulaireInscription() {
  const formulaire = document.getElementById("form-inscription");
  if (!formulaire) return;

  remplirChoixRegion(formulaire.elements.region, "");

  formulaire.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    const donnees = new FormData(formulaire);
    const bouton = formulaire.querySelector("button[type='submit']");
    bouton.disabled = true;

    try {
      const motDePasse = donnees.get("mot-de-passe");
      await api("/api/collections/users/records", {
        method: "POST",
        body: JSON.stringify({
          name: donnees.get("nom"),
          email: String(donnees.get("courriel") || "").trim().toLowerCase(),
          password: motDePasse,
          passwordConfirm: motDePasse,
          region: donnees.get("region") || "",
        }),
      });
      await seConnecter(donnees.get("courriel"), motDePasse);
      window.location.href = "index.html";
    } catch (erreur) {
      afficherErreur("message-erreur", erreur.message);
      bouton.disabled = false;
    }
  });
}

/* ==========================================================================
   Thème, menu, session
   ========================================================================== */

/* ==========================================================================
   Sons
   ========================================================================== */

/* Sons synthétisés par le navigateur (Web Audio) : pas de fichier à charger
   ni de licence à suivre. Le contexte audio n'est créé qu'au premier son,
   donc après un clic du joueur, comme l'exigent les navigateurs. */
let contexteAudio = null;

function sonCoupe() {
  try { return localStorage.getItem("son") === "coupe"; } catch { return false; }
}

function jouerNotes(notes) {
  if (sonCoupe()) return;
  const Contexte = window.AudioContext || window.webkitAudioContext;
  if (!Contexte) return;
  try {
    contexteAudio = contexteAudio || new Contexte();
    const debut = contexteAudio.currentTime;
    for (const { frequence, depart, duree, forme = "sine", volume = 0.12 } of notes) {
      const oscillateur = contexteAudio.createOscillator();
      const gain = contexteAudio.createGain();
      oscillateur.type = forme;
      oscillateur.frequency.value = frequence;
      // Attaque et fin en douceur : sans elles, chaque note claque.
      gain.gain.setValueAtTime(0, debut + depart);
      gain.gain.linearRampToValueAtTime(volume, debut + depart + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, debut + depart + duree);
      oscillateur.connect(gain).connect(contexteAudio.destination);
      oscillateur.start(debut + depart);
      oscillateur.stop(debut + depart + duree + 0.02);
    }
  } catch { /* pas de son, le jeu continue */ }
}

const SONS = {
  // Deux notes qui montent (do, sol).
  bonne: [
    { frequence: 523.25, depart: 0, duree: 0.14 },
    { frequence: 783.99, depart: 0.11, duree: 0.24 },
  ],
  // Deux notes graves qui descendent, plus rugueuses.
  mauvaise: [
    { frequence: 220, depart: 0, duree: 0.18, forme: "triangle", volume: 0.16 },
    { frequence: 164.81, depart: 0.15, duree: 0.3, forme: "triangle", volume: 0.16 },
  ],
};

function jouerSon(nom) {
  if (SONS[nom]) jouerNotes(SONS[nom]);
}

/* Bouton pour couper le son, à côté de celui du mode sombre. Créé ici plutôt
   que dans chaque page HTML : toutes les pages l'ont d'un coup. */
function initSon() {
  const theme = document.getElementById("bascule-theme");
  if (!theme) return;
  const bouton = el("button", "bouton-icone");
  bouton.type = "button";
  bouton.id = "bascule-son";

  // Les navigateurs bloquent le son jusqu'au premier clic ou à la première
  // touche sur la page (survoler ne compte pas). D'ici là, le son n'est pas
  // coupé mais « en attente » : l'icône le dit, au lieu d'afficher 🔊.
  const enAttente = () => !sonCoupe() && !contexteAudioPret();

  const afficher = () => {
    const coupe = sonCoupe();
    bouton.textContent = coupe ? "🔇" : enAttente() ? "🔈" : "🔊";
    // Libellé fixe, état dans aria-pressed : un lecteur d'écran annonce
    // « Couper le son, bouton enfoncé » quand le son est coupé. Changer aussi
    // le libellé donnait des annonces contradictoires.
    bouton.setAttribute("aria-pressed", String(coupe));
    bouton.setAttribute("aria-label", "Couper le son");
    bouton.title = coupe ? "Son coupé"
      : enAttente() ? "Son en attente : cliquez pour l'activer" : "Son activé";
    bouton.dataset.attente = String(enAttente());
  };

  bouton.addEventListener("click", () => {
    // En attente : ce clic débloque le son (écouteur du document, avant
    // celui-ci) ; il ne doit pas le couper en plus.
    if (bouton.dataset.attente === "true") {
      jouerSon("bonne");
      afficher();
      return;
    }
    const coupe = !sonCoupe();
    try {
      if (coupe) localStorage.setItem("son", "coupe");
      else localStorage.removeItem("son");
    } catch { /* navigation privée : le réglage ne survivra pas à la page */ }
    afficher();
    // Petit retour sonore quand on le remet.
    if (!coupe) jouerSon("bonne");
  });

  initAudioFeu(); // déjà fait par le logo, sans double écoute
  document.addEventListener("son-deverrouille", afficher);
  afficher();
  theme.before(bouton);
}

/* Easter egg : garder la souris plus de 5 secondes sur le compteur du logo.
   L'aiguille monte dans les tours, puis la barre de navigation prend feu.
   Souris seulement : un doigt ne « survole » pas. */
const EASTER_EGG = {
  attenteMs: 600,       // un survol bref garde le petit coup d'accélérateur habituel
  allumageMs: 5000,     // durée de survol avant l'embrasement
  driftS: 2.8,          // burn et drift : la voiture entre en glissant, lentement
  lancementS: 0.45,     // puis départ canon jusqu'au bord droit
  positionDrift: 0.14,  // fin du drift : bord gauche de la voiture, en fraction de la barre
  voiturePx: 96,        // largeur de la voiture (= attribut width du SVG)
};

/** Position de la voiture à l'instant t (s) du passage, dans une barre de
    « largeur » px : bord gauche x, inclinaison, étirement et flou de
    vitesse. Drift : arrivée qui ralentit, en tanguant et en tressautant.
    Lancement : position en u³, une accélération énorme. */
function positionVoiture(t, largeur) {
  const { driftS, lancementS, positionDrift, voiturePx } = EASTER_EGG;
  const depart = -voiturePx;
  const finDrift = positionDrift * largeur;
  if (t < driftS) {
    const u = t / driftS;
    return {
      x: depart + (finDrift - depart) * (1 - Math.pow(1 - u, 2.2)) + 3 * Math.sin(2 * Math.PI * 4.5 * t),
      angle: -2 + 4 * Math.sin(2 * Math.PI * 1.3 * t),
      etirement: 1,
      flou: 0,
    };
  }
  const u = Math.min(1, (t - driftS) / lancementS);
  return {
    x: finDrift + (largeur + 20 - finDrift) * u * u * u,
    angle: -4 * (1 - u),              // elle se cabre au départ
    etirement: 1 + 0.3 * u,
    flou: 2.5 * u,
  };
}

/** Un nuage de fumée du burn, craché par la roue arrière (à « x » px) :
    il part vers l'arrière, gonfle, monte ou déborde sous la barre, puis se
    dissipe. Supprimé à la fin de son animation. */
function souffletFumee(fumees, x) {
  const hasard = (min, max) => min + Math.random() * (max - min);
  const nuage = el("span", "fumee");
  nuage.style.setProperty("--x", `${x.toFixed(1)}px`);
  nuage.style.setProperty("--dx", `${hasard(-110, -30).toFixed(0)}px`);
  nuage.style.setProperty("--dy", `${hasard(-55, 40).toFixed(0)}px`);
  nuage.style.setProperty("--s", hasard(3, 6).toFixed(2));
  nuage.style.setProperty("--d", `${hasard(1.1, 1.9).toFixed(2)}s`);
  nuage.addEventListener("animationend", () => nuage.remove(), { once: true });
  fumees.appendChild(nuage);
}

/** Anime la voiture image par image et dessine les traces de feu derrière
    elle pendant le lancement. Renvoie une fonction qui arrête tout. */
function animerVoiture(entete) {
  const voiture = entete.querySelector(".voiture-feu");
  const sillons = entete.querySelectorAll(".sillon");
  const fumees = entete.querySelector(".fumees");
  let dernierNuage = -1;
  if (!voiture) return () => {};
  const { driftS, lancementS, positionDrift } = EASTER_EGG;
  const largeur = entete.clientWidth;
  const departFeu = positionDrift * largeur;
  const debut = performance.now();
  let image = 0;

  sillons.forEach((sillon) => { sillon.style.clipPath = "inset(0 100% 0 0)"; });
  // Point de départ du feu, pour le fondu des sillons et l'éclair d'allumage.
  entete.style.setProperty("--depart-feu", `${departFeu.toFixed(1)}px`);
  const eclair = entete.querySelector(".eclair-depart");
  if (eclair) eclair.classList.remove("actif");
  let allume = false;
  voiture.style.opacity = "1";

  const etape = (maintenant) => {
    const t = (maintenant - debut) / 1000;
    const p = positionVoiture(t, largeur);
    voiture.style.transform = `translateX(${p.x.toFixed(1)}px) rotate(${p.angle.toFixed(2)}deg) scaleX(${p.etirement.toFixed(3)})`;
    voiture.style.filter = `drop-shadow(0 2px 2px rgba(0, 0, 0, 0.35))${p.flou ? ` blur(${p.flou.toFixed(2)}px)` : ""}`;
    // Burn : la roue arrière (24 px du bord gauche) fume pendant tout le
    // drift et au tout début du départ.
    if (fumees && t < driftS + 0.12 && t - dernierNuage >= 0.03) {
      dernierNuage = t;
      souffletFumee(fumees, p.x + 24);
      souffletFumee(fumees, p.x + 18);
    }
    // Traces de feu : de l'endroit du départ jusqu'à l'arrière de la voiture.
    if (t >= driftS) {
      // Éclair d'allumage au moment où la voiture part.
      if (!allume && eclair) {
        allume = true;
        eclair.classList.add("actif");
      }
      const arriere = Math.min(largeur, Math.max(departFeu, p.x + 4));
      const clip = `inset(0 ${(largeur - arriere).toFixed(1)}px 0 ${departFeu.toFixed(1)}px)`;
      sillons.forEach((sillon) => { sillon.style.clipPath = clip; });
    }
    if (t < driftS + lancementS) image = requestAnimationFrame(etape);
    else voiture.style.opacity = "0";
  };
  image = requestAnimationFrame(etape);
  return () => {
    cancelAnimationFrame(image);
    voiture.style.opacity = "0";
  };
}

/** Les braises s'envolent des traces de feu, après le départ de la voiture. */
function programmerBraises(foyer) {
  foyer.querySelectorAll(".braise").forEach((braise) => {
    const fraction = Number(braise.dataset.x);
    const avantDepart = fraction < EASTER_EGG.positionDrift;
    // Pas de braise là où la voiture n'est pas partie (avant le départ).
    braise.style.visibility = avantDepart ? "hidden" : "";
    const retard = EASTER_EGG.driftS + fraction * EASTER_EGG.lancementS + Math.random() * 1.2;
    braise.style.setProperty("--a", `${retard.toFixed(2)}s`);
  });
}

/* Son de l'easter egg : synthétisé en direct (Web Audio API), aucun fichier.
   Les navigateurs n'autorisent le son qu'après un clic ou une touche dans la
   page (un survol ne suffit pas) : le contexte audio est donc créé, ou
   réveillé, au premier geste de l'utilisateur. Sans ce geste, l'animation se
   joue en silence. */
const audioFeu = { contexte: null };

function deverrouillerAudio() {
  const Contexte = window.AudioContext || window.webkitAudioContext;
  if (!Contexte) return;
  if (!audioFeu.contexte) {
    audioFeu.contexte = new Contexte();
    // Le bouton du son passe de « en attente » à « activé ».
    audioFeu.contexte.addEventListener("statechange",
      () => document.dispatchEvent(new Event("son-deverrouille")));
  }
  if (audioFeu.contexte.state === "suspended") audioFeu.contexte.resume().catch(() => {});
  chargerFichierSupra(audioFeu.contexte);
  chargerCoupsDeFeu(audioFeu.contexte);
  chargerFichierTurbo(audioFeu.contexte);
  preparerMoteurSupra();
}

/* Vraies détonations pour les pétarades : « Gunshots 8 » d'aradlaw,
   domaine public (Wikimedia Commons). Le fichier contient 6 coups ; on en
   joue un au hasard à chaque pétarade. */
const COUPS_DE_FEU = {
  chemin: "assets/sons/coups-de-feu.ogg",
  debuts: [0.16, 0.645, 1.46, 2.3, 3.12, 3.94], // début de chaque coup (s)
  duree: 0.42,
};

/** Décode le fichier une fois ; le tampon est gardé dans audioFeu.coups
    (null si le navigateur ne lit pas l'OGG : les pétarades synthétisées
    prennent alors le relais). */
function chargerCoupsDeFeu(contexte) {
  if (audioFeu.chargementCoups) return;
  audioFeu.chargementCoups = fetch(COUPS_DE_FEU.chemin, { cache: "force-cache" })
    .then((reponse) => (reponse.ok ? reponse.arrayBuffer() : null))
    .then((donnees) => (donnees ? contexte.decodeAudioData(donnees) : null))
    .then((tampon) => { audioFeu.coups = tampon; })
    .catch(() => { audioFeu.coups = null; });
}

/* Le moteur demande ~0,3 s de calcul : il est préparé à l'avance (après le
   premier clic, puis après chaque passage, pour qu'aucun ne sonne pareil),
   jamais au moment où la voiture part. */
function preparerMoteurSupra() {
  const contexte = audioFeu.contexte;
  if (!contexte || audioFeu.moteurPret) return;
  setTimeout(() => { audioFeu.moteurPret = genererMoteurSupra(contexte); }, 50);
}

/* Enregistrement facultatif : déposer un fichier dans pb_public/assets/sons/
   (licence à vérifier par celui qui l'ajoute) et passer « actif » à true. Il
   remplace alors la synthèse ; « debutS » saute le début du fichier (le
   moment fort doit tomber pendant la traversée). Désactivé par défaut : pas
   de requête vers un fichier absent (erreur 404 dans la console). */
const FICHIER_SUPRA = { actif: false, chemin: "assets/sons/supra.mp3", debutS: 0, volume: 0.8 };

/** Charge et décode le fichier une seule fois ; résout en null s'il manque. */
function chargerFichierSupra(contexte) {
  if (!FICHIER_SUPRA.actif) return Promise.resolve(null);
  if (!audioFeu.fichier) {
    audioFeu.fichier = fetch(FICHIER_SUPRA.chemin, { cache: "force-cache" })
      .then((reponse) => (reponse.ok ? reponse.arrayBuffer() : null))
      .then((donnees) => (donnees ? contexte.decodeAudioData(donnees) : null))
      .catch(() => null);
  }
  return audioFeu.fichier;
}

/** Joue l'enregistrement pendant la traversée, de gauche à droite, avec un
    fondu de sortie. */
function jouerFichierSupra(contexte, tampon, t0, sortieGenerale = contexte.destination) {
  const traversee = SON_SUPRA.sortie;
  const duree = Math.min(tampon.duration - FICHIER_SUPRA.debutS, traversee + 1.2);
  const source = contexte.createBufferSource();
  source.buffer = tampon;
  const volume = contexte.createGain();
  volume.gain.setValueAtTime(FICHIER_SUPRA.volume, t0);
  volume.gain.setValueAtTime(FICHIER_SUPRA.volume, t0 + duree - 0.6);
  volume.gain.linearRampToValueAtTime(0, t0 + duree);
  const panoramique = contexte.createStereoPanner ? contexte.createStereoPanner() : contexte.createGain();
  if (panoramique.pan) {
    panoramique.pan.setValueAtTime(-0.8, t0);
    panoramique.pan.linearRampToValueAtTime(0.8, t0 + traversee);
  }
  source.connect(volume).connect(panoramique).connect(sortieGenerale);
  source.start(t0, FICHIER_SUPRA.debutS, duree);
}

function initAudioFeu() {
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, deverrouillerAudio, { once: true, capture: true });
  }
}

/** Contexte audio prêt à jouer, ou null (pas encore de geste, ou pas de Web Audio). */
function contexteAudioPret() {
  const contexte = audioFeu.contexte;
  return contexte && contexte.state === "running" ? contexte : null;
}

// Moments clés de la traversée, en secondes depuis le départ de la voiture.
const SON_SUPRA = {
  rupteur: 0.3,                                        // burn : le régime bute sur le rupteur
  lancement: EASTER_EGG.driftS,                        // départ canon
  sortie: EASTER_EGG.driftS + EASTER_EGG.lancementS,   // sortie à droite, pied levé
  fin: EASTER_EGG.driftS + EASTER_EGG.lancementS + 0.8, // le son s'éteint
  crissement: EASTER_EGG.driftS + 0.15,                // les pneus crissent pendant tout le burn
  echoTunnel: 0.45,     // part du son envoyée dans l'écho de tunnel (0 = sec)
  // « Pop and bang » pendant le burn, puis deux coups au lever de pied.
  petarades: [
    ...[0.15, 0.21, 0.29, 0.37, 0.43, 0.52, 0.6, 0.69, 0.78, 0.9].map((f) => f * EASTER_EGG.driftS),
    EASTER_EGG.driftS + EASTER_EGG.lancementS + 0.12,
    EASTER_EGG.driftS + EASTER_EGG.lancementS + 0.25,
  ],
};

/** Bruit blanc de « duree » secondes (souffle, claquements). */
function bruitBlanc(contexte, duree) {
  const tampon = contexte.createBuffer(1, Math.ceil(contexte.sampleRate * duree), contexte.sampleRate);
  const donnees = tampon.getChannelData(0);
  for (let i = 0; i < donnees.length; i++) donnees[i] = Math.random() * 2 - 1;
  const source = contexte.createBufferSource();
  source.buffer = tampon;
  return source;
}

/** Crissement des pneus au démarrage, soupape de décharge au passage de
    vitesse, puis pétarades. */
function jouerBruitsSupra(contexte, t0, sortie) {
  // Crissement : bruit filtré sur deux bandes aiguës, qui vibre (les pneus
  // accrochent et décrochent) une vingtaine de fois par seconde.
  const duree = SON_SUPRA.crissement;
  const pneus = bruitBlanc(contexte, duree + 0.1);
  const vibration = contexte.createGain();
  vibration.gain.value = 0.6;
  const lfo = contexte.createOscillator();
  lfo.frequency.value = 22;
  const amplitudeLfo = contexte.createGain();
  amplitudeLfo.gain.value = 0.4;
  lfo.connect(amplitudeLfo).connect(vibration.gain);
  lfo.start(t0);
  lfo.stop(t0 + duree + 0.1);
  const gainPneus = contexte.createGain();
  gainPneus.gain.setValueAtTime(0.0001, t0);
  gainPneus.gain.exponentialRampToValueAtTime(0.11, t0 + 0.06);
  gainPneus.gain.setValueAtTime(0.11, t0 + duree * 0.7);
  gainPneus.gain.exponentialRampToValueAtTime(0.0001, t0 + duree);
  for (const [frequence, q] of [[2800, 7], [3600, 9]]) {
    const bande = contexte.createBiquadFilter();
    bande.type = "bandpass";
    bande.frequency.setValueAtTime(frequence, t0);
    bande.frequency.linearRampToValueAtTime(frequence * 0.9, t0 + duree);
    bande.Q.value = q;
    pneus.connect(bande).connect(vibration);
  }
  vibration.connect(gainPneus).connect(sortie);
  pneus.start(t0);

  // « Pschit » : souffle filtré qui retombe.
  const souffle = bruitBlanc(contexte, 0.35);
  const filtreSouffle = contexte.createBiquadFilter();
  filtreSouffle.type = "bandpass";
  filtreSouffle.frequency.setValueAtTime(3200, t0 + SON_SUPRA.sortie);
  filtreSouffle.frequency.exponentialRampToValueAtTime(1400, t0 + SON_SUPRA.sortie + 0.3);
  filtreSouffle.Q.value = 0.9;
  const gainSouffle = contexte.createGain();
  gainSouffle.gain.setValueAtTime(0.0001, t0 + SON_SUPRA.sortie);
  gainSouffle.gain.exponentialRampToValueAtTime(0.09, t0 + SON_SUPRA.sortie + 0.02);
  gainSouffle.gain.exponentialRampToValueAtTime(0.0001, t0 + SON_SUPRA.sortie + 0.33);
  souffle.connect(filtreSouffle).connect(gainSouffle).connect(sortie);
  souffle.start(t0 + SON_SUPRA.sortie);

  // Pétarades enregistrées : un coup au hasard, un peu plus aigu ou plus
  // grave et plus ou moins fort à chaque fois.
  const coups = audioFeu.coups;
  if (coups) {
    for (const instant of SON_SUPRA.petarades) {
      const source = contexte.createBufferSource();
      source.buffer = coups;
      source.playbackRate.value = 0.85 + Math.random() * 0.35;
      const gain = contexte.createGain();
      gain.gain.value = 0.35 + Math.random() * 0.25;
      source.connect(gain).connect(sortie);
      const debut = COUPS_DE_FEU.debuts[Math.floor(Math.random() * COUPS_DE_FEU.debuts.length)];
      source.start(t0 + instant, Math.max(0, debut - 0.005), COUPS_DE_FEU.duree);
    }
    return;
  }

  // À défaut : pétarades synthétisées, un claquement sec (bruit court,
  // aigus) et une détonation grave qui retombe très vite.
  for (const instant of SON_SUPRA.petarades) {
    const t = t0 + instant;
    const claquement = bruitBlanc(contexte, 0.06);
    const filtreClaquement = contexte.createBiquadFilter();
    filtreClaquement.type = "highpass";
    filtreClaquement.frequency.value = 700;
    const gainClaquement = contexte.createGain();
    gainClaquement.gain.setValueAtTime(0.3, t);
    gainClaquement.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    claquement.connect(filtreClaquement).connect(gainClaquement).connect(sortie);
    claquement.start(t);

    const coup = contexte.createOscillator();
    coup.type = "sine";
    coup.frequency.setValueAtTime(140, t);
    coup.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    const gainCoup = contexte.createGain();
    gainCoup.gain.setValueAtTime(0.35, t);
    gainCoup.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    coup.connect(gainCoup).connect(sortie);
    coup.start(t);
    coup.stop(t + 0.13);
  }
}

/** Grosse flamme à l'échappement à chaque pétarade (avec ou sans son). */
function programmerDetonations(entete) {
  const echappement = entete.querySelector(".voiture-echappement");
  if (!echappement) return () => {};
  const minuteries = SON_SUPRA.petarades.map((instant) => setTimeout(() => {
    echappement.classList.add("detonation");
    setTimeout(() => echappement.classList.remove("detonation"), 90);
  }, instant * 1000));
  return () => minuteries.forEach(clearTimeout);
}

/** Courbe de saturation (plus « k » est grand, plus le son est rugueux). */
function courbeSaturation(k) {
  const n = 1024;
  const courbe = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    courbe[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return courbe;
}

/** Régime (tr/min) à l'instant t de la traversée : 2 800 -> 7 400, rupteur,
    passage de la seconde (chute à 5 200), remontée à 7 000, puis 6 000 en
    s'éloignant. Interpolation exponentielle, comme un vrai moteur qui
    prend ses tours. */
function regimeSupra(t) {
  const { rupteur, lancement, sortie, fin } = SON_SUPRA;
  const points = [
    [0, 3800], [rupteur, 7300], [lancement, 7300],
    [lancement + 0.06, 6300], [sortie, 8300], [fin, 6200],
  ];
  for (let i = 1; i < points.length; i++) {
    const [t1, r1] = points[i - 1];
    const [t2, r2] = points[i];
    if (t <= t2) return r1 * Math.pow(r2 / r1, Math.max(0, (t - t1) / (t2 - t1)));
  }
  return points[points.length - 1][1];
}

/** Son du moteur calculé explosion par explosion, pour éviter le côté
    « synthétiseur » des oscillateurs parfaitement réguliers. Un 6 cylindres
    en ligne explose 3 fois par tour (régime / 20 par seconde). Chaque
    explosion = coup de pression + résonance de l'échappement + souffle de
    combustion. Chaque cylindre a sa propre force, chaque explosion varie
    de ±15 % et le régime flotte un peu : c'est ce qui donne le hurlement
    d'un 6 en ligne plutôt qu'un bourdonnement. */
function genererMoteurSupra(contexte) {
  const taux = contexte.sampleRate;
  const { rupteur, lancement, sortie, fin } = SON_SUPRA;
  const n = Math.ceil(taux * (fin + 0.05));
  const tampon = contexte.createBuffer(1, n, taux);
  const son = tampon.getChannelData(0);
  const cylindres = [1, 0.9, 1.07, 0.94, 1.04, 0.88];
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.87;
  const longueur = Math.floor(taux * 0.016);
  let phase = 0;
  let allumage = 0;
  // Rupteur : paquets d'explosions coupées puis allumées, de longueurs au
  // hasard (le « brap-brap » d'un moteur qui bute en haut).
  let coupees = 0;
  let allumees = 0;

  for (let i = 0; i < n; i++) {
    const t = i / taux;
    // Le régime n'est jamais parfaitement stable.
    const flottement = 1 + 0.006 * Math.sin(2 * Math.PI * 4.3 * t) + 0.004 * Math.sin(2 * Math.PI * 11.7 * t + 1);
    const regime = regimeSupra(t) * flottement;
    phase += regime / 20 / taux;
    if (phase < 1) continue;
    phase -= 1;
    const cylindre = allumage++ % 6;
    if (t >= rupteur && t < lancement) {
      if (coupees > 0) { coupees--; continue; }
      if (allumees > 0) allumees--;
      else {
        coupees = 3 + Math.floor(Math.random() * 4) - 1;
        allumees = 2 + Math.floor(Math.random() * 4);
        continue;
      }
    }
    // Pied levé après la sortie : explosions bien plus faibles.
    const leve = t >= sortie && t < sortie + 0.15;
    const force = cylindres[cylindre] * (leve ? 0.3 : 1) * (1 + 0.15 * gauss());
    const decalage = Math.floor(Math.random() * taux * 0.0004);
    const resonance = 480 + regime * 0.05 + Math.random() * 80;
    for (let j = 0; j < longueur; j++) {
      const k = i + decalage + j;
      if (k >= n) break;
      const tt = j / taux;
      const pression = (tt / 0.0008) * Math.exp(1 - tt / 0.0008);
      const echappement = Math.sin(2 * Math.PI * resonance * tt) * Math.exp(-tt / 0.0045);
      const souffle = (Math.random() * 2 - 1) * Math.exp(-tt / 0.0025);
      son[k] += force * (0.5 * pression + 0.4 * echappement + 0.22 * souffle);
    }
  }

  let maximum = 0;
  for (let i = 0; i < n; i++) maximum = Math.max(maximum, Math.abs(son[i]));
  if (maximum) for (let i = 0; i < n; i++) son[i] /= maximum;
  return tampon;
}

/** Moteur 6 cylindres en ligne turbo qui traverse de gauche à droite.
    Fréquence d'allumage = régime / 20 (3 explosions par tour). Renvoie le
    nœud de sortie (panoramique), pour y brancher les autres bruits. */
function jouerMoteurSupra(contexte, t0, sortieGenerale = contexte.destination) {
  const { rupteur, lancement, sortie, fin } = SON_SUPRA;

  // Sortie : volume général, puis position gauche-droite qui suit la voiture
  // (à gauche pendant le burn, puis elle file vers la droite). Sans
  // panoramique stéréo (vieux navigateurs), le son reste au centre.
  const panoramique = contexte.createStereoPanner ? contexte.createStereoPanner() : contexte.createGain();
  if (panoramique.pan) {
    panoramique.pan.setValueAtTime(-0.9, t0);
    panoramique.pan.linearRampToValueAtTime(-0.55, t0 + lancement);
    panoramique.pan.linearRampToValueAtTime(0.9, t0 + sortie);
  }
  panoramique.connect(sortieGenerale);

  const volume = contexte.createGain();
  volume.gain.setValueAtTime(0.0001, t0);
  volume.gain.exponentialRampToValueAtTime(0.16, t0 + 0.08);
  // Départ canon : plein gaz.
  volume.gain.setValueAtTime(0.16, t0 + lancement);
  volume.gain.exponentialRampToValueAtTime(0.21, t0 + lancement + 0.1);
  volume.gain.setValueAtTime(0.21, t0 + sortie);
  volume.gain.exponentialRampToValueAtTime(0.0001, t0 + fin);
  volume.connect(panoramique);

  // Le filtre s'ouvre avec les tours : plus aigu et plus agressif en haut.
  const filtre = contexte.createBiquadFilter();
  filtre.type = "lowpass";
  filtre.Q.value = 1.2;
  filtre.frequency.setValueAtTime(1600, t0);
  filtre.frequency.exponentialRampToValueAtTime(4600, t0 + rupteur);
  filtre.frequency.setValueAtTime(4600, t0 + lancement);
  filtre.frequency.exponentialRampToValueAtTime(2600, t0 + lancement + 0.06);
  filtre.frequency.exponentialRampToValueAtTime(5600, t0 + sortie);
  filtre.frequency.exponentialRampToValueAtTime(1800, t0 + fin);
  filtre.connect(volume);

  const saturation = contexte.createWaveShaper();
  saturation.curve = courbeSaturation(3);
  saturation.connect(filtre);

  // Le son du moteur, explosion par explosion (voir genererMoteurSupra), puis
  // l'échappement : on retire la composante continue, on donne du corps vers
  // 150 Hz et du mordant vers 850 Hz.
  const moteur = contexte.createBufferSource();
  // Moteur préparé à l'avance ; à défaut (premier passage trop tôt), calculé ici.
  moteur.buffer = audioFeu.moteurPret || genererMoteurSupra(contexte);
  audioFeu.moteurPret = null;
  if (contexte === audioFeu.contexte) setTimeout(preparerMoteurSupra, 3000);
  const continu = contexte.createBiquadFilter();
  continu.type = "highpass";
  continu.frequency.value = 35;
  const corps = contexte.createBiquadFilter();
  corps.type = "peaking";
  corps.frequency.value = 150;
  corps.Q.value = 0.9;
  corps.gain.value = 6;
  const mordant = contexte.createBiquadFilter();
  mordant.type = "peaking";
  mordant.frequency.value = 850;
  mordant.Q.value = 1.2;
  mordant.gain.value = 4;
  const niveau = contexte.createGain();
  niveau.gain.value = 1.4;
  moteur.connect(continu).connect(corps).connect(mordant).connect(niveau).connect(saturation);
  moteur.start(t0);

  // Turbo : un souffle filtré étroit qui monte avec la pression (plus
  // naturel qu'un son pur), avec une trace de sifflement. Il charge pendant
  // le départ canon et se coupe au lever de pied (soupape de décharge).
  const hauteurTurbo = (parametre) => {
    parametre.setValueAtTime(1500, t0);
    parametre.setValueAtTime(1500, t0 + lancement);
    parametre.exponentialRampToValueAtTime(6000, t0 + sortie);
  };
  const enveloppeTurbo = (parametre, maximum) => {
    parametre.setValueAtTime(0.0001, t0);
    parametre.setValueAtTime(0.0001, t0 + lancement);
    parametre.exponentialRampToValueAtTime(maximum, t0 + sortie);
    parametre.exponentialRampToValueAtTime(0.0001, t0 + sortie + 0.05);
  };
  const souffleTurbo = bruitBlanc(contexte, fin + 0.05);
  const bandeTurbo = contexte.createBiquadFilter();
  bandeTurbo.type = "bandpass";
  bandeTurbo.Q.value = 14;
  hauteurTurbo(bandeTurbo.frequency);
  const gainSouffleTurbo = contexte.createGain();
  enveloppeTurbo(gainSouffleTurbo.gain, 0.09);
  souffleTurbo.connect(bandeTurbo).connect(gainSouffleTurbo).connect(panoramique);
  souffleTurbo.start(t0);
  const sifflement = contexte.createOscillator();
  sifflement.type = "sine";
  hauteurTurbo(sifflement.frequency);
  const gainSifflement = contexte.createGain();
  enveloppeTurbo(gainSifflement.gain, 0.005);
  sifflement.connect(gainSifflement).connect(panoramique);
  sifflement.start(t0);
  sifflement.stop(t0 + fin + 0.05);

  return panoramique;
}

/** Écho de tunnel : réponse impulsionnelle générée (échos nets sur les
    parois entre 25 et 110 ms, puis traîne qui décroît en ~1,6 s), passée
    dans une réverbération par convolution. Renvoie l'entrée de l'écho. */
function creerEchoTunnel(contexte, sortieGenerale = contexte.destination) {
  const taux = contexte.sampleRate;
  const duree = 1.8;
  const reponse = contexte.createBuffer(2, Math.ceil(taux * duree), taux);
  for (let canal = 0; canal < 2; canal++) {
    const donnees = reponse.getChannelData(canal);
    for (let i = 0; i < donnees.length; i++) {
      const t = i / taux;
      donnees[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.4) * 0.5;
    }
    // Premiers échos sur les parois, un peu différents à gauche et à droite.
    for (const [retard, force] of [[0.025, 0.9], [0.048, 0.7], [0.075, 0.55], [0.11, 0.4]]) {
      donnees[Math.floor((retard + canal * 0.004) * taux)] += force;
    }
  }
  const convolution = contexte.createConvolver();
  convolution.buffer = reponse;
  // Un tunnel en béton garde surtout les basses et les médiums.
  const sourdine = contexte.createBiquadFilter();
  sourdine.type = "lowpass";
  sourdine.frequency.value = 3500;
  const dosage = contexte.createGain();
  dosage.gain.value = SON_SUPRA.echoTunnel;
  convolution.connect(sourdine).connect(dosage).connect(sortieGenerale);
  return convolution;
}

/** Fait rugir la voiture, si le son est déverrouillé. */
/** Fait rugir la voiture. Tout le son du passage passe par un volume
    général : la fonction renvoyée l'éteint en fondu (souris qui quitte le
    logo pendant l'animation), même si le son n'a pas encore démarré. */
function jouerSonSupra() {
  let coupe = false;
  let couper = () => { coupe = true; };
  (async () => {
    // Respecte le bouton « Couper le son » de la barre de navigation.
    if (sonCoupe()) return;
    const contexte = contexteAudioPret();
    if (!contexte) return;
    // Le fichier est déjà chargé depuis le premier clic : pas d'attente ici.
    const tampon = await chargerFichierSupra(contexte);
    if (coupe) return; // la souris est partie pendant le chargement
    const sortieGenerale = contexte.createGain();
    sortieGenerale.connect(contexte.destination);
    couper = () => fondreAuSilence(contexte, sortieGenerale);
    const t0 = contexte.currentTime + 0.02;
    if (tampon) {
      jouerFichierSupra(contexte, tampon, t0, sortieGenerale);
      return;
    }
    const sortie = jouerMoteurSupra(contexte, t0, sortieGenerale);
    jouerBruitsSupra(contexte, t0, sortie);
    if (SON_SUPRA.echoTunnel > 0) sortie.connect(creerEchoTunnel(contexte, sortieGenerale));
  })();
  return () => couper();
}

/* ---- Turbo qui se charge pendant que l'aiguille monte ----
   Entre le début du survol et l'arrivée de la voiture, l'aiguille du
   compteur monte pendant 4,4 s sans un bruit. Le turbo se charge pendant
   ce temps : un sifflement de plus en plus aigu et un souffle d'air, qui
   suivent la courbe de l'aiguille (elle accélère de plus en plus, comme le
   turbo qui prend de la pression). */
const CHARGE_TURBO = {
  // Mêmes valeurs que la transition CSS de l'aiguille (.logo.regime-monte).
  dureeS: 4.4,
  courbe: [0.55, 0, 0.9, 0.6],
  sifflement: [900, 4200],   // Hz, du début à la fin de la charge
  souffle: [500, 3400],      // Hz, bande du souffle d'air
  regime: [38, 105],         // Hz, grondement du moteur (ralenti → haut régime)
};

/** Courbe de Bézier CSS (x1, y1, x2, y2) échantillonnée en n points : pour
    chaque instant (x de 0 à 1), l'avancement y. Même calcul que le
    navigateur pour cubic-bezier(), par dichotomie sur x. */
function echantillonnerBezier([x1, y1, x2, y2], n) {
  const coord = (a, b, u) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  return Array.from({ length: n }, (_, i) => {
    const x = i / (n - 1);
    let bas = 0, haut = 1;
    for (let k = 0; k < 30; k++) {
      const milieu = (bas + haut) / 2;
      if (coord(x1, x2, milieu) < x) bas = milieu; else haut = milieu;
    }
    return coord(y1, y2, (bas + haut) / 2);
  });
}

/** Valeur qui suit la courbe de l'aiguille entre debut et fin, de t0 à
    t0 + dureeS. */
function suivreAiguille(parametre, debut, fin, t0, dureeS) {
  const courbe = echantillonnerBezier(CHARGE_TURBO.courbe, 64).map((y) => debut + (fin - debut) * y);
  parametre.setValueAtTime(debut, t0);
  parametre.setValueCurveAtTime(Float32Array.from(courbe), t0, dureeS);
}

/** Joue la charge du turbo sur « sortie », de t0 à t0 + dureeS. */
function jouerChargeTurbo(contexte, t0, sortie, dureeS = CHARGE_TURBO.dureeS) {
  const { sifflement, souffle } = CHARGE_TURBO;
  const extinction = contexte.createGain();
  extinction.connect(sortie);
  sortie = extinction;

  // Sifflement : un son pur qui monte, discret, avec un léger vibrato (les
  // aubes de la turbine ne tournent jamais parfaitement rond).
  const son = contexte.createOscillator();
  son.type = "sine";
  suivreAiguille(son.frequency, sifflement[0], sifflement[1], t0, dureeS);
  const vibrato = contexte.createOscillator();
  vibrato.frequency.value = 7;
  const ampleurVibrato = contexte.createGain();
  ampleurVibrato.gain.value = 12;
  vibrato.connect(ampleurVibrato).connect(son.frequency);
  const volumeSon = contexte.createGain();
  suivreAiguille(volumeSon.gain, 0.0001, 0.045, t0, dureeS);
  son.connect(volumeSon).connect(sortie);

  // Souffle : du bruit blanc dans une bande étroite qui monte aussi, de plus
  // en plus fort (l'air aspiré par le turbo).
  const air = bruitBlanc(contexte, dureeS + 0.4);
  const bande = contexte.createBiquadFilter();
  bande.type = "bandpass";
  bande.Q.value = 9;
  suivreAiguille(bande.frequency, souffle[0], souffle[1], t0, dureeS);
  const volumeAir = contexte.createGain();
  suivreAiguille(volumeAir.gain, 0.0001, 0.11, t0, dureeS);
  air.connect(bande).connect(volumeAir).connect(sortie);

  // Moteur : un grondement grave qui prend des tours avec l'aiguille.
  const moteur = contexte.createOscillator();
  moteur.type = "sawtooth";
  suivreAiguille(moteur.frequency, CHARGE_TURBO.regime[0], CHARGE_TURBO.regime[1], t0, dureeS);
  const etouffe = contexte.createBiquadFilter();
  etouffe.type = "lowpass";
  etouffe.Q.value = 2;
  suivreAiguille(etouffe.frequency, 220, 900, t0, dureeS);
  const volumeMoteur = contexte.createGain();
  suivreAiguille(volumeMoteur.gain, 0.02, 0.09, t0, dureeS);
  moteur.connect(etouffe).connect(volumeMoteur).connect(sortie);

  // À l'arrivée de la voiture, la charge s'efface en 0,2 s sous le son du
  // passage, au lieu de s'arrêter net (clic).
  const fin = t0 + dureeS;
  // Le fondu passe par son propre volume : posé sur les volumes qui suivent
  // déjà l'aiguille, le navigateur le refuse (il chevauche leur courbe).
  extinction.gain.setTargetAtTime(0, fin, 0.06);
  for (const source of [son, vibrato, air, moteur]) {
    source.start(t0);
    source.stop(fin + 0.4);
  }
}

/* Vrai turbo : fin de montée en régime d'une Peugeot 406 Turbo, puis le
   « pschitt » de sa dump valve (nick7100, CC BY 3.0, voir le README). Le
   fichier dure 2,7 s : il démarre en fin de montée de l'aiguille, pour que
   le « pschitt » tombe pile à l'arrivée de la voiture. */
const FICHIER_TURBO = {
  chemin: "assets/sons/turbo.mp3",
  pschittS: 1.68, // instant du « pschitt » dans le fichier
  volume: 0.45,   // le fichier est normalisé fort : on le baisse (~ -7 dB)
};

/** Décode le fichier une fois (audioFeu.turbo) ; null s'il manque ou si le
    navigateur ne le lit pas : la charge synthétisée prend alors le relais. */
function chargerFichierTurbo(contexte) {
  if (audioFeu.chargementTurbo) return;
  audioFeu.chargementTurbo = fetch(FICHIER_TURBO.chemin, { cache: "force-cache" })
    .then((reponse) => (reponse.ok ? reponse.arrayBuffer() : null))
    .then((donnees) => (donnees ? contexte.decodeAudioData(donnees) : null))
    .then((tampon) => { audioFeu.turbo = tampon; })
    .catch(() => { audioFeu.turbo = null; });
}

/** Joue le vrai turbo : t0 est le début de la montée de l'aiguille. */
function jouerFichierTurbo(contexte, tampon, t0, sortie) {
  const arrivee = (EASTER_EGG.allumageMs - EASTER_EGG.attenteMs) / 1000;
  const source = contexte.createBufferSource();
  source.buffer = tampon;
  const volume = contexte.createGain();
  volume.gain.value = FICHIER_TURBO.volume;
  source.connect(volume).connect(sortie);
  source.start(t0 + Math.max(0, arrivee - FICHIER_TURBO.pschittS));
}

/** Lance la charge du turbo, si le son est permis et déverrouillé. La
    fonction renvoyée l'éteint en fondu (souris qui quitte le logo). */
function chargerTurbo() {
  if (sonCoupe()) return () => {};
  const contexte = contexteAudioPret();
  if (!contexte) return () => {};
  const sortieGenerale = contexte.createGain();
  sortieGenerale.connect(contexte.destination);
  const t0 = contexte.currentTime + 0.02;
  if (audioFeu.turbo) jouerFichierTurbo(contexte, audioFeu.turbo, t0, sortieGenerale);
  else jouerChargeTurbo(contexte, t0, sortieGenerale);
  return () => fondreAuSilence(contexte, sortieGenerale);
}

/** Fondu vers le silence en ~0,6 s, puis le passage est débranché : les
    sons programmés pour plus tard ne s'entendent plus. */
function fondreAuSilence(contexte, sortieGenerale) {
  const maintenant = contexte.currentTime;
  const volume = sortieGenerale.gain;
  volume.cancelScheduledValues(maintenant);
  volume.setValueAtTime(volume.value, maintenant);
  volume.setTargetAtTime(0, maintenant, 0.15); // ~95 % du chemin en 0,45 s
  setTimeout(() => sortieGenerale.disconnect(), 900);
}

/** Rangée de flammes au bas de l'en-tête, créée au premier embrasement.
    Chaque flamme a sa taille et son rythme, pour un feu moins régulier. */
function creerFlammes(entete) {
  let foyer = entete.querySelector(".flammes");
  if (foyer) return foyer;
  foyer = el("div", "flammes");
  foyer.setAttribute("aria-hidden", "true");
  const hasard = (min, max) => min + Math.random() * (max - min);
  // Deux sillons, un par rangée de pneus, couverts de flammèches couchées
  // par la vitesse. Chaque flammèche a sa taille et son rythme.
  for (const cote of ["arriere", "avant"]) {
    const sillon = el("div", `sillon sillon-${cote}`);
    const nombre = 44;
    for (let i = 0; i < nombre; i++) {
      const flammeche = el("span", "flammeche");
      flammeche.style.setProperty("--x", `${((i + hasard(0, 1)) / nombre) * 100}%`);
      // Quelques grandes langues parmi des flammèches plus basses.
      const grande = Math.random() < 0.25;
      flammeche.style.setProperty("--l", `${grande ? hasard(34, 54) : hasard(18, 32)}px`);
      flammeche.style.setProperty("--h", `${grande ? hasard(26, 38) : hasard(10, 20)}px`);
      flammeche.style.setProperty("--d", `${hasard(0.18, 0.4)}s`);
      flammeche.style.setProperty("--r", `${-hasard(0, 0.4)}s`);
      sillon.appendChild(flammeche);
    }
    foyer.appendChild(sillon);
  }
  // Éclair d'allumage, au point de départ du feu.
  foyer.appendChild(el("span", "eclair-depart"));
  // Braises : de petites étincelles qui montent en dérivant et s'éteignent.
  for (let i = 0; i < 24; i++) {
    const braise = el("span", "braise");
    braise.dataset.x = String(hasard(0, 1));
    braise.style.setProperty("--x", `${Number(braise.dataset.x) * 100}%`);
    braise.style.setProperty("--dx", `${hasard(-30, 30)}px`);
    braise.style.setProperty("--d", `${hasard(1.2, 2.6)}s`);
    braise.style.setProperty("--r", `${-hasard(0, 2.6)}s`);
    foyer.appendChild(braise);
  }
  // En premier : le feu passe derrière le contenu de la barre. La fumée et
  // la voiture, elles, passent devant (elles ne cachent les liens qu'un
  // instant) ; la fumée sous la voiture.
  entete.insertBefore(foyer, entete.firstChild);
  const fumees = el("div", "fumees");
  fumees.setAttribute("aria-hidden", "true");
  entete.appendChild(fumees);
  entete.appendChild(creerVoiture());
  return foyer;
}

/** Coupé sportif (dessin générique) tourné vers la droite, en SVG. */
function creerVoiture() {
  const voiture = noeudSvg("svg", { viewBox: "0 0 120 44", width: 96, height: 35 }, "voiture-feu");
  // Retour de flamme à l'échappement, sous le pare-chocs arrière (il dépasse
  // à gauche du dessin : le SVG laisse déborder).
  const echappement = noeudSvg("g", {}, "voiture-echappement");
  echappement.appendChild(noeudSvg("path", { d: "M7 31 Q-6 26 -16 31 Q-6 36 7 31 Z" }, "echappement-flamme"));
  echappement.appendChild(noeudSvg("path", { d: "M7 31 Q0 29 -6 31 Q0 33 7 31 Z" }, "echappement-coeur"));
  voiture.appendChild(echappement);
  // Carrosserie basse en coin, puis la vitre.
  voiture.appendChild(noeudSvg("path", {
    d: "M6 30 Q8 22 22 20 L42 12 Q50 8 64 8 L78 9 Q88 10 96 18 L110 21 Q116 22 116 28 "
      + "L116 32 Q116 34 113 34 L8 34 Q5 34 6 30 Z",
  }, "voiture-caisse"));
  voiture.appendChild(noeudSvg("path", { d: "M47 17 Q52 12 62 12 L74 12.5 Q80 13.5 85 17.5 Z" }, "voiture-vitre"));
  // Feu arrière et phare.
  voiture.appendChild(noeudSvg("rect", { x: 5, y: 24, width: 5, height: 3, rx: 1 }, "voiture-feu-arriere"));
  voiture.appendChild(noeudSvg("rect", { x: 109, y: 23, width: 6, height: 3, rx: 1.2 }, "voiture-phare"));
  // Roues.
  for (const x of [30, 94]) {
    voiture.appendChild(noeudSvg("circle", { cx: x, cy: 34, r: 7.5 }, "voiture-pneu"));
    voiture.appendChild(noeudSvg("circle", { cx: x, cy: 34, r: 3.2 }, "voiture-jante"));
  }
  // La piste coupe ce qui dépasse : sortie à droite, la voiture ne doit pas
  // faire défiler la page horizontalement.
  const piste = el("div", "piste-voiture");
  piste.setAttribute("aria-hidden", "true");
  piste.appendChild(voiture);
  return piste;
}

function initLogoEnFeu() {
  const logo = document.querySelector(".site-header .logo");
  const entete = document.querySelector(".site-header");
  if (!logo || !entete) return;
  initAudioFeu();
  let montee = null;
  let allumage = null;
  let arreterVoiture = () => {};
  let arreterSon = () => {};
  let arreterTurbo = () => {};
  let arreterDetonations = () => {};

  logo.addEventListener("pointerenter", (evenement) => {
    if (evenement.pointerType !== "mouse") return;
    montee = setTimeout(() => {
      logo.classList.add("regime-monte");
      // Le turbo se charge pendant que l'aiguille monte.
      arreterTurbo = chargerTurbo();
    }, EASTER_EGG.attenteMs);
    allumage = setTimeout(() => {
      logo.classList.add("rupteur");
      programmerBraises(creerFlammes(entete));
      entete.classList.add("en-feu");
      arreterVoiture = animerVoiture(entete);
      arreterSon = jouerSonSupra();
      arreterDetonations = programmerDetonations(entete);
    }, EASTER_EGG.allumageMs);
  });

  logo.addEventListener("pointerleave", () => {
    clearTimeout(montee);
    clearTimeout(allumage);
    logo.classList.remove("regime-monte", "rupteur");
    entete.classList.remove("en-feu");
    arreterVoiture();
    // Le son s'éteint en fondu au lieu de continuer jusqu'au bout.
    arreterSon();
    arreterTurbo();
    arreterDetonations();
    arreterSon = () => {};
    arreterTurbo = () => {};
    arreterDetonations = () => {};
  });
}

/* Menu « Jouer » : au survol (ou au clavier), deux choix, partie normale ou
   entraînement. Créé ici plutôt que dans chaque page HTML, comme le bouton
   du son. Sur mobile, les deux choix sont affichés sous « Jouer ». */
function initMenuJouer() {
  const jouer = [...document.querySelectorAll(".nav-links > li > a")]
    .find((lien) => /(^|\/)index\.html$/.test(lien.getAttribute("href") || ""));
  if (!jouer) return;
  const base = jouer.getAttribute("href"); // « index.html » ou « /index.html » (page 404)
  const ici = window.location.pathname.split("/").pop() || "index.html";
  const enEntrainement = ici === "entrainement.html" || (ici === "index.html" && typeJeuDeLAdresse() === "entrainement");
  const enJeu = jouer.getAttribute("aria-current") === "page";

  const sousMenu = el("ul", "sous-menu");
  sousMenu.setAttribute("aria-label", "Jouer");
  for (const [libelle, adresse, actif] of [
    ["Partie normale", base, enJeu && !enEntrainement],
    // Adresse du dossier, pas « index.html » : PocketBase redirige
    // index.html vers « / » et perd les paramètres au passage.
    ["Entraînement", `${base.replace("index.html", "") || "./"}?type=entrainement`, enEntrainement],
  ]) {
    const item = el("li");
    const lien = el("a", null, libelle);
    lien.href = adresse;
    if (actif) lien.setAttribute("aria-current", "page");
    item.appendChild(lien);
    sousMenu.appendChild(item);
  }
  jouer.setAttribute("aria-haspopup", "true");
  jouer.parentElement.classList.add("avec-sous-menu");
  jouer.parentElement.appendChild(sousMenu);
}

function initTheme() {
  const bouton = document.getElementById("bascule-theme");
  const racine = document.documentElement;

  const appliquer = (valeur) => {
    if (valeur) racine.setAttribute("data-theme", valeur);
    else racine.removeAttribute("data-theme");
    if (bouton) {
      const sombre = valeur === "sombre";
      bouton.textContent = sombre ? "☀️" : "🌙";
      bouton.setAttribute("aria-label", sombre ? "Passer au thème clair" : "Passer au thème sombre");
    }
  };

  let theme = null;
  try { theme = localStorage.getItem("theme"); } catch { theme = null; }
  appliquer(theme);

  if (bouton) {
    bouton.addEventListener("click", () => {
      const nouveau = racine.getAttribute("data-theme") === "sombre" ? "" : "sombre";
      try {
        if (nouveau) localStorage.setItem("theme", nouveau);
        else localStorage.removeItem("theme");
      } catch { /* navigation privée */ }
      appliquer(nouveau);
    });
  }
}

function initMenuMobile() {
  const bouton = document.getElementById("bouton-menu");
  const menu = document.getElementById("menu-principal");
  if (!bouton || !menu) return;

  bouton.addEventListener("click", () => {
    const ouvert = menu.classList.toggle("ouvert");
    bouton.setAttribute("aria-expanded", String(ouvert));
    bouton.textContent = ouvert ? "✕" : "☰";
  });
}

async function initEtatSession() {
  const elements = {
    connexion: document.getElementById("nav-connexion"),
    inscription: document.getElementById("nav-inscription"),
    deconnexion: document.getElementById("nav-deconnexion"),
    profil: document.getElementById("nav-profil"),
    admin: document.getElementById("nav-admin"),
  };

  let utilisateur = null;
  if (lireJeton()) {
    try { utilisateur = await api("/moi"); } catch { utilisateur = null; }
  }

  if (utilisateur) {
    if (elements.connexion) elements.connexion.hidden = true;
    if (elements.inscription) elements.inscription.hidden = true;
    if (elements.deconnexion) elements.deconnexion.hidden = false;
    if (elements.profil) elements.profil.hidden = false;
    if (elements.admin) elements.admin.hidden = utilisateur.role !== "admin";
    afficherDrapeauNav(utilisateur.region);
  }

  if (elements.deconnexion) {
    elements.deconnexion.addEventListener("click", async (evenement) => {
      evenement.preventDefault();
      ecrireJeton("");
      window.location.href = "index.html";
    });
  }

  return utilisateur;
}

document.addEventListener("DOMContentLoaded", () => {
  initSon();
  initTheme();
  afficherMessageDiffere();
  initMenuMobile();
  initMenuJouer();
  initLogoEnFeu();

  // La session part en parallèle du contenu : l'attendre avant de demander la
  // partie ajouterait un aller-retour complet avant le premier affichage.
  const promesseUtilisateur = initEtatSession();

  initAccueil();
  initJeu(promesseUtilisateur);
  initEntrainement(promesseUtilisateur);
  initClassement();
  initFormulaireConnexion();
  initFormulaireInscription();

  promesseUtilisateur.then((utilisateur) => {
    initProfil(utilisateur);
    initAdmin(utilisateur);
  });
});
