/// <reference path="../pb_data/types.d.ts" />

/* Fiches de marques : les sigles suivent tous le même format, le sigle,
   puis les mots qui le forment avec les lettres reprises en majuscules,
   puis la traduction (PROTON : PeRusahaan OTOmobil Nasional, « entreprise
   automobile nationale »). Recharge le champ « infos » des logos depuis
   donnees/questions.json pour les bases déjà créées. */
migrate((app) => {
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
}, () => {
  // Rien à défaire : les anciennes formulations n'ont pas à revenir.
});
