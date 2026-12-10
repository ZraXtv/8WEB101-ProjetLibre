// Tests de la section « Mon compte » : pseudonyme, mot de passe, suppression.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, base, finirPartie, nouveauCompte } from "./outils.mjs";

const joueur = await nouveauCompte("Ancien Pseudo");
const chemin = `/api/collections/users/records/${joueur.id}`;
const seConnecter = (motDePasse) => api("POST", "/api/collections/users/auth-with-password",
  { identity: joueur.email, password: motDePasse });

test("changer de pseudonyme (espaces autour retirés)", async () => {
  const { statut, corps } = await api("PATCH", chemin, { name: "  Nouveau Pseudo  " }, joueur.jeton);
  assert.equal(statut, 200);
  assert.equal(corps.name, "Nouveau Pseudo");
});

test("changer de mot de passe demande l'ancien et suit les règles", async () => {
  const nouveau = "NouveauSecret-2027";
  // Sans l'ancien, ou avec un faux : refusé.
  assert.equal((await api("PATCH", chemin, { password: nouveau, passwordConfirm: nouveau }, joueur.jeton)).statut, 400);
  assert.equal((await api("PATCH", chemin,
    { oldPassword: "pas-le-bon-mot-de-passe", password: nouveau, passwordConfirm: nouveau }, joueur.jeton)).statut, 400);
  // Mot de passe trop courant : refusé avec un message en français.
  const courant = await api("PATCH", chemin,
    { oldPassword: joueur.motDePasse, password: "motdepasse123", passwordConfirm: "motdepasse123" }, joueur.jeton);
  assert.equal(courant.statut, 400);
  assert.match(courant.corps.message, /trop courant/);
  // Le bon changement.
  const bon = await api("PATCH", chemin,
    { oldPassword: joueur.motDePasse, password: nouveau, passwordConfirm: nouveau }, joueur.jeton);
  assert.equal(bon.statut, 200);
  assert.equal((await seConnecter(joueur.motDePasse)).statut, 400, "l'ancien mot de passe marche encore");
  const connexion = await seConnecter(nouveau);
  assert.equal(connexion.statut, 200);
  joueur.motDePasse = nouveau;
  joueur.jeton = connexion.corps.token;
});

test("supprimer son compte efface aussi ses parties", async () => {
  const { partieId } = (await api("POST", "/api/quiz/parties", { mode: "logo" }, joueur.jeton)).corps;
  await finirPartie(partieId, joueur.jeton);
  const parties = () => base.prepare("SELECT COUNT(*) AS n FROM parties WHERE utilisateur = ?").get(joueur.id).n;
  assert.equal(parties(), 1);

  assert.equal((await api("DELETE", chemin, null, joueur.jeton)).statut, 204);
  assert.equal((await seConnecter(joueur.motDePasse)).statut, 400, "le compte se connecte encore");
  assert.equal(parties(), 0, "des parties restent après la suppression du compte");
  const orphelines = base.prepare("SELECT COUNT(*) AS n FROM questions_partie WHERE partie = ?").get(partieId).n;
  assert.equal(orphelines, 0);
});
