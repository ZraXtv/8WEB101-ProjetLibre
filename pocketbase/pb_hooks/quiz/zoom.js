/// <reference path="../../pb_data/types.d.ts" />

/* Épreuve « Zoom » : l'image se dévoile en quatre temps, du gros plan à
   l'image entière, et une bonne réponse rapporte d'autant plus qu'elle
   arrive tôt.
   - Les questions viennent des logos, des pièces et des modèles faciles :
     seules celles dont les gros plans existent (outils/decouper_zoom.py,
     donnees/images/zoom/<épreuve>/<fichier>-<niveau>.jpg).
   - Chaque niveau s'ouvre après un palier de 5 secondes ; le serveur seul en
     décide, d'après l'heure d'envoi de la question : le navigateur ne peut
     pas demander un niveau qu'il n'a pas encore atteint. */

const ZOOM = {
  epreuves: ["logo", "piece", "modele"],
  niveaux: 4,
  paliersMs: 5000,
  // Points d'une bonne réponse : de 400 à la première seconde à 100 à la
  // fin du temps, en baissant régulièrement (la vue recule en continu).
  points: [400, 100],
};

/** Points d'une bonne réponse donnée après dureeMs (temps mesuré par le
    serveur) : baisse régulière de 400 à 100 sur la durée de la question,
    arrondie à la dizaine. */
function pointsZoom(dureeMs) {
  const q = require(`${__hooks}/quiz/commun.js`);
  const [debut, fin] = ZOOM.points;
  const avancement = Math.min(1, Math.max(0, dureeMs / q.DUREE_MAX_QUESTION_MS));
  return Math.round((debut - (debut - fin) * avancement) / 10) * 10;
}

function cheminGrosPlan(question, niveau) {
  return `donnees/images/zoom/${question.getString("mode")}/${question.getString("fichier")}-${niveau}.jpg`;
}

/* Position des cadrages de chaque image (outils/decouper_zoom.py) : niveau 0
   (départ du recul) à 3, en fractions de l'image. Lu une fois puis gardé en
   mémoire par PocketBase (store), plutôt que relu à chaque question. */
function cadresDe(question) {
  let tous = $app.store().get("zoom_cadres");
  if (!tous) {
    try {
      tous = JSON.parse(toString($os.readFile("donnees/images/zoom/cadres.json")));
    } catch (_) {
      tous = {};
    }
    $app.store().set("zoom_cadres", tous);
  }
  return tous[`${question.getString("mode")}/${question.getString("fichier")}`] || null;
}

function aDesGrosPlans(question) {
  if (!question.getString("fichier")) return false;
  try {
    $os.stat(cheminGrosPlan(question, 1));
    return true;
  } catch (_) {
    return false;
  }
}

/** Niveau dévoilé à cet instant (1 à 4) pour la question en cours, d'après
    l'heure à laquelle le serveur l'a envoyée ; 0 si elle n'est pas lancée. */
function niveauAtteint(partie) {
  const debut = partie.getFloat("debut_question");
  if (!debut) return 0;
  return Math.min(ZOOM.niveaux, 1 + Math.floor((Date.now() - debut) / ZOOM.paliersMs));
}

/* Comme preparerTirage (commun.js), pour les trois épreuves à la fois : la
   difficulté de chaque question selon la région du joueur, les questions
   jouables (avec gros plans) et leurs mauvaises réponses, tirées dans leur
   propre épreuve (des logos face à un logo, des pièces face à une pièce). */
function preparerTirageZoom(app, region) {
  const q = require(`${__hooks}/quiz/commun.js`);
  const niveau = {}, leurres = {}, jouables = [];
  for (const mode of ZOOM.epreuves) {
    const tirage = q.preparerTirage(app, mode, region);
    Object.assign(niveau, tirage.niveau);
    leurres[mode] = tirage.leurresDe;
    for (const r of tirage.jouables) if (aDesGrosPlans(r)) jouables.push(r);
  }
  return { niveau, jouables, leurresDe: (question) => leurres[question.getString("mode")](question) };
}

/* Tirage mélangé : les trois épreuves à tour de rôle (dans un ordre tiré à
   chaque tour), pour qu'une partie ne soit pas faite que de modèles, plus
   nombreux. */
function tirerMelange(jouables, nombre) {
  const q = require(`${__hooks}/quiz/commun.js`);
  const parEpreuve = {};
  for (const r of jouables) (parEpreuve[r.getString("mode")] ||= []).push(r);
  for (const mode of Object.keys(parEpreuve)) q.melanger(parEpreuve[mode]);
  const tirage = [];
  while (tirage.length < nombre && Object.values(parEpreuve).some((l) => l.length)) {
    for (const mode of q.melanger(Object.keys(parEpreuve))) {
      if (tirage.length >= nombre) break;
      const suivante = parEpreuve[mode].pop();
      if (suivante) tirage.push(suivante);
    }
  }
  return tirage;
}

/** Nombre de questions jouables, pour la carte de l'accueil. */
function nombreJouables(app) {
  let total = 0;
  for (const mode of ZOOM.epreuves) {
    for (const r of app.findRecordsByFilter("questions", "mode = {:mode} && actif = true", "", 0, 0, { mode })) {
      if (aDesGrosPlans(r)) total++;
    }
  }
  return total;
}

module.exports = { ZOOM, pointsZoom, niveauAtteint, cadresDe, cheminGrosPlan, aDesGrosPlans, preparerTirageZoom, tirerMelange, nombreJouables };
