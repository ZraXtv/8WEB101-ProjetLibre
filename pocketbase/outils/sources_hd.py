"""Prépare les images en haute définition d'où sont tirés les gros plans du Zoom.

    python outils/sources_hd.py            (depuis le dossier pocketbase/)
    python outils/decouper_zoom.py --tout  (puis refaire les gros plans)

Les images du jeu sont petites (640 pixels de large pour les modèles,
256 de côté en moyenne pour les logos) : assez pour les voir entières, pas
pour un gros plan sur un détail, qui devient flou. Elles viennent toutes de
Wikimedia Commons, qui a l'original en plus grand (ou, pour un logo SVG, un
rendu à n'importe quelle taille). Pour chaque image jouable en Zoom :

1. le script demande à Commons une version de 1280 pixels de large (1920
   pour les logos très allongés), gardée dans outils/.cache/sources-hd/ ;
2. il la met aux proportions exactes de l'image du jeu, dans
   outils/.cache/zoom-hd/<épreuve>/<nom>.png (.jpg pour une photo), que outils/decouper_zoom.py
   utilise à la place de l'image du jeu :
   - modèles et pièces : la photo du jeu est l'original réduit, sans
     recadrage ; la version HD doit avoir les mêmes proportions ;
   - logos : ils ont été recadrés (l'emblème Hyundai sans le mot
     « HYUNDAI », par exemple). Le logo du jeu, réduit, est comparé à la
     version HD à plusieurs échelles et positions ; la meilleure
     correspondance donne le cadrage.
   Une image qui ne correspond pas, ou qui n'est pas plus grande que celle
   du jeu, est ignorée : le gros plan est alors tiré de l'image du jeu.
3. Les images retouchées à la main pour cacher la réponse sont laissées de
   côté, car la version HD la montrerait : les photos floutées (badge ou
   inscription, signalé dans le crédit) et les logos dont le nom de la
   marque a été effacé (LOGOS_RETOUCHES). En ajoutant un logo, comparer à
   l'œil sa version HD et celle du jeu : un nom effacé ne se voit pas dans
   l'écart moyen de l'alignement.

Tout reste dans le cache, hors du dépôt : seuls les gros plans
(donnees/images/zoom/) sont versionnés. Même fichier, même licence, mêmes
auteurs que l'image du jeu : seule la taille change.

Une requête toutes les deux secondes, pour respecter les règles d'usage de
Wikimedia. Dépendance : Pillow.
"""
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

RACINE = Path(__file__).resolve().parent.parent
DONNEES = RACINE / "donnees"
TELECHARGES = RACINE / "outils" / ".cache" / "sources-hd"
SORTIE = RACINE / "outils" / ".cache" / "zoom-hd"
API = "https://commons.wikimedia.org/w/api.php"
AGENT = "AutoQuiz/1.0 (projet scolaire ; outils/sources_hd.py)"
PAUSE = 2.0           # secondes entre deux requêtes
LARGEUR_MODELE = 48   # le logo du jeu est réduit à cette largeur pour la comparaison
MARGE = 0.35          # le logo du jeu peut avoir des marges que la version HD n'a pas
ECART_MAX = 20        # écart moyen (sur 255) au-delà duquel un logo est refusé
PROPORTIONS = 0.02    # écart de proportions toléré pour une photo
# Logos du jeu dont le nom de la marque a été effacé (il donnerait la
# réponse) : la version de Commons l'affiche encore.
LOGOS_RETOUCHES = {"alfa-romeo", "aston-martin", "bmw", "borgward", "maserati", "porsche", "volvo"}


def images_jouables():
    """(épreuve, nom, image du jeu, page Commons) des images jouables en Zoom,
    sans les photos floutées à la main."""
    questions = json.loads((DONNEES / "questions.json").read_text(encoding="utf-8"))
    modeles = json.loads((DONNEES / "modeles.json").read_text(encoding="utf-8"))
    elements = [q for q in questions if q["mode"] in ("logo", "piece")]
    elements += [m for m in modeles if m.get("difficulte") == 1]
    for e in elements:
        source = e.get("source") or ""
        if not e.get("fichier") or "/wiki/File:" not in source or "flout" in (e.get("auteur") or ""):
            continue
        chemin = DONNEES / "images" / e["fichier"]
        if e["mode"] == "logo" and chemin.stem in LOGOS_RETOUCHES:
            continue
        yield e["mode"], chemin.stem, chemin, source


# ---- 1. Téléchargement ----

def lire(url, essais=5):
    """Contenu de l'URL ; patiente et recommence si Wikimedia freine (429)
    ou si le réseau coupe un instant."""
    for essai in range(essais):
        try:
            requete = urllib.request.Request(url, headers={"User-Agent": AGENT})
            with urllib.request.urlopen(requete, timeout=30) as reponse:
                return reponse.read()
        except urllib.error.HTTPError as erreur:
            if erreur.code != 429 or essai == essais - 1:
                raise
        except (urllib.error.URLError, TimeoutError):
            if essai == essais - 1:
                raise
        time.sleep(30 * (essai + 1))
    return None


def titre_du_fichier(source):
    """« https://commons.wikimedia.org/wiki/File:Audi_Logo.svg » → « File:Audi_Logo.svg »."""
    return urllib.parse.unquote(source.rsplit("/wiki/", 1)[1])


def adresses_hd(titres):
    """{titre: adresse de la version HD}, 50 titres par requête à l'API."""
    adresses = {}
    for i in range(0, len(titres), 50):
        lot = titres[i:i + 50]
        for largeur in (1280, 1920):
            parametres = urllib.parse.urlencode({
                "action": "query", "format": "json", "prop": "imageinfo",
                "iiprop": "url|size", "iiurlwidth": largeur, "titles": "|".join(lot),
            })
            donnees = json.loads(lire(f"{API}?{parametres}"))
            time.sleep(PAUSE)
            # L'API peut renvoyer un titre normalisé (espaces, majuscule).
            normalises = {n["to"]: n["from"] for n in donnees["query"].get("normalized", [])}
            for page in donnees["query"]["pages"].values():
                info = (page.get("imageinfo") or [{}])[0]
                if "thumburl" not in info:
                    continue
                titre = normalises.get(page["title"], page["title"])
                # 1920 de large seulement pour les logos très allongés.
                allonge = info["width"] > 2.2 * info["height"] and titre.lower().endswith(".svg")
                if (largeur == 1920) == allonge:
                    adresses[titre] = info["thumburl"]
    return adresses


def en_cache(mode, nom):
    return next(iter(sorted((TELECHARGES / mode).glob(f"{nom}.*"))), None)


def telecharger(images):
    """Versions HD manquantes dans le cache."""
    manquantes = [i for i in images if not en_cache(i[0], i[1])]
    if not manquantes:
        return
    print(f"{len(manquantes)} images à télécharger (une par seconde)…", flush=True)
    adresses = adresses_hd(sorted({titre_du_fichier(i[3]) for i in manquantes}))
    for n, (mode, nom, _, source) in enumerate(manquantes, 1):
        adresse = adresses.get(titre_du_fichier(source))
        if not adresse:
            print(f"  pas de version HD pour {mode}/{nom} ({source})")
            continue
        # L'extension suit le fichier servi (PNG pour un SVG rendu, JPEG…).
        extension = Path(urllib.parse.urlparse(adresse).path).suffix.lower().replace(".jpeg", ".jpg")
        (TELECHARGES / mode).mkdir(parents=True, exist_ok=True)
        try:
            contenu = lire(adresse, essais=2)
        except (urllib.error.URLError, TimeoutError) as erreur:
            # Refus persistant : l'image garde la version du jeu, on continue.
            print(f"  {mode}/{nom} : téléchargement refusé ({erreur}), ignorée")
            time.sleep(PAUSE)
            continue
        (TELECHARGES / mode / f"{nom}{extension}").write_bytes(contenu)
        if n % 50 == 0:
            print(f"  {n} / {len(manquantes)}", flush=True)
        time.sleep(PAUSE)


# ---- 2. Alignement d'un logo ----

def sur_blanc(image):
    """Image en niveaux de gris, la transparence devenue blanche."""
    image = image.convert("RGBA")
    fond = Image.new("RGBA", image.size, "white")
    return Image.alpha_composite(fond, image).convert("L")


def ecart(a, b):
    return ImageStat.Stat(ImageChops.difference(a, b)).mean[0]


def meilleure_position(rendu, modele, facteurs, positions):
    """(écart, facteur, x, y) le plus faible. facteur : pixels du rendu par
    pixel du modèle ; positions(facteur) : les (x, y) à essayer."""
    meilleur = (float("inf"), None, 0, 0)
    for f in facteurs:
        largeur, hauteur = round(rendu.width / f), round(rendu.height / f)
        if largeur < 2 or hauteur < 2:
            continue
        petit = rendu.resize((largeur, hauteur), Image.BOX)
        mx, my = modele.width, modele.height
        toile = Image.new("L", (largeur + 2 * mx, hauteur + 2 * my), 255)
        toile.paste(petit, (mx, my))
        for x, y in positions(f):
            if not (0 <= x + mx and 0 <= y + my and x + mx + modele.width <= toile.width
                    and y + my + modele.height <= toile.height):
                continue
            e = ecart(toile.crop((x + mx, y + my, x + mx + modele.width, y + my + modele.height)), modele)
            if e < meilleur[0]:
                meilleur = (e, f, x, y)
    return meilleur


def aligner(jeu, rendu):
    """Boîte (gauche, haut, droite, bas), en pixels du rendu, qui correspond
    au logo du jeu (elle peut déborder : marges blanches), et l'écart moyen."""
    jeu, rendu = sur_blanc(jeu), sur_blanc(rendu)
    w0 = LARGEUR_MODELE
    h0 = max(4, round(jeu.height * w0 / jeu.width))
    modele = jeu.resize((w0, h0), Image.LANCZOS)

    # Grossier : le logo du jeu couvre de 15 % à toute la largeur du rendu
    # (plus les marges), positions de 2 en 2.
    facteurs, r = [], 0.15
    while r <= 1 / (1 - MARGE):
        facteurs.append(rendu.width * r / w0)
        r *= 1.04

    def grille(f):
        mx, my = round(w0 * MARGE), round(h0 * MARGE)
        largeur, hauteur = round(rendu.width / f), round(rendu.height / f)
        return [(x, y) for y in range(-my, hauteur - h0 + my + 1, 2) for x in range(-mx, largeur - w0 + mx + 1, 2)]

    _, f, x0, y0 = meilleure_position(rendu, modele, facteurs, grille)
    # Fin : autour du meilleur, au pixel près.
    autour = [(x, y) for y in range(y0 - 3, y0 + 4) for x in range(x0 - 3, x0 + 4)]
    e, f, x, y = meilleure_position(rendu, modele, [f * k for k in (0.97, 0.985, 1, 1.015, 1.03)], lambda _: autour)
    return (x * f, y * f, (x + w0) * f, (y + h0) * f), e


def decouper(rendu, boite, taille_jeu):
    """Le rendu découpé sur la boîte, aux proportions exactes du logo du jeu
    (transparent là où la boîte déborde du rendu)."""
    g, h, d, _ = boite
    largeur = round(d - g)
    hauteur = round(largeur * taille_jeu[1] / taille_jeu[0])
    toile = Image.new("RGBA", (largeur, hauteur), (255, 255, 255, 0))
    toile.paste(rendu.convert("RGBA"), (round(-g), round(-h)))
    return toile


# ---- 3. Version HD aux proportions de l'image du jeu ----

def preparer(mode, chemin_jeu, chemin_hd):
    """Image HD prête pour decouper_zoom.py, ou (None, raison)."""
    with Image.open(chemin_jeu) as jeu, Image.open(chemin_hd) as hd:
        if mode == "logo":
            boite, e = aligner(jeu, hd)
            if e > ECART_MAX:
                return None, f"ne correspond pas au logo du jeu (écart {e:.0f})"
            if boite[2] - boite[0] <= jeu.width * 1.2:
                return None, "pas plus grande que le logo du jeu"
            return decouper(hd, boite, jeu.size), None
        if abs(jeu.width / jeu.height - hd.width / hd.height) > PROPORTIONS:
            return None, "proportions différentes de la photo du jeu"
        if hd.width <= jeu.width * 1.2:
            return None, "pas plus grande que la photo du jeu"
        return hd.convert("RGB"), None


def main():
    images = list(images_jouables())
    telecharger(images)
    faites = ignorees = a_jour = 0
    for mode, nom, chemin_jeu, _ in images:
        chemin_hd = en_cache(mode, nom)
        if not chemin_hd or not chemin_jeu.exists():
            continue
        # PNG pour un logo (transparence), JPEG de bonne qualité pour une photo.
        sortie = SORTIE / mode / f"{nom}{'.png' if mode == 'logo' else '.jpg'}"
        # Une image déjà rejetée laisse un témoin (.ignoree) : l'alignement
        # d'un logo prend jusqu'à une minute, inutile de le refaire.
        temoin = sortie.with_suffix(".ignoree")
        recente = max(chemin_hd.stat().st_mtime, chemin_jeu.stat().st_mtime)
        if any(f.exists() and f.stat().st_mtime >= recente for f in (sortie, temoin)):
            a_jour += 1
            continue
        image, raison = preparer(mode, chemin_jeu, chemin_hd)
        if image is None:
            print(f"  {mode}/{nom} : {raison}, ignorée", flush=True)
            sortie.unlink(missing_ok=True)
            temoin.parent.mkdir(parents=True, exist_ok=True)
            temoin.write_text(raison + "\n", encoding="utf-8")
            ignorees += 1
            continue
        sortie.parent.mkdir(parents=True, exist_ok=True)
        image.save(sortie, **({} if mode == "logo" else {"quality": 92}))
        faites += 1
    print(f"{faites} images HD préparées, {a_jour} déjà à jour, {ignorees} ignorées.")


if __name__ == "__main__":
    main()
