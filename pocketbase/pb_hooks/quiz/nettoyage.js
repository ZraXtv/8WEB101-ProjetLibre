/// <reference path="../../pb_data/types.d.ts" />

/* Nettoyage des parties abandonnées (bilan de sécurité). N'importe qui peut
   lancer une partie sans compte : chaque partie et ses dix questions
   restaient en base pour toujours, et un robot pouvait la remplir sans fin.
   Une partie non terminée depuis plus de 24 heures ne sert plus à rien (ni
   classement, ni statistiques, qui ne comptent que les parties terminées) :
   elle est supprimée, ses questions avec elle (suppression en cascade). */

const DELAI_HEURES = 24;
// Par passage : le reste attend le passage suivant, sans bloquer le serveur.
const MAX_PAR_PASSAGE = 2000;

function supprimerPartiesAbandonnees(app) {
  const limite = new Date(Date.now() - DELAI_HEURES * 3600 * 1000).toISOString().replace("T", " ");
  const parties = app.findRecordsByFilter(
    "parties", "terminee = false && created < {:limite}", "created", MAX_PAR_PASSAGE, 0, { limite },
  );
  let supprimees = 0;
  for (const partie of parties) {
    try {
      app.delete(partie);
      supprimees++;
    } catch (erreur) {
      app.logger().warn("Nettoyage : partie non supprimée", "id", partie.id, "erreur", String(erreur));
    }
  }
  if (supprimees) app.logger().info("Nettoyage : parties abandonnées supprimées", "nombre", supprimees);
  return supprimees;
}

module.exports = { supprimerPartiesAbandonnees, DELAI_HEURES };
