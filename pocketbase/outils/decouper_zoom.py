"""Prépare les gros plans de l'épreuve « Zoom ».

    python outils/decouper_zoom.py            (depuis le dossier pocketbase/)
    python outils/decouper_zoom.py --tout     (tout refaire)

Pour chaque image jouable en Zoom (logos, pièces, et modèles faciles), écrit
dans donnees/images/zoom/<épreuve>/ trois fichiers <nom>-1.jpg à <nom>-3.jpg :
des cadrages de plus en plus larges sur la même zone de l'image. Le niveau 4
est l'image entière, déjà en base.

Le gros plan doit montrer quelque chose : au centre des anneaux d'Audi, il
n'y a que du blanc. Le script cherche donc, sur une version réduite de
l'image, la zone où les contours sont les plus marqués (somme du gradient
dans une fenêtre glissante) et y centre les trois cadrages, emboîtés les uns
dans les autres pour que le dézoom reste continu.

Le script écrit aussi donnees/images/zoom/cadres.json : la position de
chaque cadrage dans l'image (fractions de la largeur et de la hauteur),
plus un cadrage de départ encore plus serré (niveau 0, jamais servi seul).
La page s'en sert pour un recul continu : chaque image arrive cadrée
exactement comme la précédente se terminait, puis recule jusqu'à son propre
cadrage. Ce n'est que de la géométrie, sans rien qui trahisse la réponse.

Pendant la question, le serveur n'envoie que le niveau atteint : l'image
entière ne quitte pas le serveur avant la fin du dernier palier. Relancer le
script après avoir ajouté ou remplacé une image ; seuls les gros plans
manquants ou plus anciens que leur image sont refaits.

Dépendance : Pillow (pip install pillow).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageFilter, ImageOps

RACINE = Path(__file__).resolve().parent.parent
DONNEES = RACINE / "donnees"
IMAGES = DONNEES / "images"
ZOOM = IMAGES / "zoom"

# Part du petit côté de l'image couverte par chaque niveau (le 4 est l'image
# entière). Plus le chiffre est petit, plus le gros plan est serré.
NIVEAUX = {1: 0.28, 2: 0.48, 3: 0.72}
DEPART = 0.18       # cadrage du tout début du recul, dans l'image du niveau 1
LARGEUR_MAX = 520   # pixels : un gros plan n'a pas besoin de plus
LARGEUR_MIN = 400   # pixels : un gros plan d'une petite image est agrandi
QUALITE = 72        # JPEG
ANALYSE = 96        # taille de l'image réduite sur laquelle on cherche le détail


def images_a_traiter():
    """(épreuve, nom, chemin de l'image) des questions jouables en Zoom."""
    questions = json.loads((DONNEES / "questions.json").read_text(encoding="utf-8"))
    for q in questions:
        if q["mode"] in ("logo", "piece") and q.get("fichier"):
            chemin = IMAGES / q["fichier"]
            yield q["mode"], chemin.stem, chemin
    # Modèles : seulement les faciles, les seuls qu'on peut espérer
    # reconnaître sur un détail.
    for m in json.loads((DONNEES / "modeles.json").read_text(encoding="utf-8")):
        if m.get("difficulte") == 1 and m.get("fichier"):
            chemin = IMAGES / m["fichier"]
            yield "modele", chemin.stem, chemin


def ouvrir(chemin):
    """Image en RVB ; la transparence des logos devient du blanc."""
    image = Image.open(chemin)
    if image.mode in ("RGBA", "LA", "P"):
        image = image.convert("RGBA")
        fond = Image.new("RGB", image.size, "white")
        fond.paste(image, mask=image.split()[-1])
        return fond
    return image.convert("RGB")


def centre_du_detail(image, cote_relatif):
    """Centre (x, y), en fractions de l'image, de la fenêtre carrée de côté
    cote_relatif × petit côté qui contient le plus de contours."""
    petite = ImageOps.grayscale(image)
    petite.thumbnail((ANALYSE, ANALYSE))
    contours = petite.filter(ImageFilter.FIND_EDGES)
    largeur, hauteur = contours.size
    valeurs = list(contours.tobytes())  # image en niveaux de gris : un octet par pixel
    # Les bords de l'image sortent souvent comme des contours : on les ignore.
    for y in range(hauteur):
        for x in range(largeur):
            if x in (0, largeur - 1) or y in (0, hauteur - 1):
                valeurs[y * largeur + x] = 0
    # Somme cumulée 2D pour évaluer chaque fenêtre en temps constant.
    cumul = [[0] * (largeur + 1) for _ in range(hauteur + 1)]
    for y in range(hauteur):
        ligne = 0
        for x in range(largeur):
            ligne += valeurs[y * largeur + x]
            cumul[y + 1][x + 1] = cumul[y][x + 1] + ligne
    cote = max(2, int(min(largeur, hauteur) * cote_relatif))
    meilleur, centre = -1, (0.5, 0.5)
    for y in range(0, hauteur - cote + 1):
        for x in range(0, largeur - cote + 1):
            somme = cumul[y + cote][x + cote] - cumul[y][x + cote] - cumul[y + cote][x] + cumul[y][x]
            # À détail égal, préférer le milieu de l'image, où est le sujet.
            dx, dy = (x + cote / 2) / largeur - 0.5, (y + cote / 2) / hauteur - 0.5
            score = somme * (1 - 0.6 * (dx * dx + dy * dy))
            if score > meilleur:
                meilleur, centre = score, ((x + cote / 2) / largeur, (y + cote / 2) / hauteur)
    return centre


def cadrage(image, centre, part):
    """Boîte carrée de côté part × petit côté, centrée sur centre, ramenée
    dans l'image si elle déborde."""
    largeur, hauteur = image.size
    cote = int(min(largeur, hauteur) * part)
    cx, cy = centre[0] * largeur, centre[1] * hauteur
    gauche = int(min(max(cx - cote / 2, 0), largeur - cote))
    haut = int(min(max(cy - cote / 2, 0), hauteur - cote))
    return gauche, haut, gauche + cote, haut + cote


def fractions(boite, image):
    """Boîte en pixels → [gauche, haut, droite, bas] en fractions de l'image."""
    largeur, hauteur = image.size
    return [round(boite[0] / largeur, 5), round(boite[1] / hauteur, 5),
            round(boite[2] / largeur, 5), round(boite[3] / hauteur, 5)]


def main():
    tout = "--tout" in sys.argv[1:]
    faits = ignores = absents = 0
    cadres = {}
    for mode, nom, chemin in images_a_traiter():
        if not chemin.exists():
            absents += 1
            continue
        dossier = ZOOM / mode
        sorties = {n: dossier / f"{nom}-{n}.jpg" for n in NIVEAUX}
        image = ouvrir(chemin)
        # Le centre est cherché pour le gros plan le plus serré ; les niveaux
        # suivants s'élargissent autour de lui. Calcul déterministe : les
        # cadrages sont recalculés à chaque passage, à l'identique.
        centre = centre_du_detail(image, NIVEAUX[1])
        cadres[f"{mode}/{nom}"] = [fractions(cadrage(image, centre, part), image)
                                   for part in (DEPART, *NIVEAUX.values())]
        if not tout and all(s.exists() and s.stat().st_mtime >= chemin.stat().st_mtime for s in sorties.values()):
            ignores += 1
            continue
        dossier.mkdir(parents=True, exist_ok=True)
        for niveau, part in NIVEAUX.items():
            morceau = image.crop(cadrage(image, centre, part))
            # Un gros plan sur un petit logo ne fait que quelques dizaines de
            # pixels : agrandi ici, il s'affiche à la même taille que les
            # autres (un peu flou, ce qui ne gâche rien au jeu).
            if max(morceau.size) < LARGEUR_MIN:
                rapport = LARGEUR_MIN / max(morceau.size)
                morceau = morceau.resize((round(morceau.width * rapport), round(morceau.height * rapport)), Image.LANCZOS)
            morceau.thumbnail((LARGEUR_MAX, LARGEUR_MAX))
            morceau.save(sorties[niveau], "JPEG", quality=QUALITE, optimize=True)
        faits += 1
    ZOOM.mkdir(parents=True, exist_ok=True)
    (ZOOM / "cadres.json").write_text(json.dumps(cadres, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    print(f"{faits} images découpées, {ignores} déjà à jour, {absents} introuvables, "
          f"{len(cadres)} cadrages dans cadres.json.")


if __name__ == "__main__":
    main()
