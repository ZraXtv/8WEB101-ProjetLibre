/// <reference path="../pb_data/types.d.ts" />

/* Entraînement : retenir si la dernière séance a été arrêtée (bouton
   « Arrêter », qui affiche le bilan) ou simplement abandonnée (page quittée).
   Au retour, le bilan d'une séance abandonnée est rappelé au joueur. */
migrate((app) => {
  const entrainements = app.findCollectionByNameOrId("entrainements");
  if (!entrainements.fields.getByName("seance_close")) {
    entrainements.fields.add(new BoolField({ name: "seance_close" }));
    app.save(entrainements);
  }
}, (app) => {
  const entrainements = app.findCollectionByNameOrId("entrainements");
  entrainements.fields.removeByName("seance_close");
  app.save(entrainements);
});
