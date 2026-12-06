"""Découpe chaque photo de modèle en 4 quarts pour la difficulté Impossible.

    python outils/decouper_quarts.py            (depuis le dossier pocketbase/)

Pour chaque modèle de donnees/modeles.json, écrit dans donnees/images/quarts/
quatre fichiers <nom>-0.jpg à <nom>-3.jpg : haut-gauche, haut-droite,
bas-gauche, bas-droite. Chaque quart touche le centre de la photo, donc une
partie de la voiture.

Pendant la question, le serveur n'envoie que le quart tiré au sort : la photo
entière ne quitte pas le serveur avant la réponse (sinon il suffirait des
outils du navigateur pour la voir). Les quarts sont pris dans les photos
telles qu'elles sont, floutages compris. Relancer le script après avoir
remplacé une photo ; seuls les quarts manquants ou plus anciens que leur
photo sont refaits.

Dépendance : Pillow (pip install pillow).
"""
import json
from pathlib import Path

from PIL import Image

RACINE = Path(__file__).resolve().parent.parent
IMAGES = RACINE / "donnees" / "images"
QUARTS = IMAGES / "quarts"
QUALITE = 70  # JPEG : un quart n'est montré qu'une seconde


def boites(largeur, hauteur):
    """Les 4 quadrants, dans l'ordre haut-gauche, haut-droite, bas-gauche, bas-droite."""
    mx, my = largeur // 2, hauteur // 2
    return [(0, 0, mx, my), (mx, 0, largeur, my), (0, my, mx, hauteur), (mx, my, largeur, hauteur)]


def main():
    QUARTS.mkdir(exist_ok=True)
    modeles = json.loads((RACINE / "donnees" / "modeles.json").read_text(encoding="utf-8"))
    faits = ignores = 0
    for q in modeles:
        source = IMAGES / q["fichier"]
        nom = Path(q["fichier"]).stem
        cibles = [QUARTS / f"{nom}-{i}.jpg" for i in range(4)]
        if all(c.exists() and c.stat().st_mtime >= source.stat().st_mtime for c in cibles):
            ignores += 1
            continue
        image = Image.open(source).convert("RGB")
        for cible, boite in zip(cibles, boites(*image.size)):
            image.crop(boite).save(cible, "JPEG", quality=QUALITE, optimize=True, progressive=True)
        faits += 1
    taille = sum(f.stat().st_size for f in QUARTS.glob("*.jpg"))
    print(f"{faits} photo(s) découpée(s), {ignores} déjà à jour ; {taille / 1024 / 1024:.1f} Mo de quarts")


if __name__ == "__main__":
    main()
