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
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import catalogue  # noqa: E402

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Générer le catalogue MatosLocal (métadonnées HF uniquement)")
    ap.add_argument("--sources", default=os.path.join(RACINE, "pipeline", "sources.json"))
    ap.add_argument("--sortie", default=os.path.join(RACINE, "docs", "donnees", "modeles.json"))
    ap.add_argument("--cache", default=os.path.join(RACINE, ".cache", "hf"))
    ap.add_argument("--hors-ligne", action="store_true", help="ne jamais appeler le réseau (cache seulement)")
    ap.add_argument("--limite", type=int, default=0, help="ne traiter que les N premiers modèles suivis")
    ap.add_argument("--seulement", default="", help="ids séparés par des virgules (test ciblé)")
    ap.add_argument("--force", action="store_true", help="écrire même si la validation échoue")
    args = ap.parse_args(argv)

    with open(args.sources, encoding="utf-8") as f:
        source = json.load(f)
    entrees = source.get("modeles", [])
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
