#!/usr/bin/env python3
"""Découverte automatique de modèles sur Hugging Face.

Interroge les listes publiques du Hub par modalité (popularité + récents),
regroupe les dépôts par modèle père (une conversion GGUF et l'original ne
forment qu'une fiche), et écrit pipeline/decouverte.json : la liste des
modèles que pipeline/genere_catalogue.py ajoute au catalogue curaté.

Aucun poids n'est téléchargé : seuls les JSON de liste du Hub sont lus
(quelques Mo). Les entrées déjà découvertes sont conservées (union) pour
qu'un modèle ne disparaisse pas du catalogue au gré des classements.

Usage :
  python3 pipeline/decouverte.py            # actualise pipeline/decouverte.json
  HF_TOKEN=... python3 pipeline/decouverte.py
"""
import datetime
import json
import os
import re
import sys
import urllib.parse
import urllib.request

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USER_AGENT = {"User-Agent": "MatosLocal/1.0 (decouverte catalogue metadata)"}

# pipeline_tag HF -> (catégorie MatosLocal, limite popularité, limite récents, téléchargements min)
TAGS = {
    "text-generation": ("texte", 300, 200, 50000),
    "image-text-to-text": ("vision", 200, 150, 50000),
    "feature-extraction": ("embeddings", 150, 100, 25000),
    "sentence-similarity": ("embeddings", 80, 50, 25000),
    "text-to-image": ("image", 250, 150, 25000),
    "image-to-image": ("image", 100, 100, 10000),
    "text-to-video": ("video", 150, 120, 10000),
    "image-to-video": ("video", 100, 80, 10000),
    "automatic-speech-recognition": ("parole", 150, 100, 25000),
    "text-to-speech": ("parole", 100, 80, 10000),
    "text-to-audio": ("musique", 100, 80, 10000),
    "audio-to-audio": ("parole", 50, 50, 10000),
    "text-to-3d": ("3d", 50, 50, 5000),
    "image-to-3d": ("3d", 50, 50, 5000),
}
AUTEURS_OFFICIELS = {
    "Qwen", "google", "meta-llama", "mistralai", "microsoft", "openai",
    "deepseek-ai", "stabilityai", "black-forest-labs", "Wan-AI", "Tencent",
    "THUDM", "Lightricks", "facebook", "nvidia", "HuggingFaceTB", "BAAI",
    "intfloat", "sentence-transformers", "ibm-granite", "Comfy-Org",
    "allenai", "EleutherAI", "NousResearch", "openai-community",
}


def cle_parent(repo_id):
    """Clé de regroupement par modèle père : retire auteur et suffixes de format."""
    nom = repo_id.split("/", 1)[-1].lower()
    nom = re.sub(r"\.(gguf|safetensors)$", "", nom)
    nom = re.sub(r"[-.](gguf|fp8|fp16|bf16|awq|gptq|onnx|safetensors|int4|int8|4bit|8bit|float8|mlx.*|nvfp4).*$", "", nom)
    nom = re.sub(r"-(uncensored|abliterated|heretic|stripped|ablated|raw|basalt).*$", "", nom)
    return nom.strip("-_")


def _liste(params):
    url = "https://huggingface.co/api/models?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=USER_AGENT)
    token = os.environ.get("HF_TOKEN")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def collecter():
    groupes = {}  # (categorie, cle) -> candidats
    for tag, (categorie, limite_pop, limite_rec, seuil) in TAGS.items():
        requetes = (
            {"pipeline_tag": tag, "sort": "downloads", "direction": -1, "limit": limite_pop},
            {"pipeline_tag": tag, "sort": "lastModified", "direction": -1, "limit": limite_rec},
        )
        vus = set()
        for params in requetes:
            try:
                lignes = _liste(params)
            except Exception as e:
                print(f"{tag}: liste illisible ({e})", file=sys.stderr)
                continue
            for m in lignes:
                repo_id = m.get("id")
                if not repo_id or repo_id in vus:
                    continue
                vus.add(repo_id)
                telechargements = int(m.get("downloads") or 0)
                auteur = repo_id.split("/", 1)[0]
                nom_depot = repo_id.split("/", 1)[-1].lower()
                if nom_depot.startswith("tiny-") or "testing" in auteur.lower():
                    continue  # dépôts de test unitaire, pas des modèles utilisables
                if "lora" in nom_depot:
                    continue  # adaptateurs : non autonomes, hors catalogue (compatibilité trompeuse)
                recent = params.get("sort") == "lastModified"
                if telechargements < seuil and not recent:
                    continue
                if recent and telechargements < 1000 and auteur not in AUTEURS_OFFICIELS:
                    continue
                cle = (categorie, cle_parent(repo_id))
                groupes.setdefault(cle, []).append({
                    "repo": repo_id,
                    "auteur": auteur,
                    "downloads": telechargements,
                    "likes": int(m.get("likes") or 0),
                    "last_modified": (m.get("lastModified") or "")[:10],
                    "pipeline_tag": m.get("pipeline_tag") or tag,
                })
        print(f"{tag}: {len(vus)} dépôts examinés", file=sys.stderr)
    return groupes


def choisir_representant(candidats):
    def est_gguf(c):
        return "gguf" in c["repo"].lower()

    def est_officiel(c):
        return c["auteur"] in AUTEURS_OFFICIELS

    par_pop = sorted(candidats, key=lambda c: c["downloads"], reverse=True)
    gguf = next((c for c in par_pop if est_gguf(c)), None)
    officiel = next((c for c in par_pop if est_officiel(c) and not est_gguf(c)), None)
    principal = officiel or par_pop[0]
    return {
        "repo": principal["repo"],
        "repo_gguf": gguf["repo"] if gguf and gguf["repo"] != principal["repo"] else None,
        "auteur": principal["auteur"],
        "downloads": max(c["downloads"] for c in candidats),
        "likes": max(c["likes"] for c in candidats),
        "last_modified": max((c["last_modified"] for c in candidats), default=None) or None,
        "pipeline_tag": principal["pipeline_tag"],
        "nb_depot": len(candidats),
    }


def main(argv=None):
    sortie = os.path.join(RACINE, "pipeline", "decouverte.json")
    if argv and "--sortie" in argv:
        sortie = argv[argv.index("--sortie") + 1]
    groupes = collecter()

    # Union avec l'existant : un modèle découvert ne disparaît plus au gré des listes.
    existants = {}
    if os.path.exists(sortie):
        try:
            with open(sortie, encoding="utf-8") as f:
                for e in json.load(f).get("modeles", []):
                    existants[(e["categorie"], cle_parent(e["repo"]))] = e
        except (OSError, ValueError):
            existants = {}

    modeles = dict(existants)
    for (categorie, cle), candidats in groupes.items():
        rep = choisir_representant(candidats)
        rep["categorie"] = categorie
        modeles[(categorie, cle)] = rep

    liste = sorted(modeles.values(), key=lambda e: (e["categorie"], -e.get("downloads", 0)))
    data = {
        "meta": {
            "genere_le": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
            "nb_modeles": len(liste),
            "source": "Listes publiques Hugging Face par pipeline_tag (popularité + récents), regroupées par modèle père. Régénérer avec pipeline/decouverte.py.",
        },
        "modeles": liste,
    }
    with open(sortie, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Découverte écrite : {sortie} ({len(liste)} modèles)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
