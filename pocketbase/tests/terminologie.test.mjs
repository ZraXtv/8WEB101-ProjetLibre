// Tests de l'épreuve Terminologie : sans points, avec indice et explication.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, base, questionEnCours } from "./outils.mjs";

const familles = new Map(base.prepare(
  "SELECT reponse, indice FROM questions WHERE mode = 'terminologie' AND actif = TRUE",
).all().map((ligne) => [ligne.reponse, ligne.indice]));

test("chaque terme a une famille, qui ne reprend aucun mot d'une réponse", () => {
  assert.ok(familles.size >= 34);
  const mots = (texte) => new Set(texte.toLowerCase().match(/[a-zàâçéèêëîïôûùüœ]{4,}/g) || []);
  for (const [reponse, famille] of familles) {
    assert.ok(famille, `« ${reponse} » n'a pas de famille`);
    for (const autre of familles.keys()) {
      const communs = [...mots(famille)].filter((mot) => mots(autre).has(mot));
      assert.deepEqual(communs, [], `la famille « ${famille} » reprend « ${communs} » de « ${autre} »`);
    }
  }
});

test("la question donne la définition et l'indice, sans image ni points", async () => {
  const { question } = (await api("POST", "/api/quiz/parties", { mode: "terminologie" })).corps;
  assert.equal(question.image, null);
  assert.ok(question.definition);
  assert.ok(question.indice);
  assert.equal(question.sansPoints, true);
});

test("une bonne réponse ne rapporte aucun point, et l'explication arrive avec la correction", async () => {
  const { partieId } = (await api("POST", "/api/quiz/parties", { mode: "terminologie" })).corps;
  const { reponse } = questionEnCours(partieId);
  const resultat = (await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: reponse })).corps;
  assert.equal(resultat.correcte, true);
  assert.equal(resultat.points, 0);
  assert.equal(resultat.bonusRapidite, 0);
  assert.equal(resultat.modeQuestion, "terminologie");
  assert.ok(resultat.explication, "pas d'explication « Le saviez-vous »");
});

test("les mauvaises réponses viennent surtout de la famille affichée", async () => {
  let memeFamille = 0, total = 0;
  for (let i = 0; i < 8; i++) {
    const { question } = (await api("POST", "/api/quiz/parties", { mode: "terminologie" })).corps;
    for (const proposition of question.propositions) {
      total++;
      if (familles.get(proposition) === question.indice) memeFamille++;
    }
  }
  // Les petites familles (deux termes) sont complétées par d'autres : pas 100 %.
  assert.ok(memeFamille / total > 0.6, `seulement ${memeFamille} propositions sur ${total} dans la famille`);
});

test("la terminologie n'a pas de classement", async () => {
  assert.equal((await api("GET", "/api/quiz/classement?mode=terminologie")).statut, 400);
});
