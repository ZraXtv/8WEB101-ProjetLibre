"""Prépare les gros plans de l'épreuve « Zoom ».

    python outils/decouper_zoom.py            (depuis le dossier pocketbase/)
    python outils/decouper_zoom.py --tout     (tout refaire)

Pour chaque image jouable en Zoom (logos, pièces, et modèles faciles), écrit
dans donnees/images/zoom/<épreuve>/ trois fichiers <nom>-1.jpg à <nom>-3.jpg :
des cadrages de plus en plus larges sur la même zone de l'image. Le niveau 4
est l'image entière, déjà en base.

Les gros plans sont tirés de la version en haute définition de l'image
quand outils/sources_hd.py l'a préparée (à lancer avant ce script), sinon
de l'image du jeu. Le départ montre au moins PIXELS_MIN pixels de l'image
d'origine, pour rester net : une image trop petite pour cela n'est pas
jouable en Zoom.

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

# Part du petit côté de l'image que montre le tout début du recul. Les
# niveaux 1 à 3 s'espacent ensuite régulièrement jusqu'à l'image entière
# (niveau 4) : chacun est DEPART^(3/4), ^(2/4), ^(1/4), pour que la vue
# recule à la même vitesse à l'œil d'un bout à l'autre.
NIVEAUX = (1, 2, 3)
DEPART = 0.3
# Le départ montre au moins PIXELS_MIN pixels de l'image d'origine : sur une
# petite image, il est plus large (sinon le gros plan n'est que du flou).
PIXELS_MIN = 240
# Au-delà, l'image est trop petite pour un vrai zoom : elle n'est pas
# jouable en Zoom (ses gros plans sont supprimés, le serveur ne la tire pas).
DEPART_MAX = 0.6
LARGEUR_MAX = 720   # pixels : taille maximale d'un gros plan enregistré
LARGEUR_MIN = 400   # pixels : un gros plan d'une petite image est agrandi
# Versions en haute définition (outils/sources_hd.py), hors du dépôt.
SOURCES = RACINE / "outils" / ".cache" / "zoom-hd"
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


def parts(image):
    """Part du petit côté couverte au départ (niveau 0) puis aux niveaux 1 à
    3 ; None si l'image est trop petite pour un vrai zoom."""
    depart = max(DEPART, PIXELS_MIN / min(image.size))
    if depart > DEPART_MAX:
        return None
    return [depart ** ((4 - n) / 4) for n in (0, *NIVEAUX)]


def source_hd(mode, nom, chemin):
    """Version en haute définition de l'image, si elle existe et a les mêmes
    proportions (les cadrages sont en fractions : valables pour les deux)."""
    hd = next((f for f in sorted((SOURCES / mode).glob(f"{nom}.*")) if f.suffix in (".png", ".jpg")), None)
    if hd is None:
        return chemin
    with Image.open(chemin) as petite, Image.open(hd) as grande:
        if abs(petite.width / petite.height - grande.width / grande.height) > 0.02:
            print(f"  {mode}/{nom} : proportions différentes en HD, ignorée")
            return chemin
    return hd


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
    # Léger flou d'abord : les formes (un logo, une calandre) l'emportent sur
    # le grain d'une texture (la garniture d'un disque d'embrayage).
    contours = petite.filter(ImageFilter.GaussianBlur(1)).filter(ImageFilter.FIND_EDGES)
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
            score = somme * (1 - 1.2 * (dx * dx + dy * dy))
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
    faits = ignores = absents = petites = 0
    cadres = {}
    for mode, nom, chemin in images_a_traiter():
        if not chemin.exists():
            absents += 1
            continue
        dossier = ZOOM / mode
        sorties = {n: dossier / f"{nom}-{n}.jpg" for n in NIVEAUX}
        # Découpe dans la version HD si elle existe : le plancher de netteté
        # (PIXELS_MIN) se compte alors sur elle.
        chemin = source_hd(mode, nom, chemin)
        image = ouvrir(chemin)
        cotes = parts(image)
        if cotes is None:
            petites += 1
            for sortie in sorties.values():
                sortie.unlink(missing_ok=True)
            continue
        # Le centre est cherché pour le gros plan le plus serré ; les niveaux
        # suivants s'élargissent autour de lui. Calcul déterministe : les
        # cadrages sont recalculés à chaque passage, à l'identique.
        centre = centre_du_detail(image, cotes[1])
        cadres[f"{mode}/{nom}"] = [fractions(cadrage(image, centre, part), image) for part in cotes]
        if not tout and all(s.exists() and s.stat().st_mtime >= chemin.stat().st_mtime for s in sorties.values()):
            ignores += 1
            continue
        dossier.mkdir(parents=True, exist_ok=True)
        for niveau in NIVEAUX:
            morceau = image.crop(cadrage(image, centre, cotes[niveau]))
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
          f"{petites} trop petites (pas de Zoom), {len(cadres)} cadrages dans cadres.json.")


if __name__ == "__main__":
    main()
