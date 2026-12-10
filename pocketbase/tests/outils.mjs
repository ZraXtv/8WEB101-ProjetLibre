// Outils communs aux tests (node --test "tests/*.test.mjs").
//
// TEST_URL : serveur à tester (par défaut http://127.0.0.1:8090) ;
// TEST_DB : sa base, lue sans être modifiée pour connaître les bonnes
// réponses, que l'API ne donne jamais avant la réponse.
import { DatabaseSync } from "node:sqlite";

export const URL_SERVEUR = process.env.TEST_URL || "http://127.0.0.1:8090";
export const base = new DatabaseSync(process.env.TEST_DB || "pb_data/data.db", { readOnly: true });
export const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Appel à l'API : { statut, corps } (corps JSON, ou null). */
export async function api(methode, chemin, corps, jeton) {
  const reponse = await fetch(URL_SERVEUR + chemin, {
    method: methode,
    headers: { "Content-Type": "application/json", ...(jeton ? { Authorization: jeton } : {}) },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const type = reponse.headers.get("content-type") || "";
  return { statut: reponse.status, corps: type.includes("json") ? await reponse.json() : null };
}

/** Compte de test neuf et connecté : { id, email, motDePasse, jeton }.
    Adresse en .test (domaine réservé aux tests), jamais une vraie. */
export async function nouveauCompte(nom = "Testeur") {
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@exemple.test`;
  const motDePasse = "MotDePasseDeTest-2026";
  const creation = await api("POST", "/api/collections/users/records",
    { name: nom, email, password: motDePasse, passwordConfirm: motDePasse });
  if (creation.statut !== 200) throw new Error(`compte non créé (${creation.statut}) : limite d'inscriptions atteinte ?`);
  const connexion = await api("POST", "/api/collections/users/auth-with-password", { identity: email, password: motDePasse });
  return { id: connexion.corps.record.id, email, motDePasse, jeton: connexion.corps.token };
}

/** Bonne réponse et épreuve de la question en cours d'une partie. */
export function questionEnCours(partieId) {
  return base.prepare(
    "SELECT q.mode, q.reponse, q.indice FROM questions_partie qp JOIN questions q ON q.id = qp.question " +
    "WHERE qp.partie = ? AND qp.repondue = FALSE ORDER BY qp.position LIMIT 1",
  ).get(partieId);
}

/** Joue une partie entière (réponse vide à chaque question). */
export async function finirPartie(partieId, jeton) {
  for (let i = 0; i < 10; i++) {
    if (i) await api("POST", `/api/quiz/parties/${partieId}/question`, null, jeton);
    await api("POST", `/api/quiz/parties/${partieId}/reponse`, { choix: "" }, jeton);
  }
}
