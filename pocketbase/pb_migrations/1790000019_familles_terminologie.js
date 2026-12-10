/// <reference path="../pb_data/types.d.ts" />

/* Terminologie : un indice pour chaque terme, sa famille (« Suralimentation »,
   « Types de carrosserie »…), affiché avec la définition comme pour les
   pièces. Aucune famille ne reprend un mot d'une réponse. */
migrate((app) => {
  const familles = {};
  for (const t of JSON.parse(toString($os.readFile("donnees/terminologie.json")))) {
    if (t.indice) familles[t.reponse] = t.indice;
  }
  for (const question of app.findRecordsByFilter("questions", "mode = 'terminologie'", "", 0, 0)) {
    const famille = familles[question.getString("reponse")];
    if (!famille) continue;
    question.set("indice", famille);
    app.save(question);
  }
}, () => {
  // Les indices restent : sans eux, la question s'affiche simplement sans indice.
});
