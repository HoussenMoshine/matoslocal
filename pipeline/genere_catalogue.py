#!/usr/bin/env python3
"""Génère docs/donnees/modeles.json depuis pipeline/sources.json.

Usage :
  python3 pipeline/genere_catalogue.py                # passe complète (métadonnées HF, quelques Mo)
  python3 pipeline/genere_catalogue.py --limite 5     # test rapide
  python3 pipeline/genere_catalogue.py --hors-ligne   # cache local / estimations seulement
  HF_TOKEN=... python3 pipeline/genere_catalogue.py   # token gratuit : quotas relevés, dépôts gated

Aucun poids de modèle n'est téléchargé : seuls les JSON de métadonnées
Hugging Face (?blobs=true) sont lus, avec cache .cache/hf/.
"""
import argparse
import datetime
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import catalogue  # noqa: E402

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _slug(texte):
    return re.sub(r"[^a-z0-9]+", "-", str(texte).lower()).strip("-") or "modele"


def _famille(nom):
    m = re.match(r"([A-Za-z][A-Za-z0-9]{1,14})", nom or "")
    return m.group(1) if m else (nom or "").split("-")[0]


def _capacites_decouverte(entree):
    tag = entree.get("pipeline_tag") or ""
    cat = entree.get("categorie")
    if tag == "automatic-speech-recognition":
        return ["transcription"]
    if tag == "text-to-speech":
        return ["synthese-vocale"]
    if cat == "texte":
        return ["chat"]
    if cat == "vision":
        return ["chat", "vision"]
    if cat == "embeddings":
        return ["embeddings"]
    if cat == "image":
        return ["image"]
    if cat == "video":
        return ["video"]
    if cat == "musique":
        return ["musique"]
    if cat == "3d":
        return ["3d"]
    return []


def entrees_decouverte(chemin, entrees_existantes):
    """Convertit pipeline/decouverte.json en entrées de catalogue, en écartant
    les groupes déjà couverts par les fiches curatées (même dépôt ou même id)."""
    with open(chemin, encoding="utf-8") as f:
        decouverte = json.load(f)
    ids = {e.get("id") for e in entrees_existantes}
    repos = {
        r.lower()
        for e in entrees_existantes
        for r in (e.get("repo"), e.get("repo_gguf"))
        if r
    }
    out = []
    for m in decouverte.get("modeles", []):
        repo, gguf = m.get("repo"), m.get("repo_gguf")
        if (repo and repo.lower() in repos) or (gguf and gguf.lower() in repos):
            continue
        if not repo:
            continue
        nom = repo.split("/")[-1]
        auteur_repo = repo.split("/")[0]
        if gguf is None and "gguf" in repo.lower():
            # Le représentant est lui-même un dépôt GGUF : le déclarer comme tel,
            # sinon le pipeline le traiterait comme un ensemble safetensors.
            gguf, repo = repo, None
        slug = re.sub(r"-gguf$", "", _slug(nom))
        if slug in ids:
            slug = slug + "-" + _slug(m.get("auteur") or "hf")
        compteur = 2
        while slug in ids:
            slug = _slug(nom) + "-" + str(compteur)
            compteur += 1
        ids.add(slug)
        if repo:
            repos.add(repo.lower())
        if gguf:
            repos.add(gguf.lower())
        out.append({
            "id": slug,
            "nom": nom,
            "auteur": m.get("auteur") or auteur_repo,
            "famille": _famille(nom),
            "categorie": m.get("categorie"),
            "pipeline_tag": m.get("pipeline_tag") or "",
            "repo": repo,
            "repo_gguf": gguf,
            "parametres": None,
            "capacites": _capacites_decouverte(m),
        })
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description="Générer le catalogue MatosLocal (métadonnées HF uniquement)")
    ap.add_argument("--sources", default=os.path.join(RACINE, "pipeline", "sources.json"))
    ap.add_argument("--sortie", default=os.path.join(RACINE, "docs", "donnees", "modeles.json"))
    ap.add_argument("--cache", default=os.path.join(RACINE, ".cache", "hf"))
    ap.add_argument("--decouverte", default=os.path.join(RACINE, "pipeline", "decouverte.json"))
    ap.add_argument("--sans-decouverte", action="store_true", help="ignorer pipeline/decouverte.json (catalogue curaté seul)")
    ap.add_argument("--hors-ligne", action="store_true", help="ne jamais appeler le réseau (cache seulement)")
    ap.add_argument("--limite", type=int, default=0, help="ne traiter que les N premiers modèles suivis")
    ap.add_argument("--seulement", default="", help="ids séparés par des virgules (test ciblé)")
    ap.add_argument("--force", action="store_true", help="écrire même si la validation échoue")
    args = ap.parse_args(argv)

    with open(args.sources, encoding="utf-8") as f:
        source = json.load(f)
    entrees = source.get("modeles", [])
    if not args.sans_decouverte and os.path.exists(args.decouverte):
        ajoutees = entrees_decouverte(args.decouverte, entrees)
        print(f"Découverte : {len(ajoutees)} modèles ajoutés à la liste curatée ({len(entrees)})", file=sys.stderr)
        entrees = entrees + ajoutees
    if args.seulement:
        ids = {s.strip() for s in args.seulement.split(",") if s.strip()}
        entrees = [e for e in entrees if e.get("id") in ids]
    if args.limite:
        entrees = entrees[: args.limite]

    fetcher = catalogue.FetchHF(cache_dir=args.cache, hors_ligne=args.hors_ligne)
    modeles = []
    for e in entrees:
        modele, journal = catalogue.construire_modele(e, fetcher)
        for ligne in journal:
            print(ligne, file=sys.stderr)
        if modele:
            modeles.append(modele)
        else:
            print(f"{e.get('id')}: fiche refusée (voir ci-dessus)", file=sys.stderr)

    modeles.sort(key=lambda m: (m["categorie"], m["nom"].lower()))
    data = {
        "meta": {
            "genere_le": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
            "nb_modeles": len(modeles),
            "nb_fichiers": sum(len(m["fichiers"]) for m in modeles),
            "source": "Métadonnées publiques Hugging Face (pipeline/sources.json -> pipeline/genere_catalogue.py)",
            "note": "Les tailles sont celles des fichiers publiés, sauf 'taille_estimee': true (estimation d'après les paramètres, signalée dans l'interface).",
        },
        "modeles": modeles,
    }
    erreurs = catalogue.valider_catalogue(data)
    if erreurs and not args.force:
        print("VALIDATION ÉCHOUÉE :", file=sys.stderr)
        for e in erreurs:
            print(" -", e, file=sys.stderr)
        return 2
    os.makedirs(os.path.dirname(args.sortie), exist_ok=True)
    with open(args.sortie, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Catalogue écrit : {args.sortie} ({len(modeles)} modèles, {data['meta']['nb_fichiers']} fichiers)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
