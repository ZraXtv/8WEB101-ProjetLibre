// Tests de l'épreuve des pièces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, base, questionEnCours } from "./outils.mjs";

test("piston et bielle ne sont jamais proposés ensemble quand l'un des deux est la réponse", async () => {
  // Les propositions sont figées au lancement : on regarde les dix questions
  // de plusieurs parties directement en base.
  let vues = 0;
  for (let i = 0; i < 6; i++) {
    const { partieId } = (await api("POST", "/api/quiz/parties", { mode: "piece" })).corps;
    const lignes = base.prepare(
      "SELECT q.reponse, qp.propositions FROM questions_partie qp JOIN questions q ON q.id = qp.question WHERE qp.partie = ?",
    ).all(partieId);
    for (const { reponse, propositions } of lignes) {
      if (reponse !== "Piston" && reponse !== "Bielle") continue;
      vues++;
      const liste = JSON.parse(propositions);
      assert.ok(!(liste.includes("Piston") && liste.includes("Bielle")), `piston et bielle ensemble : ${liste}`);
    }
  }
  assert.ok(vues > 0, "aucune question Piston ou Bielle tirée : relancer");
});

test("le lien « Réviser en 3D » n'arrive qu'avec la correction", async () => {
  const { partieId, question } = (await api("POST", "/api/quiz/parties", { mode: "piece" })).corps;
  assert.ok(!JSON.stringify(question).includes("anatomie"), "le lien de révision est dans la question");
  const { reponse } = questionEnCours(partieId);
  const resultat = (await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: "" })).corps;
  assert.equal(resultat.bonneReponse, reponse);
  assert.match(resultat.revision, /^anatomie\/\?model=(moteur|porsche)&piece=/);
  assert.equal(resultat.modeQuestion, "piece");
  assert.ok(resultat.explication, "pas d'explication « À quoi ça sert »");
});

test("chaque pièce active a sa photo, son indice et son explication", () => {
  const pieces = base.prepare(
    "SELECT reponse, image, indice, explication, anatomie FROM questions WHERE mode = 'piece' AND actif = TRUE",
  ).all();
  assert.ok(pieces.length >= 20);
  for (const p of pieces) {
    assert.ok(p.image, `${p.reponse} : pas d'image`);
    assert.ok(p.indice, `${p.reponse} : pas d'indice`);
    assert.ok(p.explication, `${p.reponse} : pas d'explication`);
    assert.ok(JSON.parse(p.anatomie || "null")?.piece, `${p.reponse} : pas de lien vers l'anatomie`);
  }
});
