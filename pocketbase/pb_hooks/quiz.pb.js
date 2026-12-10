/// <reference path="../pb_data/types.d.ts" />

/* API du quiz, sous /api/quiz/. Reprend les règles de l'ancienne version
   Flask (backup/backend/app.py) :
   - le navigateur ne reçoit jamais la bonne réponse avant d'avoir répondu ;
   - le temps de réponse est mesuré par le serveur, pas par le navigateur ;
   - la question suivante n'est envoyée (et son chrono lancé) que sur demande,
     pour que la lecture de la correction ne soit pas décomptée.
   Les comptes (inscription, connexion) sont ceux de PocketBase :
   /api/collections/users/... */

// ---- Joueur connecté --------------------------------------------------------

routerAdd("GET", "/api/quiz/moi", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");
  return e.json(200, {
    id: j.id, nom: j.getString("name"), role: j.getString("role") || "membre",
    region: j.getString("region") || null,
  });
});

// Changement de région depuis la page « Profil » (vide = non précisée).
routerAdd("PATCH", "/api/quiz/moi", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const { regionValide } = require(`${__hooks}/quiz/regions.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");

  const region = String((e.requestInfo().body || {}).region || "").trim().toLowerCase();
  if (region && !regionValide(region)) return q.erreur(e, 400, "Région inconnue.");
  j.set("region", region);
  $app.save(j);
  return e.json(200, {
    id: j.id, nom: j.getString("name"), role: j.getString("role") || "membre", region: region || null,
  });
});

routerAdd("GET", "/api/quiz/regions", (e) => {
  return e.json(200, require(`${__hooks}/quiz/regions.js`).listerRegions());
});

// ---- Épreuves ---------------------------------------------------------------

routerAdd("GET", "/api/quiz/modes", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const compteurs = {};
  for (const ligne of q.lignes(
    "SELECT mode, COUNT(*) AS nombre FROM questions WHERE actif = TRUE GROUP BY mode", {},
    { mode: "", nombre: 0 },
  )) compteurs[ligne.mode] = ligne.nombre;

  // Le Zoom n'a pas de questions à lui : il compte celles qui ont leurs gros plans.
  compteurs.zoom = require(`${__hooks}/quiz/zoom.js`).nombreJouables($app);
  return e.json(200, Object.keys(q.MODES).map((mode) => ({
    mode, titre: q.MODES[mode].titre, questions: compteurs[mode] || 0,
    coefficient: q.MODES[mode].coefficient,
  })));
});

// ---- Parties ----------------------------------------------------------------

routerAdd("POST", "/api/quiz/parties", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const corps = e.requestInfo().body || {};
  const mode = String(corps.mode || "").trim();
  const difficulte = String(corps.difficulte || "toutes").trim();

  if (!q.MODES[mode]) return q.erreur(e, 400, "Mode de jeu inconnu.");
  if (!(difficulte in q.DIFFICULTES)) return q.erreur(e, 400, "Difficulté inconnue.");
  const impossible = difficulte === "impossible";
  if (impossible && mode !== require(`${__hooks}/quiz/impossible.js`).IMPOSSIBLE.mode) {
    return q.erreur(e, 400, "La difficulté Impossible se joue avec les photos de modèles.");
  }

  const j = q.joueur(e);
  const region = j ? j.getString("region") : "";

  // La difficulté dépend de la région du joueur : le filtre se fait donc
  // ici plutôt que dans la requête.
  const voulue = q.DIFFICULTES[difficulte];
  const zoom = mode === "zoom" ? require(`${__hooks}/quiz/zoom.js`) : null;
  if (zoom && impossible) return q.erreur(e, 400, "La difficulté Impossible ne se joue pas en Zoom.");
  const { niveau, leurresDe, jouables: toutesJouables } = zoom
    ? zoom.preparerTirageZoom($app, region)
    : q.preparerTirage($app, mode, region);
  // Impossible : seulement les photos dont les quarts existent.
  const jouables = toutesJouables.filter((r) => (voulue === null || niveau[r.id] === voulue)
    && (!impossible || r.getString("fichier")));
  if (!jouables.length) {
    return q.erreur(e, 409, "Pas encore assez de questions dans ce mode. Revenez bientôt !");
  }

  // Zoom : les trois épreuves à tour de rôle, pas seulement des modèles.
  const tirage = zoom
    ? zoom.tirerMelange(jouables, q.NB_QUESTIONS)
    : q.melanger(jouables.slice()).slice(0, q.NB_QUESTIONS);

  let partie, premiere;
  $app.runInTransaction((tx) => {
    partie = new Record(tx.findCollectionByNameOrId("parties"));
    if (j) partie.set("utilisateur", j.id);
    partie.set("mode", mode);
    partie.set("difficulte", difficulte);
    partie.set("nb_questions", tirage.length);
    partie.set("score", 0);
    partie.set("bonnes_reponses", 0);
    partie.set("terminee", false);
    // Le chrono de la première question part dès son envoi.
    partie.set("debut_question", Date.now());
    tx.save(partie);

    const collection = tx.findCollectionByNameOrId("questions_partie");
    tirage.forEach((question, position) => {
      const bonne = question.getString("reponse");
      // Impossible : la réponse s'écrit, et un quart de la photo est tiré.
      const propositions = impossible ? [] : q.melanger(leurresDe(question).concat([bonne]));
      const qp = new Record(collection);
      qp.set("partie", partie.id);
      qp.set("position", position);
      qp.set("question", question.id);
      qp.set("propositions", propositions);
      qp.set("difficulte", niveau[question.id]);
      if (impossible) qp.set("quart", Math.floor(Math.random() * 4));
      qp.set("repondue", false);
      tx.save(qp);
      if (position === 0) premiere = qp;
    });
  });

  return e.json(201, {
    partieId: partie.id,
    mode,
    titre: q.MODES[mode].titre,
    question: q.questionPublique(tirage[0], premiere, partie),
  });
});

routerAdd("POST", "/api/quiz/parties/{id}/question", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const { partie, reponse } = q.partieDe(e);
  if (reponse) return reponse;

  const courante = q.questionCourante($app, partie);
  if (partie.getBool("terminee") || !courante) {
    return q.erreur(e, 409, "Plus aucune question en attente.");
  }
  // Redemander la question ne remet pas le chrono à zéro.
  if (!partie.getFloat("debut_question")) {
    partie.set("debut_question", Date.now());
    $app.save(partie);
  }
  const question = $app.findRecordById("questions", courante.getString("question"));
  return e.json(200, { question: q.questionPublique(question, courante, partie) });
});

routerAdd("POST", "/api/quiz/parties/{id}/reponse", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const corps = e.requestInfo().body || {};
  // Une réponse vide signifie que le temps est écoulé côté navigateur.
  const choix = String(corps.choix || "").trim().slice(0, 100);

  const { partie, reponse } = q.partieDe(e);
  if (reponse) return reponse;

  // En transaction : deux réponses envoyées en même temps ne peuvent pas
  // compter deux fois. Toutes les lectures passent par « tx ».
  let statut = 200, resultat = null;
  $app.runInTransaction((tx) => {
    const p = tx.findRecordById("parties", partie.id);
    if (p.getBool("terminee")) { statut = 409; resultat = { erreur: "Cette partie est déjà terminée." }; return; }

    const courante = q.questionCourante(tx, p);
    if (!courante) { statut = 409; resultat = { erreur: "Plus aucune question en attente." }; return; }

    const impossible = p.getString("difficulte") === "impossible";
    const propositions = q.propositionsDe(courante);
    if (choix && !impossible && propositions.indexOf(choix) === -1) {
      statut = 400; resultat = { erreur: "Cette réponse ne fait pas partie des propositions." };
      return;
    }

    // Temps mesuré côté serveur : une durée envoyée par le navigateur serait
    // triviale à falsifier pour gonfler le bonus de rapidité. Sans chrono
    // démarré, la question n'a jamais été demandée : hors délai.
    const debut = p.getFloat("debut_question");
    let dureeMs = debut ? Math.round(Date.now() - debut) : null;
    // Une réponse vide est envoyée par le navigateur quand son chrono atteint
    // zéro : c'est un temps écoulé, même si le serveur compte encore dans la
    // marge réseau (sinon le joueur verrait « Raté » sans avoir rien choisi).
    const tempsEcoule = !choix || dureeMs === null
      || dureeMs > q.DUREE_MAX_QUESTION_MS + q.TOLERANCE_RESEAU_MS;
    if (dureeMs === null) dureeMs = q.DUREE_MAX_QUESTION_MS;

    const question = tx.findRecordById("questions", courante.getString("question"));
    const bonneReponse = question.getString("reponse");
    // Impossible : 2 = modèle trouvé, 1 = marque seulement, 0 = rien.
    const ip = require(`${__hooks}/quiz/impossible.js`);
    const trouve = impossible && !tempsEcoule ? ip.evaluer(choix, bonneReponse) : 0;
    const correcte = impossible ? trouve === 2 : !tempsEcoule && choix === bonneReponse;

    let points = 0, bonus = 0;
    // Zoom : niveau affiché au moment de répondre, d'après le temps mesuré
    // par le serveur (un palier toutes les 5 s).
    const zoomModule = p.getString("mode") === "zoom" ? require(`${__hooks}/quiz/zoom.js`) : null;
    const zoom = zoomModule ? zoomModule.ZOOM : null;
    const niveauZoom = zoom ? Math.min(zoom.niveaux, 1 + Math.floor(dureeMs / zoom.paliersMs)) : null;
    if (zoom && correcte) {
      // Plus tôt on reconnaît l'image, plus on gagne : de 400 points à la
      // première seconde à 100 à la fin, en baissant régulièrement. Pas de
      // bonus de rapidité, le barème en tient déjà lieu.
      points = zoomModule.pointsZoom(dureeMs);
    } else if (impossible && trouve > 0) {
      // Base fixe : ×3 pour le modèle, ×1 pour la marque, plus la rapidité.
      const rapidite = Math.max(0, q.DUREE_MAX_QUESTION_MS - dureeMs) / q.DUREE_MAX_QUESTION_MS;
      bonus = Math.floor(q.BONUS_RAPIDITE_MAX * rapidite);
      points = q.POINTS_BASE * (trouve === 2 ? ip.IMPOSSIBLE.coefModele : ip.IMPOSSIBLE.coefMarque) + bonus;
    } else if (correcte && !impossible && !q.MODES[question.getString("mode")].sansPoints) {
      // Partie normale (la terminologie, sans points, n'en a pas).
      const rapidite = Math.max(0, q.DUREE_MAX_QUESTION_MS - dureeMs) / q.DUREE_MAX_QUESTION_MS;
      bonus = Math.floor(q.BONUS_RAPIDITE_MAX * rapidite);
      const niveau = courante.getInt("difficulte") || question.getInt("difficulte");
      // Le coefficient de l'épreuve ne touche que la base : le bonus de
      // rapidité reste le même partout.
      const coefficient = q.MODES[question.getString("mode")].coefficient;
      points = Math.round(q.POINTS_BASE * niveau * coefficient) + bonus;
    }

    courante.set("repondue", true);
    courante.set("reponse_donnee", choix);
    courante.set("correcte", correcte);
    courante.set("duree_ms", dureeMs);
    if (impossible) courante.set("trouve", trouve);
    tx.save(courante);

    // Le compte inclut la réponse qu'on vient d'enregistrer : un palier pile
    // atteint signifie que le badge vient d'être débloqué.
    let badgeDebloque = null;
    const proprietaire = p.getString("utilisateur");
    if (correcte && proprietaire && question.getString("mode") === "logo") {
      const bonnes = q.bonnesParMarque(tx, proprietaire, bonneReponse)[bonneReponse] || 0;
      const palier = q.PALIERS_BADGES.find((pal) => pal.seuil === bonnes);
      if (palier) badgeDebloque = { marque: bonneReponse, palier: palier.nom };
    }

    const terminee = !q.questionCourante(tx, p);
    p.set("score", p.getInt("score") + points);
    p.set("bonnes_reponses", p.getInt("bonnes_reponses") + (correcte ? 1 : 0));
    p.set("debut_question", 0);
    if (terminee) {
      p.set("terminee", true);
      p.set("date_fin", new DateTime());
    }
    tx.save(p);

    resultat = {
      correcte,
      tempsEcoule,
      bonneReponse,
      revision: q.lienRevision(question),
      // Épreuve de la question : le libellé de l'explication en dépend
      // (« À quoi ça sert » pour une pièce, « Le saviez-vous » pour un terme).
      modeQuestion: question.getString("mode"),
      explication: question.getString("explication") || null,
      credit: q.creditDe(question),
      infos: q.infosDe(question),
      points,
      bonusRapidite: bonus,
      niveauZoom,
      dureeMs,
      score: p.getInt("score"),
      bonnesReponses: p.getInt("bonnes_reponses"),
      terminee,
      badgeDebloque,
      // Comment reconnaître le modèle : envoyé seulement une fois la réponse
      // donnée, sinon il servirait d'antisèche.
      astuce: question.getString("astuce") || null,
      // Impossible : ce qui a été trouvé, la marque attendue, et la photo
      // entière (enfin servie) avec le quart montré.
      impossible: impossible ? {
        trouve,
        marque: ip.decouper(bonneReponse).marque,
        quart: courante.getInt("quart"),
        imageEntiere: `/api/quiz/parties/${p.id}/image?q=${courante.getInt("position")}&entiere=1`,
      } : null,
    };
  });
  return e.json(statut, resultat);
});

/* Image de la question en cours. Pas de vérification du joueur : une balise
   <img> n'envoie pas le jeton de connexion. L'identifiant de partie, aléatoire
   et connu du seul joueur, suffit ; et seule l'image de la question déjà
   affichée (chrono démarré) est servie, jamais celle de la suivante. */
routerAdd("GET", "/api/quiz/parties/{id}/image", (e) => {
  let partie;
  try {
    partie = $app.findRecordById("parties", e.request.pathValue("id"));
  } catch (_) {
    return e.json(404, { erreur: "Partie introuvable." });
  }
  const q = require(`${__hooks}/quiz/commun.js`);
  const impossible = partie.getString("difficulte") === "impossible";

  // Photo entière d'une question déjà répondue (correction en Impossible).
  if (e.request.url.query().get("entiere") === "1") {
    const position = Number(e.request.url.query().get("q"));
    const repondues = $app.findRecordsByFilter(
      "questions_partie", "partie = {:p} && position = {:pos} && repondue = true", "", 1, 0,
      { p: partie.id, pos: position },
    );
    if (!repondues.length) return e.json(404, { erreur: "Aucune image à afficher." });
    const question = $app.findRecordById("questions", repondues[0].getString("question"));
    e.response.header().set("Cache-Control", "no-store, private");
    const stockage = $app.newFilesystem();
    try {
      stockage.serve(e.response, e.request, `${question.baseFilesPath()}/${question.getString("image")}`, "image");
    } finally {
      stockage.close();
    }
    return;
  }

  const courante = q.questionCourante($app, partie);
  if (!courante || !partie.getFloat("debut_question")) {
    return e.json(404, { erreur: "Aucune image à afficher." });
  }
  const question = $app.findRecordById("questions", courante.getString("question"));
  // Terminologie : question sans image.
  if (!question.getString("image")) return e.json(404, { erreur: "Aucune image à afficher." });
  e.response.header().set("Cache-Control", "no-store, private");
  // Zoom : le niveau demandé (?niveau=1 à 4), seulement s'il est déjà
  // dévoilé. Le serveur en juge d'après l'heure d'envoi de la question :
  // demander le niveau 4 dès la première seconde est refusé. Le niveau 4 est
  // l'image entière, servie plus bas comme pour les autres épreuves.
  if (partie.getString("mode") === "zoom") {
    const zoom = require(`${__hooks}/quiz/zoom.js`);
    const demande = Number(e.request.url.query().get("niveau")) || 1;
    if (demande < 1 || demande > zoom.ZOOM.niveaux) return e.json(400, { erreur: "Niveau inconnu." });
    if (demande > zoom.niveauAtteint(partie)) return e.json(403, { erreur: "Ce niveau n'est pas encore dévoilé." });
    if (demande < zoom.ZOOM.niveaux) {
      let octets;
      try {
        octets = $os.readFile(zoom.cheminGrosPlan(question, demande));
      } catch (_) {
        return e.json(404, { erreur: "Gros plan introuvable." });
      }
      return e.blob(200, "image/jpeg", octets);
    }
  }
  // Impossible : seulement le quart tiré au sort (préparé par
  // outils/decouper_quarts.py), jamais la photo entière avant la réponse.
  if (impossible) {
    const fichier = `donnees/images/quarts/${question.getString("fichier")}-${courante.getInt("quart")}.jpg`;
    let octets;
    try {
      octets = $os.readFile(fichier);
    } catch (_) {
      return e.json(404, { erreur: "Quart de photo introuvable." });
    }
    return e.blob(200, "image/jpeg", octets);
  }
  const stockage = $app.newFilesystem();
  try {
    stockage.serve(e.response, e.request, `${question.baseFilesPath()}/${question.getString("image")}`, "image");
  } finally {
    stockage.close();
  }
});

// ---- Classement et statistiques ---------------------------------------------

routerAdd("GET", "/api/quiz/classement", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const mode = String(e.request.url.query().get("mode") || "").trim();
  if (mode && !q.MODES[mode]) return q.erreur(e, 400, "Mode inconnu.");
  if (mode && q.MODES[mode].sansPoints) return q.erreur(e, 400, "Cette épreuve n'a pas de classement.");
  // Joueur connecté : sa ligne est marquée (« moi ») pour être mise en
  // évidence, sans envoyer l'identifiant des autres joueurs.
  const j = q.joueur(e);
  const moi = j ? j.id : "";

  return e.json(200, q.lignes(
    // Jamais NULL : PocketBase ne sait pas le ranger dans un champ texte, et la
    // requête entière échouait pour un joueur sans région.
    "SELECT u.name AS nom, COALESCE(u.region, '') AS region, MAX(p.score) AS meilleur_score, " +
    "COUNT(*) AS parties_jouees, " +
    "SUM(p.bonnes_reponses) AS total_bonnes, (p.utilisateur = {:moi}) AS moi " +
    "FROM parties p JOIN users u ON u.id = p.utilisateur " +
    // Les parties de terminologie ne rapportent aucun point : hors classement.
    "WHERE p.terminee = TRUE AND p.mode != 'terminologie' AND ({:mode} = '' OR p.mode = {:mode}) " +
    "GROUP BY p.utilisateur ORDER BY meilleur_score DESC LIMIT 50",
    { mode, moi },
    { nom: "", region: "", meilleur_score: 0, parties_jouees: 0, total_bonnes: 0, moi: false },
  ));
});

/* Position du joueur connecté dans le classement, pour l'afficher quand il
   n'est pas dans les 50 premiers. Rang = 1 + nombre de joueurs dont le
   meilleur score est strictement supérieur (mêmes filtres que le
   classement). 204 si le joueur n'a pas encore de partie classée. */
routerAdd("GET", "/api/quiz/classement/moi", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");
  const mode = String(e.request.url.query().get("mode") || "").trim();
  if (mode && !q.MODES[mode]) return q.erreur(e, 400, "Mode inconnu.");
  if (mode && q.MODES[mode].sansPoints) return q.erreur(e, 400, "Cette épreuve n'a pas de classement.");

  const filtre = "p.terminee = TRUE AND p.mode != 'terminologie' AND ({:mode} = '' OR p.mode = {:mode})";
  const ligne = q.lignes(
    "SELECT COUNT(*) AS parties_jouees, COALESCE(MAX(p.score), 0) AS meilleur_score, " +
    `COALESCE(SUM(p.bonnes_reponses), 0) AS total_bonnes FROM parties p WHERE p.utilisateur = {:u} AND ${filtre}`,
    { u: j.id, mode },
    { parties_jouees: 0, meilleur_score: 0, total_bonnes: 0 },
  )[0];
  if (!ligne.parties_jouees) return e.noContent(204);

  const devant = q.lignes(
    `SELECT COUNT(*) AS n FROM (SELECT MAX(p.score) AS meilleur FROM parties p WHERE ${filtre} ` +
    "AND p.utilisateur != '' GROUP BY p.utilisateur HAVING meilleur > {:score})",
    { mode, score: ligne.meilleur_score },
    { n: 0 },
  )[0].n;

  return e.json(200, {
    rang: devant + 1, nom: j.getString("name"), region: j.getString("region") || "", moi: true, ...ligne,
  });
});

routerAdd("GET", "/api/quiz/mes-statistiques", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");
  const params = { u: j.id };

  const global = q.lignes(
    "SELECT COUNT(*) AS parties, COALESCE(MAX(score), 0) AS meilleur, " +
    "COALESCE(SUM(bonnes_reponses), 0) AS bonnes, COALESCE(SUM(nb_questions), 0) AS posees " +
    "FROM parties WHERE utilisateur = {:u} AND terminee = TRUE",
    params, { parties: 0, meilleur: 0, bonnes: 0, posees: 0 },
  )[0];

  const parMode = q.lignes(
    "SELECT mode, COUNT(*) AS parties, MAX(score) AS meilleur, SUM(bonnes_reponses) AS bonnes, " +
    "SUM(nb_questions) AS posees FROM parties WHERE utilisateur = {:u} AND terminee = TRUE GROUP BY mode",
    params, { mode: "", parties: 0, meilleur: 0, bonnes: 0, posees: 0 },
  );

  const recentes = q.lignes(
    "SELECT mode, score, bonnes_reponses, nb_questions, date_fin FROM parties " +
    "WHERE utilisateur = {:u} AND terminee = TRUE ORDER BY date_fin DESC LIMIT 10",
    params, { mode: "", score: 0, bonnes_reponses: 0, nb_questions: 0, date_fin: "" },
  );

  return e.json(200, { global_: global, parMode, recentes });
});

/* Courbe de progression : le score de chaque partie terminée, de la plus
   ancienne à la plus récente. Les parties ont toutes 10 questions ; seul
   le coefficient de l'épreuve (×1,5 pour les modèles) change le barème.
   Limitée aux 300 dernières parties pour garder un graphique lisible. */
routerAdd("GET", "/api/quiz/ma-progression", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");

  const parties = q.lignes(
    "SELECT mode, difficulte, score, bonnes_reponses, nb_questions, date_fin FROM parties " +
    // Sans les parties de terminologie : toujours 0 point, elles tireraient
    // la courbe vers le bas.
    "WHERE utilisateur = {:u} AND terminee = TRUE AND mode != 'terminologie' " +
    "ORDER BY date_fin DESC LIMIT {:max}",
    { u: j.id, max: 300 },
    { mode: "", difficulte: "", score: 0, bonnes_reponses: 0, nb_questions: 0, date_fin: "" },
  ).reverse();

  return e.json(200, { parties });
});

// ---- Badges -----------------------------------------------------------------

/* Un badge par marque du quiz des logos : bronze, argent puis or selon le
   nombre de fois où le joueur a trouvé son logo. */
routerAdd("GET", "/api/quiz/mes-badges", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");

  const compteurs = q.bonnesParMarque($app, j.id);
  const rang = { bronze: 1, argent: 2, or: 3 };
  const badges = $app.findRecordsByFilter("questions", "mode = 'logo' && actif = true", "", 0, 0)
    .map((r) => {
      const marque = r.getString("reponse");
      const bonnes = compteurs[marque] || 0;
      return {
        marque,
        bonnes,
        palier: q.palierAtteint(bonnes),
        prochain: q.prochainPalier(bonnes),
        // Logo montré seulement pour une marque déjà trouvée : sinon la page
        // servirait d'antisèche pour le quiz des logos.
        logo: bonnes > 0 ? `/api/quiz/mes-badges/${r.id}/logo` : null,
      };
    })
    .sort((a, b) => (rang[b.palier] || 0) - (rang[a.palier] || 0)
      || b.bonnes - a.bonnes || a.marque.localeCompare(b.marque));

  return e.json(200, { paliers: q.PALIERS_BADGES, badges });
});

// Logo d'un badge (chargé par fetch avec le jeton du joueur).
routerAdd("GET", "/api/quiz/mes-badges/{id}/logo", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  const j = q.joueur(e);
  if (!j) return q.erreur(e, 401, "Non connecté.");
  let question;
  try {
    question = $app.findRecordById("questions", e.request.pathValue("id"));
  } catch (_) {
    return q.erreur(e, 404, "Logo introuvable.");
  }
  const marque = question.getString("reponse");
  if (question.getString("mode") !== "logo" || !q.bonnesParMarque($app, j.id, marque)[marque]) {
    return q.erreur(e, 404, "Logo introuvable.");
  }
  e.response.header().set("Cache-Control", "private, max-age=3600");
  const stockage = $app.newFilesystem();
  try {
    stockage.serve(e.response, e.request, `${question.baseFilesPath()}/${question.getString("image")}`, "image");
  } finally {
    stockage.close();
  }
});

// ---- Administration ---------------------------------------------------------

routerAdd("GET", "/api/quiz/admin/questions", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  if (!q.estAdmin(e)) return q.erreur(e, 403, "Accès réservé aux administrateurs.");
  // Combien de fois chaque question a été posée, et réussie : de quoi voir
  // celles qui sont mal calibrées (trop faciles, trop dures). Une seule
  // requête groupée plutôt qu'un comptage par question.
  const stats = {};
  for (const ligne of q.lignes(
    "SELECT question, COUNT(*) AS posees, SUM(CASE WHEN correcte THEN 1 ELSE 0 END) AS bonnes " +
    "FROM questions_partie WHERE repondue = TRUE GROUP BY question",
    {}, { question: "", posees: 0, bonnes: 0 },
  )) stats[ligne.question] = ligne;

  return e.json(200, $app.findRecordsByFilter("questions", "", "mode,reponse", 0, 0).map((r) => ({
    id: r.id,
    mode: r.getString("mode"),
    reponse: r.getString("reponse"),
    difficulte: r.getInt("difficulte"),
    actif: r.getBool("actif"),
    licence: r.getString("licence"),
    auteur: r.getString("auteur"),
    // Les questions de terminologie n'ont pas d'image : pas de vignette.
    image: !!r.getString("image"),
    posees: (stats[r.id] || {}).posees || 0,
    bonnes: (stats[r.id] || {}).bonnes || 0,
  })));
});

/* Modification groupée (page d'administration) : { ids: [...], actif?,
   difficulte? }. Tout ou rien, dans une transaction : une question
   introuvable annule l'ensemble. */
routerAdd("POST", "/api/quiz/admin/questions/lot", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  if (!q.estAdmin(e)) return q.erreur(e, 403, "Accès réservé aux administrateurs.");

  const corps = e.requestInfo().body || {};
  const ids = Array.isArray(corps.ids) ? [...new Set(corps.ids.map(String))] : [];
  if (!ids.length) return q.erreur(e, 400, "Aucune question sélectionnée.");
  if (ids.length > 2000) return q.erreur(e, 400, "Trop de questions d'un coup.");
  const avecActif = "actif" in corps, avecDifficulte = "difficulte" in corps;
  if (!avecActif && !avecDifficulte) return q.erreur(e, 400, "Rien à modifier.");
  const difficulte = Number(corps.difficulte);
  if (avecDifficulte && [1, 2, 3].indexOf(difficulte) === -1) {
    return q.erreur(e, 400, "La difficulté doit valoir 1, 2 ou 3.");
  }

  let statut = 200, resultat = null;
  try {
    $app.runInTransaction((tx) => {
      for (const id of ids) {
        const question = tx.findRecordById("questions", id);
        if (avecActif) question.set("actif", !!corps.actif);
        if (avecDifficulte) question.set("difficulte", difficulte);
        tx.save(question);
      }
    });
    resultat = { modifiees: ids.length };
  } catch (_) {
    statut = 404;
    resultat = { erreur: "Une des questions est introuvable : rien n'a été modifié." };
  }
  return e.json(statut, resultat);
});

routerAdd("PATCH", "/api/quiz/admin/questions/{id}", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  if (!q.estAdmin(e)) return q.erreur(e, 403, "Accès réservé aux administrateurs.");

  let question;
  try {
    question = $app.findRecordById("questions", e.request.pathValue("id"));
  } catch (_) {
    return q.erreur(e, 404, "Question introuvable.");
  }
  const corps = e.requestInfo().body || {};
  let modifie = false;
  if ("actif" in corps) {
    question.set("actif", !!corps.actif);
    modifie = true;
  }
  if ("difficulte" in corps) {
    const d = Number(corps.difficulte);
    if ([1, 2, 3].indexOf(d) === -1) return q.erreur(e, 400, "La difficulté doit valoir 1, 2 ou 3.");
    question.set("difficulte", d);
    modifie = true;
  }
  if (!modifie) return q.erreur(e, 400, "Rien à modifier.");
  $app.save(question);
  return e.json(200, { ok: true });
});

// Vignette pour la page d'administration (chargée par fetch avec le jeton).
routerAdd("GET", "/api/quiz/admin/questions/{id}/image", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  if (!q.estAdmin(e)) return q.erreur(e, 403, "Accès réservé aux administrateurs.");
  let question;
  try {
    question = $app.findRecordById("questions", e.request.pathValue("id"));
  } catch (_) {
    return q.erreur(e, 404, "Question introuvable.");
  }
  const stockage = $app.newFilesystem();
  try {
    stockage.serve(e.response, e.request, `${question.baseFilesPath()}/${question.getString("image")}`, "image");
  } finally {
    stockage.close();
  }
});

routerAdd("GET", "/api/quiz/admin/utilisateurs", (e) => {
  const q = require(`${__hooks}/quiz/commun.js`);
  if (!q.estAdmin(e)) return q.erreur(e, 403, "Accès réservé aux administrateurs.");
  // Une seule requête : jointure sur les parties terminées, groupée par
  // joueur. Jamais NULL (COALESCE) : PocketBase ne sait pas le ranger dans
  // un champ texte ou nombre.
  return e.json(200, q.lignes(
    "SELECT u.id AS id, u.name AS nom, u.email AS courriel, COALESCE(NULLIF(u.role, ''), 'membre') AS role, " +
    "COALESCE(u.region, '') AS region, u.created AS date_creation, COUNT(p.id) AS parties, " +
    "COALESCE(MAX(p.score), 0) AS meilleur_score, COALESCE(MAX(p.date_fin), '') AS derniere_partie " +
    "FROM users u LEFT JOIN parties p ON p.utilisateur = u.id AND p.terminee = TRUE " +
    "GROUP BY u.id ORDER BY u.created DESC",
    {}, {
      id: "", nom: "", courriel: "", role: "", region: "", date_creation: "",
      parties: 0, meilleur_score: 0, derniere_partie: "",
    },
  ));
});
