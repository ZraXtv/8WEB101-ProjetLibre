/// <reference path="../pb_data/types.d.ts" />

/* Suppression des parties abandonnées (logique dans quiz/nettoyage.js) :
   chaque nuit à 4 h 17, et une fois au démarrage du serveur. */

cronAdd("nettoyage_parties", "17 4 * * *", () => {
  require(`${__hooks}/quiz/nettoyage.js`).supprimerPartiesAbandonnees($app);
});

onBootstrap((e) => {
  e.next();
  require(`${__hooks}/quiz/nettoyage.js`).supprimerPartiesAbandonnees(e.app);
});
