// Tests de l'épreuve Zoom, contre un serveur lancé (./demarrer.sh).
//
//   node --test "tests/*.test.mjs"          (depuis le dossier pocketbase/)
//   TEST_URL=http://127.0.0.1:8090 TEST_DB=pb_data/data.db node --test "tests/*.test.mjs"
//
// La base est lue (sans être modifiée) pour connaître la bonne réponse de
// la question en cours, que l'API ne donne jamais avant la réponse. Les
// tests créent des parties anonymes, supprimées par le nettoyage au bout de
// 24 heures si elles ne sont pas terminées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

const URL_SERVEUR = process.env.TEST_URL || "http://127.0.0.1:8090";
const base = new DatabaseSync(process.env.TEST_DB || "pb_data/data.db", { readOnly: true });
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function api(methode, chemin, corps) {
  const reponse = await fetch(URL_SERVEUR + chemin, {
    method: methode,
    headers: { "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const type = reponse.headers.get("content-type") || "";
  return { statut: reponse.status, corps: type.includes("json") ? await reponse.json() : null };
}

const nouvellePartie = async () => (await api("POST", "/api/quiz/parties", { mode: "zoom" })).corps;

function questionEnCours(partieId) {
  return base.prepare(
    "SELECT q.mode, q.reponse FROM questions_partie qp JOIN questions q ON q.id = qp.question " +
    "WHERE qp.partie = ? AND qp.repondue = FALSE ORDER BY qp.position LIMIT 1",
  ).get(partieId);
}

test("une partie Zoom mélange logos, pièces et modèles", async () => {
  const partie = await nouvellePartie();
  assert.equal(partie.mode, "zoom");
  const modes = base.prepare(
    "SELECT q.mode FROM questions_partie qp JOIN questions q ON q.id = qp.question WHERE qp.partie = ?",
  ).all(partie.partieId).map((ligne) => ligne.mode);
  assert.equal(modes.length, 10);
  for (const mode of ["logo", "piece", "modele"]) assert.ok(modes.includes(mode), `pas de question « ${mode} »`);
});

test("la question annonce le déroulé, sans crédit ni image entière", async () => {
  const { question } = await nouvellePartie();
  const { cadres, ...deroule } = question.zoom;
  assert.deepEqual(deroule, { niveaux: 4, paliersMs: 5000, points: [400, 100] });
  // Cadrages emboîtés (départ, puis niveaux 1 à 3), de plus en plus larges.
  assert.equal(cadres.length, 4);
  for (let n = 1; n < cadres.length; n++) {
    assert.ok(cadres[n][2] - cadres[n][0] > cadres[n - 1][2] - cadres[n - 1][0], "cadrage pas plus large que le précédent");
  }
  assert.equal(question.credit, undefined, "le crédit donnerait la réponse");
  assert.equal(question.propositions.length, 4);
});

test("un niveau n'est servi qu'une fois dévoilé", async () => {
  const { partieId } = await nouvellePartie();
  const image = (niveau) => fetch(`${URL_SERVEUR}/api/quiz/parties/${partieId}/image?q=0&niveau=${niveau}`);
  assert.equal((await image(1)).status, 200);
  assert.equal((await image(2)).status, 403);
  assert.equal((await image(4)).status, 403, "l'image entière ne doit pas partir avant 15 s");
  assert.equal((await image(9)).status, 400);
  await attendre(5200);
  const niveau2 = await image(2);
  assert.equal(niveau2.status, 200);
  assert.equal(niveau2.headers.get("content-type"), "image/jpeg");
});

test("barème : de 400 points au tout début à moins de 330 après 5 s", async () => {
  const { partieId } = await nouvellePartie();
  let bonne = questionEnCours(partieId).reponse;
  let resultat = (await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: bonne })).corps;
  assert.equal(resultat.correcte, true);
  assert.equal(resultat.niveauZoom, 1);
  assert.equal(resultat.points, 400);
  assert.equal(resultat.bonusRapidite, 0);

  await api("POST", `/api/quiz/parties/${partieId}/question`);
  bonne = questionEnCours(partieId).reponse;
  await attendre(5200);
  resultat = (await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: bonne })).corps;
  assert.equal(resultat.niveauZoom, 2);
  // Baisse continue : 400 - 300 × 5,2 / 20 ≈ 320 (arrondi à la dizaine).
  assert.ok(resultat.points >= 300 && resultat.points <= 330, `${resultat.points} points après 5,2 s`);
  assert.equal(resultat.points % 10, 0);
  assert.ok(resultat.credit && resultat.credit.licence, "le crédit arrive avec la correction");
});

test("une mauvaise réponse ne rapporte rien", async () => {
  const { partieId, question } = await nouvellePartie();
  const bonne = questionEnCours(partieId).reponse;
  const fausse = question.propositions.find((p) => p !== bonne);
  const resultat = (await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: fausse })).corps;
  assert.equal(resultat.correcte, false);
  assert.equal(resultat.points, 0);
});

test("le Zoom n'a pas d'entraînement", async () => {
  const reponse = await api("POST", "/api/quiz/entrainement", { modes: "zoom" });
  assert.ok([400, 401].includes(reponse.statut));
});
