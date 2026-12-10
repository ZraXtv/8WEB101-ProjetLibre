// Tests du classement : ligne du joueur connecté et position hors top 50.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, finirPartie, nouveauCompte } from "./outils.mjs";

const joueur = await nouveauCompte("Classé");

test("sans partie classée, pas de position ; sans connexion, refus", async () => {
  assert.equal((await api("GET", "/api/quiz/classement/moi", null, joueur.jeton)).statut, 204);
  assert.equal((await api("GET", "/api/quiz/classement/moi")).statut, 401);
});

test("après une partie, la ligne du joueur est marquée « moi », et elle seule", async () => {
  const { partieId } = (await api("POST", "/api/quiz/parties", { mode: "logo" }, joueur.jeton)).corps;
  await finirPartie(partieId, joueur.jeton);

  const avecJeton = (await api("GET", "/api/quiz/classement?mode=logo", null, joueur.jeton)).corps;
  // 50 lignes au plus : le joueur, à 0 point, peut ne pas y être.
  const miennes = avecJeton.filter((ligne) => ligne.moi);
  assert.ok(miennes.length <= 1);
  if (miennes.length) assert.equal(miennes[0].nom, "Classé");

  const sansJeton = (await api("GET", "/api/quiz/classement?mode=logo")).corps;
  assert.ok(sansJeton.every((ligne) => !ligne.moi), "une ligne marquée « moi » sans connexion");
  // Les identifiants des joueurs ne sont jamais envoyés.
  assert.ok(sansJeton.every((ligne) => !("id" in ligne) && !("utilisateur" in ligne)));
});

test("la position du joueur suit les mêmes règles que le classement", async () => {
  const moi = (await api("GET", "/api/quiz/classement/moi?mode=logo", null, joueur.jeton)).corps;
  assert.equal(moi.moi, true);
  assert.equal(moi.nom, "Classé");
  assert.equal(moi.parties_jouees, 1);
  assert.equal(moi.meilleur_score, 0);
  // Rang = 1 + joueurs au meilleur score strictement supérieur.
  const classement = (await api("GET", "/api/quiz/classement?mode=logo")).corps;
  const devant = classement.filter((ligne) => ligne.meilleur_score > 0).length;
  if (devant < 50) assert.equal(moi.rang, devant + 1);
  // Pas de partie de modèles : pas de position dans ce classement.
  assert.equal((await api("GET", "/api/quiz/classement/moi?mode=modele", null, joueur.jeton)).statut, 204);
});
