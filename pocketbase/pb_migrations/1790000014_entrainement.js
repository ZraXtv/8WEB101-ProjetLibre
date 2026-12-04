/// <reference path="../pb_data/types.d.ts" />

/* Mode entraînement : pas de points ni de partie enregistrée, une difficulté
   qui s'adapte au taux de réussite, et les questions ratées qui reviennent
   de plus en plus tard à mesure qu'on les réussit (répétition espacée).
   Les écarts se comptent en questions d'entraînement, d'une séance à l'autre.
   Seules les routes du jeu (pb_hooks) lisent et écrivent ces collections.

   Numérotée après la terminologie (1790000013), dont elle accepte l'épreuve.
   Une première version (1790000012_entrainement) a pu être appliquée sur une
   base de développement : les collections déjà là ne sont pas recréées, et
   la liste des épreuves des révisions est seulement complétée. */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const questions = app.findCollectionByNameOrId("questions");
  const existe = (nom) => {
    try { app.findCollectionByNameOrId(nom); return true; } catch (_) { return false; }
  };
  // Toutes les épreuves des questions (logo, modèle, pièce, terminologie…).
  const epreuves = questions.fields.getByName("mode").values;
  const sansAcces = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
  const nouvelle = (definition) => {
    const collection = new Collection(definition);
    for (const regle of Object.keys(sansAcces)) collection[regle] = null;
    return collection;
  };

  // ---- État d'entraînement d'un joueur (un enregistrement par joueur) ----
  if (!existe("entrainements")) {
    app.save(nouvelle({
      type: "base",
      name: "entrainements",
      fields: [
        { type: "relation", name: "utilisateur", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        // « toutes » (les épreuves en alternance) ou une seule épreuve.
        { type: "text", name: "modes", max: 20 },
        // Nombre total de questions d'entraînement répondues : l'horloge des
        // révisions (« revient dans 3 questions »).
        { type: "number", name: "compteur", onlyInt: true },
        // Niveau (1 à 3) et dernières réponses (1 = juste) de chaque épreuve.
        { type: "json", name: "niveaux", maxSize: 200 },
        { type: "json", name: "historiques", maxSize: 500 },
        { type: "text", name: "dernier_mode", max: 20 },
        // Question en cours, propositions figées au tirage.
        { type: "relation", name: "question", collectionId: questions.id, maxSelect: 1 },
        { type: "json", name: "propositions", maxSize: 2000 },
        { type: "number", name: "difficulte", onlyInt: true },
        { type: "bool", name: "a_revoir" },
        { type: "bool", name: "repondue" },
        // Bilan de la séance en cours.
        { type: "number", name: "seance_bonnes", onlyInt: true },
        { type: "number", name: "seance_ratees", onlyInt: true },
        { type: "autodate", name: "created", onCreate: true },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_entrainements_joueur ON entrainements (utilisateur)"],
    }));
  }

  // ---- Suivi de chaque question vue en entraînement ----
  if (!existe("revisions")) {
    app.save(nouvelle({
      type: "base",
      name: "revisions",
      fields: [
        { type: "relation", name: "utilisateur", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "question", collectionId: questions.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "select", name: "mode", values: epreuves, maxSelect: 1, required: true },
        // Écart actuel en questions (3, 6, 12…) et compteur auquel la question
        // redevient due.
        { type: "number", name: "ecart", onlyInt: true },
        { type: "number", name: "echeance", onlyInt: true },
        // Bonnes réponses d'affilée depuis la dernière erreur.
        { type: "number", name: "serie", onlyInt: true },
        // Plus à revoir : jamais ratée, ou réussie assez de fois de suite.
        { type: "bool", name: "apprise" },
        { type: "autodate", name: "created", onCreate: true },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_revisions_question ON revisions (utilisateur, question)",
        "CREATE INDEX idx_revisions_dues ON revisions (utilisateur, mode, apprise, echeance)",
      ],
    }));
  } else {
    // Créée par la première version : on y ajoute les épreuves arrivées depuis.
    const revisions = app.findCollectionByNameOrId("revisions");
    const mode = revisions.fields.getByName("mode");
    const manquantes = epreuves.filter((e) => mode.values.indexOf(e) === -1);
    if (manquantes.length) {
      mode.values = mode.values.concat(manquantes);
      app.save(revisions);
    }
  }

  // ---- Journal des réponses d'entraînement (les badges en tiennent compte) ----
  if (!existe("reponses_entrainement")) {
    app.save(nouvelle({
      type: "base",
      name: "reponses_entrainement",
      fields: [
        { type: "relation", name: "utilisateur", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "question", collectionId: questions.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "bool", name: "correcte" },
        { type: "autodate", name: "created", onCreate: true },
      ],
      indexes: ["CREATE INDEX idx_reponses_entrainement ON reponses_entrainement (utilisateur, correcte)"],
    }));
  }
}, (app) => {
  for (const nom of ["reponses_entrainement", "revisions", "entrainements"]) {
    try { app.delete(app.findCollectionByNameOrId(nom)); } catch (_) { /* déjà absente */ }
  }
});
