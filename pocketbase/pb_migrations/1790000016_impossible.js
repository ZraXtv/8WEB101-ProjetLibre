/// <reference path="../pb_data/types.d.ts" />

/* Difficulté « Impossible » (photos de modèles) : on ne voit qu'un quart de
   la photo pendant une seconde, puis on écrit la réponse. Le modèle rapporte
   ×3, la marque seule ×1.
   - parties.difficulte accepte « impossible » ;
   - questions_partie garde le quart tiré (0 à 3) et ce qui a été trouvé
     (0 rien, 1 la marque, 2 le modèle) ;
   - questions garde le nom de fichier de la photo, pour retrouver ses quarts
     dans donnees/images/quarts (outils/decouper_quarts.py). */
migrate((app) => {
  const parties = app.findCollectionByNameOrId("parties");
  const difficulte = parties.fields.getByName("difficulte");
  if (difficulte.values.indexOf("impossible") === -1) {
    difficulte.values = difficulte.values.concat(["impossible"]);
    app.save(parties);
  }

  const questionsPartie = app.findCollectionByNameOrId("questions_partie");
  if (!questionsPartie.fields.getByName("quart")) {
    questionsPartie.fields.add(new NumberField({ name: "quart", min: 0, max: 3, onlyInt: true }));
  }
  if (!questionsPartie.fields.getByName("trouve")) {
    questionsPartie.fields.add(new NumberField({ name: "trouve", min: 0, max: 2, onlyInt: true }));
  }
  app.save(questionsPartie);

  const questions = app.findCollectionByNameOrId("questions");
  if (!questions.fields.getByName("fichier")) {
    questions.fields.add(new TextField({ name: "fichier", max: 200 }));
    app.save(questions);
  }
  // « modeles/peugeot-205.jpg » → « peugeot-205 » : les quarts s'appellent
  // peugeot-205-0.jpg à peugeot-205-3.jpg.
  const modeles = JSON.parse(toString($os.readFile("donnees/modeles.json")));
  for (const q of modeles) {
    const nom = q.fichier.split("/").pop().replace(/\.[^.]+$/, "");
    for (const question of app.findRecordsByFilter(
      "questions", "mode = 'modele' && reponse = {:reponse}", "", 0, 0, { reponse: q.reponse },
    )) {
      question.set("fichier", nom);
      app.save(question);
    }
  }
}, (app) => {
  const questions = app.findCollectionByNameOrId("questions");
  questions.fields.removeByName("fichier");
  app.save(questions);
  const questionsPartie = app.findCollectionByNameOrId("questions_partie");
  questionsPartie.fields.removeByName("quart");
  questionsPartie.fields.removeByName("trouve");
  app.save(questionsPartie);
});
