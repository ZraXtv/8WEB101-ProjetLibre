// Tests de sécurité : ce qu'un joueur ne doit jamais pouvoir faire.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, nouveauCompte, questionEnCours } from "./outils.mjs";

// Deux comptes pour tout le fichier : la limite d'inscriptions (10 par quart
// d'heure et par adresse) vaut aussi pour les tests.
const joueur = await nouveauCompte("Joueur");
const autre = await nouveauCompte("Autre");

test("la question ne donne pas la réponse (pas de crédit d'image avant la réponse)", async () => {
  for (const mode of ["logo", "modele", "piece"]) {
    const { corps } = await api("POST", "/api/quiz/parties", { mode });
    assert.equal(corps.question.credit, undefined, `crédit envoyé avant la réponse en « ${mode} »`);
    // La réponse fait partie des quatre propositions : on regarde tout le reste.
    const { propositions, ...reste } = corps.question;
    assert.equal(propositions.length, 4);
    assert.ok(!JSON.stringify(reste).includes(questionEnCours(corps.partieId).reponse),
      `la réponse apparaît dans la question en « ${mode} »`);
  }
});

test("un joueur ne peut pas se donner le rôle admin", async () => {
  const inscription = await api("POST", "/api/collections/users/records", {
    name: "Pirate", email: `pirate-${Date.now()}@exemple.test`,
    password: "MotDePasseDeTest-2026", passwordConfirm: "MotDePasseDeTest-2026", role: "admin",
  });
  assert.notEqual(inscription.statut, 200, "inscription avec role=admin acceptée");

  const promotion = await api("PATCH", `/api/collections/users/records/${joueur.id}`, { role: "admin" }, joueur.jeton);
  assert.notEqual(promotion.statut, 200, "rôle admin accepté");
  assert.equal((await api("GET", "/api/quiz/admin/questions", null, joueur.jeton)).statut, 403);
});

test("un joueur ne touche pas au compte d'un autre", async () => {
  const chemin = `/api/collections/users/records/${autre.id}`;
  assert.equal((await api("GET", chemin, null, joueur.jeton)).statut, 404);
  assert.equal((await api("PATCH", chemin, { name: "Piraté" }, joueur.jeton)).statut, 404);
  assert.equal((await api("DELETE", chemin, null, joueur.jeton)).statut, 404);
  const liste = await api("GET", "/api/collections/users/records", null, joueur.jeton);
  assert.equal(liste.corps.totalItems, 1, "la liste des comptes en montre d'autres");
});

test("les collections du jeu sont fermées à l'API standard", async () => {
  for (const collection of ["questions", "parties", "questions_partie", "entrainements", "revisions"]) {
    const { statut } = await api("GET", `/api/collections/${collection}/records`, null, joueur.jeton);
    assert.equal(statut, 403, `« ${collection} » lisible`);
  }
});

test("on ne répond ni dans la partie d'un autre, ni hors des propositions", async () => {
  const partie = (await api("POST", "/api/quiz/parties", { mode: "logo" }, autre.jeton)).corps;
  const intrus = await api("POST", `/api/quiz/parties/${partie.partieId}/reponse`, { choix: "Audi" }, joueur.jeton);
  assert.equal(intrus.statut, 403);
  const hors = await api("POST", `/api/quiz/parties/${partie.partieId}/reponse`, { choix: "Réponse inventée" }, autre.jeton);
  assert.equal(hors.statut, 400);
});

test("les filtres refusent une épreuve inconnue (pas d'injection SQL)", async () => {
  const { statut } = await api("GET", `/api/quiz/classement?mode=${encodeURIComponent("logo' OR 1=1--")}`);
  assert.equal(statut, 400);
});
