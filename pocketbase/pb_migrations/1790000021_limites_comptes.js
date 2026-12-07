/// <reference path="../pb_data/types.d.ts" />

/* Limites de requêtes sur les modifications de compte (bilan de sécurité).
   Changer de mot de passe demande l'ancien : sans limite dédiée, seule la
   limite générale (300 requêtes / 10 s) freinait quelqu'un qui, avec une
   session volée, essaierait des mots de passe à la chaîne. Même chose pour
   la suppression de compte. Par adresse IP, sur 15 minutes. */
migrate((app) => {
  const reglages = app.settings();
  const ajouter = (label, maxRequests) => {
    if (reglages.rateLimits.rules.some((r) => r.label === label)) return;
    reglages.rateLimits.rules = reglages.rateLimits.rules.concat([{ label, audience: "", duration: 900, maxRequests }]);
  };
  ajouter("users:update", 20);
  ajouter("users:delete", 5);
  app.save(reglages);
}, (app) => {
  const reglages = app.settings();
  reglages.rateLimits.rules = reglages.rateLimits.rules.filter((r) => ["users:update", "users:delete"].indexOf(r.label) === -1);
  app.save(reglages);
});
