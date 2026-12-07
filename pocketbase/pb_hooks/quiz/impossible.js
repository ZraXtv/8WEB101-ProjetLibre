/// <reference path="../../pb_data/types.d.ts" />

/* Difficulté « Impossible » (photos de modèles) : un quart de la photo
   pendant une seconde, puis le joueur écrit sa réponse.
   - Le modèle rapporte ×3, la marque seule ×1 (100 points de base, plus le
     bonus de rapidité).
   - Le modèle seul suffit : « 205 », « Peugeot 205 » et « peugeot205 »
     valent tous le modèle ; « Peugeot » seul vaut la marque.
   - Majuscules, accents, espaces, tirets et autres signes ne comptent pas,
     et une lettre d'écart est tolérée, jamais un chiffre (« 206 » n'est pas
     « 205 »). La vraie écriture est montrée au joueur après la réponse. */

const IMPOSSIBLE = {
  mode: "modele",
  affichageMs: 1000,  // durée d'affichage du quart
  coefModele: 3,
  coefMarque: 1,
};

/* Marques en plusieurs mots ou avec un tiret : sans cette liste, la marque
   serait le premier mot (« GAZ-24 » → GAZ, « Peugeot 205 » → Peugeot). */
const MARQUES_COMPOSEES = [
  "Mercedes-Benz", "Mercedes-AMG", "Rolls-Royce", "Matra-Simca", "Simca-Talbot",
  "Alfa Romeo", "Aston Martin", "Land Rover", "Range Rover", "De Tomaso", "Benz & Cie",
].sort((a, b) => b.length - a.length);

/* Noms courants acceptés pour la marque, en plus de son nom complet
   (formes déjà normalisées : minuscules, sans accent ni signe). */
const ALIAS_MARQUES = {
  volkswagen: ["vw"],
  mercedesbenz: ["mercedes", "merco", "benz"],
  alfaromeo: ["alfa"],
  chevrolet: ["chevy"],
  rollsroyce: ["rolls", "rr"],
  lamborghini: ["lambo"],
  astonmartin: ["aston"],
  citroen: ["citron"],
};

/** Minuscules, sans accent ni signe : « Citroën 2 CV » → « citroen2cv ». */
function normaliser(texte) {
  return String(texte || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Sépare la marque et le(s) modèle(s) : « Renault 15 ou 17 » →
    { marque: "Renault", modeles: ["15", "17"] }. Un nom sans marque
    (« EV1 ») n'a que son modèle. */
function decouper(nom) {
  const minuscules = nom.toLowerCase();
  const composee = MARQUES_COMPOSEES.find((m) => {
    const b = m.toLowerCase();
    return minuscules.startsWith(`${b} `) || minuscules.startsWith(`${b}-`);
  });
  const marque = composee ? nom.slice(0, composee.length) : nom.split(/[ -]/)[0];
  const reste = nom.slice(marque.length).replace(/^[ -]+/, "");
  if (!reste) return { marque: null, modeles: [nom] };
  return { marque, modeles: reste.split(/ ou /i) };
}

function distance(a, b) {
  const ligne = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let precedent = ligne[0];
    ligne[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const sauvegarde = ligne[j];
      ligne[j] = Math.min(ligne[j] + 1, ligne[j - 1] + 1, precedent + (a[i - 1] === b[j - 1] ? 0 : 1));
      precedent = sauvegarde;
    }
  }
  return ligne[b.length];
}

/** Égal, ou une lettre d'écart sur un nom d'au moins 4 caractères, à
    condition que les chiffres soient exactement les mêmes. */
function proche(saisie, cible) {
  if (!saisie || !cible) return false;
  if (saisie === cible) return true;
  const chiffres = (t) => t.replace(/[^0-9]/g, "");
  return cible.length >= 4 && chiffres(saisie) === chiffres(cible) && distance(saisie, cible) <= 1;
}

/** Ce que la saisie a trouvé pour cette réponse : 2 le modèle, 1 la marque,
    0 rien. */
function evaluer(saisie, nom) {
  const s = normaliser(saisie);
  if (!s) return 0;
  const { marque, modeles } = decouper(nom);
  const marqueNorm = marque ? normaliser(marque) : "";
  const formesMarque = marque ? [marqueNorm].concat(ALIAS_MARQUES[marqueNorm] || []) : [];
  const modelesNorm = modeles.map(normaliser);

  // Le modèle seul, ou la marque (ou un nom courant) suivie du modèle.
  for (const m of modelesNorm) {
    if (proche(s, m)) return 2;
    for (const f of formesMarque) if (proche(s, f + m)) return 2;
  }
  // La marque seule, ou la marque suivie d'un autre modèle : la marque.
  for (const f of formesMarque) {
    if (proche(s, f) || s.startsWith(f)) return 1;
    if (f.length >= 5 && proche(s.slice(0, f.length), f)) return 1;
  }
  return 0;
}

module.exports = { IMPOSSIBLE, normaliser, decouper, evaluer };
