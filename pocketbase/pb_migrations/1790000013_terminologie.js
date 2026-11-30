/// <reference path="../pb_data/types.d.ts" />

/* Épreuve « Terminologie » : une définition, quatre termes, et aucun point
   (c'est pour apprendre le vocabulaire). Ses questions n'ont pas d'image :
   l'image devient facultative et un champ « definition » porte l'énoncé.
   Les termes sont dans donnees/terminologie.json, à part de questions.json
   dont la première migration attend une image pour chaque entrée. */
migrate((app) => {
  for (const nom of ["questions", "parties"]) {
    const collection = app.findCollectionByNameOrId(nom);
    const mode = collection.fields.getByName("mode");
    if (mode.values.indexOf("terminologie") === -1) mode.values = mode.values.concat(["terminologie"]);
    if (nom === "questions") {
      collection.fields.getByName("image").required = false;
      if (!collection.fields.getByName("definition")) {
        collection.fields.add(new TextField({ name: "definition", max: 400 }));
      }
    }
    app.save(collection);
  }

  const collection = app.findCollectionByNameOrId("questions");
  for (const t of JSON.parse(toString($os.readFile("donnees/terminologie.json")))) {
    const existantes = app.findRecordsByFilter(
      collection, "mode = 'terminologie' && reponse = {:r}", "", 1, 0, { r: t.reponse },
    );
    const question = existantes.length ? existantes[0] : new Record(collection);
    question.set("mode", "terminologie");
    question.set("reponse", t.reponse);
    question.set("definition", t.definition);
    question.set("difficulte", t.difficulte);
    question.set("actif", true);
    app.save(question);
  }
}, (app) => {
  for (const question of app.findRecordsByFilter("questions", "mode = 'terminologie'", "", 0, 0)) {
    app.delete(question);
  }
  const collection = app.findCollectionByNameOrId("questions");
  collection.fields.removeByName("definition");
  collection.fields.getByName("image").required = true;
  app.save(collection);
});
