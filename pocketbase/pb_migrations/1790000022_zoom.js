/// <reference path="../pb_data/types.d.ts" />

/* Épreuve « Zoom » : une image qui se dévoile en quatre temps, du gros plan
   à l'image entière.
   - Les parties peuvent être de mode « zoom » : elles mélangent des questions
     de logos, de pièces et de modèles.
   - Le champ « fichier » (créé pour la difficulté Impossible, rempli pour
     les modèles) l'est aussi pour les logos et les pièces : c'est le nom de
     leurs gros plans dans donnees/images/zoom/<épreuve>/<fichier>-<n>.jpg. */
migrate((app) => {
  const parties = app.findCollectionByNameOrId("parties");
  const mode = parties.fields.getByName("mode");
  if (mode.values.indexOf("zoom") === -1) {
    mode.values = mode.values.concat(["zoom"]);
    app.save(parties);
  }

  // « logos/audi.png » → « audi », « pieces/photo-roue.jpg » → « photo-roue ».
  for (const q of JSON.parse(toString($os.readFile("donnees/questions.json")))) {
    if ((q.mode !== "logo" && q.mode !== "piece") || !q.fichier) continue;
    const nom = q.fichier.split("/").pop().replace(/\.[^.]+$/, "");
    for (const question of app.findRecordsByFilter(
      "questions", "mode = {:mode} && reponse = {:reponse}", "", 0, 0, { mode: q.mode, reponse: q.reponse },
    )) {
      if (question.getString("fichier") === nom) continue;
      question.set("fichier", nom);
      app.save(question);
    }
  }
}, (app) => {
  for (const question of app.findRecordsByFilter("questions", "mode = 'logo' || mode = 'piece'", "", 0, 0)) {
    question.set("fichier", "");
    app.save(question);
  }
  const parties = app.findCollectionByNameOrId("parties");
  const mode = parties.fields.getByName("mode");
  mode.values = mode.values.filter((v) => v !== "zoom");
  app.save(parties);
});
