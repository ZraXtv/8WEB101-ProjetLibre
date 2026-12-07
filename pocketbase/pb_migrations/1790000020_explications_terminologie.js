/// <reference path="../pb_data/types.d.ts" />

/* Terminologie : une explication pour chaque terme (un exemple concret ou
   une précision), envoyée avec la correction comme pour les pièces. Elle
   va dans le champ « explication » des questions, créé pour les pièces. */
migrate((app) => {
  const explications = {};
  for (const t of JSON.parse(toString($os.readFile("donnees/terminologie.json")))) {
    if (t.explication) explications[t.reponse] = t.explication;
  }
  for (const question of app.findRecordsByFilter("questions", "mode = 'terminologie'", "", 0, 0)) {
    const explication = explications[question.getString("reponse")];
    if (!explication) continue;
    question.set("explication", explication);
    app.save(question);
  }
}, () => {
  // Rien à défaire : sans explication, la correction s'affiche simplement sans.
});
