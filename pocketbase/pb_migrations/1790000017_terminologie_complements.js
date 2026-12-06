/// <reference path="../pb_data/types.d.ts" />

/* Terminologie : 36 termes de plus (moteur, transmission, châssis,
   carrosseries, électrique, sport). Relit donnees/terminologie.json et
   ajoute aux bases existantes les termes qui manquent, sans toucher aux
   autres (une question désactivée dans l'administration le reste). */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("questions");
  for (const t of JSON.parse(toString($os.readFile("donnees/terminologie.json")))) {
    const existantes = app.findRecordsByFilter(
      collection, "mode = 'terminologie' && reponse = {:r}", "", 1, 0, { r: t.reponse },
    );
    if (existantes.length) continue;
    const question = new Record(collection);
    question.set("mode", "terminologie");
    question.set("reponse", t.reponse);
    question.set("definition", t.definition);
    question.set("difficulte", t.difficulte);
    question.set("actif", true);
    app.save(question);
  }
}, () => {
  // Rien à défaire : les termes ajoutés restent (les retirer effacerait
  // aussi les réponses des parties qui les ont posés).
});
