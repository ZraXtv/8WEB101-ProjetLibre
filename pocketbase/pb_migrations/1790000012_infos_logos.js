/// <reference path="../pb_data/types.d.ts" />

/* Fiche de chaque marque du quiz des logos, montrée après la réponse :
   année de fondation, pays d'origine et, si le nom est un sigle, ce qu'il
   veut dire (BMW : Bayerische Motoren Werke). Champ JSON « infos »,
   { fondation, pays, sigle? }, chargé depuis donnees/questions.json. */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("questions");
  if (!collection.fields.getByName("infos")) {
    collection.fields.add(new JSONField({ name: "infos", maxSize: 1000 }));
    app.save(collection);
  }
  const infos = {};
  for (const q of JSON.parse(toString($os.readFile("donnees/questions.json")))) {
    if (q.mode === "logo" && q.infos) infos[q.reponse] = q.infos;
  }
  for (const question of app.findRecordsByFilter("questions", "mode = 'logo'", "", 0, 0)) {
    const fiche = infos[question.getString("reponse")];
    if (!fiche) continue;
    question.set("infos", fiche);
    app.save(question);
  }
}, (app) => {
  const collection = app.findCollectionByNameOrId("questions");
  collection.fields.removeByName("infos");
  app.save(collection);
});
