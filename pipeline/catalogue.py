"""Normalisation du catalogue MatosLocal.

Bibliothèque standard uniquement. Ce module ne télécharge jamais les poids
des modèles : uniquement les métadonnées JSON publiques de Hugging Face
(liste des fichiers et leurs tailles, licence, popularité).
"""
import json
import os
import re
import time
import urllib.error
import urllib.request

CATEGORIES = {"texte", "vision", "embeddings", "image", "video", "parole", "musique", "3d"}
CATEGORIES_LLM = {"texte", "vision"}

BITS_QUANT = [
    ("F32", 32.0), ("BF16", 16.0), ("F16", 16.0),
    ("Q8_0", 8.5), ("Q8_K", 8.5),
    ("Q6_K", 6.6),
    ("Q5_K_M", 5.7), ("Q5_K_S", 5.5), ("Q5_0", 5.5),
    ("Q4_K_M", 4.8), ("Q4_K_S", 4.5), ("Q4_0", 4.5), ("Q4_K", 4.8),
    ("Q3_K_M", 3.9), ("Q3_K_S", 3.6), ("Q3_K_L", 4.0), ("Q3_0", 3.9),
    ("Q2_K", 2.6), ("Q2_0", 2.6),
    ("IQ4_NL", 4.5), ("IQ4_XS", 4.25), ("IQ3_XS", 3.4), ("IQ3_XXS", 3.2), ("IQ3_S", 3.4),
    ("IQ2_XS", 2.7), ("IQ2_S", 2.5), ("IQ2_M", 2.6), ("IQ1_S", 1.7), ("IQ1_M", 1.8),
]

EXTENSIONS_POIDS = (".safetensors", ".bin", ".pth", ".pt", ".onnx", ".gguf", ".ckpt", ".nemo")


def bits_pour_quantification(quant):
    if not quant:
        return None
    q = quant.upper()
    for prefixe, bits in BITS_QUANT:
        if q == prefixe or q.startswith(prefixe):
            return bits
    m = re.match(r"I?Q(\d)", q)
    if m:
        return float(m.group(1))
    return None


def quantification_du_fichier(nom):
    """Extrait la quantification GGUF du nom de fichier, ex. UD-Q4_K_XL -> Q4_K_XL."""
    base = os.path.basename(nom).upper()
    m = re.search(r"(UD-)?(BF16|F16|F32|Q\d(?:_[A-Z0-9]+)*|IQ\d(?:_[A-Z0-9]+)*)", base)
    if not m:
        return None
    return m.group(0)


def extraire_parametres(nom):
    """'Qwen3 30B-A3B' -> (30.0, 3.0) ; 'Whisper Tiny' -> (None, None)."""
    if not nom:
        return None, None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*B(?:\s*[-–—]\s*A?\s*(\d+(?:[.,]\d+)?)\s*B)?", nom, re.I)
    if not m:
        return None, None
    total = float(m.group(1).replace(",", "."))
    actifs = float(m.group(2).replace(",", ".")) if m.group(2) else total
    return total, actifs


def licence_depuis(repo):
    if not repo:
        return "non précisée"
    for tag in repo.get("tags") or []:
        if isinstance(tag, str) and tag.startswith("license:"):
            return tag.split(":", 1)[1]
    card = repo.get("cardData") or {}
    if isinstance(card, dict) and card.get("license"):
        return str(card["license"])
    return "non précisée"


def _taille_sibling(sib):
    lfs = sib.get("lfs") or {}
    if isinstance(lfs.get("size"), (int, float)):
        return int(lfs["size"])
    if isinstance(sib.get("size"), (int, float)):
        return int(sib["size"])
    return 0


def fichiers_poids(repo):
    """Fichiers de poids d'un dépôt HF avec tailles mesurées (blobs=true)."""
    out = []
    for sib in (repo or {}).get("siblings") or []:
        nom = sib.get("rfilename") or ""
        if nom.lower().endswith(EXTENSIONS_POIDS) and "optimizer" not in nom.lower():
            taille = _taille_sibling(sib)
            if taille > 0:
                out.append({"nom": nom, "taille_octets": taille})
    return out


def _cle_logique(base):
    """Clé d'un jeu de poids : 'diffusion_pytorch_model.fp16.safetensors',
    'diffusion_pytorch_model.non_ema.safetensors' et les shards
    'model-00001-of-00002.safetensors' retombent sur la même clé."""
    stem = base.lower()
    for ext in EXTENSIONS_POIDS:
        if stem.endswith(ext):
            stem = stem[: -len(ext)]
            break
    stem = re.sub(r"-\d+-of-\d+$", "", stem)
    while True:
        nouveau = re.sub(r"\.(fp16|fp8|bf16|fp32|non_ema|ema)$", "", stem)
        if nouveau == stem:
            return stem
        stem = nouveau


def _rang_fichier(base):
    """Préférence d'un jeu de poids : fp16 < bf16/plain < fp8 < fp32 < onnx < .bin."""
    b = base.lower()
    if b.endswith(".safetensors"):
        if ".fp16" in b:
            return 0
        if ".fp32" in b:
            return 3
        if ".fp8" in b:
            return 2
        return 1
    if b.endswith(".onnx"):
        return 4
    if b.endswith((".bin", ".pth", ".pt")):
        if ".fp16" in b:
            return 3
        return 6 if ".fp32" in b else 5
    return 7


def _selectionner_poids(fichiers):
    """Choisit UN ensemble cohérent de poids dans un dépôt, en dédupliquant :
    - par sous-dossier et par jeu logique (fp16 plutôt que fp32, safetensors plutôt que .bin),
    - les dossiers alternatifs (onnx/, openvino) si des safetensors existent ailleurs,
    - le checkpoint racine quand un layout diffusers (unet/, transformer/, …) est présent,
    - les dossiers 'vae_*' alternatifs quand 'vae' existe."""
    par_dossier = {}
    for f in fichiers:
        nom = f["nom"]
        dossier, base = nom.split("/", 1) if "/" in nom else ("", nom)
        par_dossier.setdefault(dossier, []).append((base, f))

    # Dossiers onnx/openvino : distributions alternatives des mêmes poids.
    a_safetensors = any(base.lower().endswith(".safetensors") for els in par_dossier.values() for base, _ in els)
    if a_safetensors:
        for d in ("onnx", "openvino", "tf", "flax"):
            par_dossier.pop(d, None)

    retenus = []  # (dossier, fichier)
    for dossier, elements in par_dossier.items():
        jeux = {}
        for base, f in elements:
            cle = _cle_logique(base)
            rang = _rang_fichier(base)
            mdtype = "fp16" if ".fp16" in base.lower() else "fp8" if ".fp8" in base.lower() else "autre"
            groupe = (rang, mdtype)
            jeux.setdefault(cle, {}).setdefault(groupe, []).append(f)
        choisis_dossier = []
        for cle, groupes in jeux.items():
            meilleur = min(groupes.keys())
            choisis_dossier.extend(groupes[meilleur])
        # Si le dossier contient des safetensors, les .bin/.pth sont des doublons.
        if any(f["nom"].lower().endswith(".safetensors") for f in choisis_dossier):
            choisis_dossier = [f for f in choisis_dossier if not f["nom"].lower().endswith((".bin", ".pth", ".pt", ".ckpt"))]
        retenus.extend((dossier, f) for f in choisis_dossier)

    dossiers = {d for d, _ in retenus}
    # VAe alternatifs (vae_1_0, vae_decoder…) quand le dossier canonical existe.
    for d in list(dossiers):
        if d.startswith("vae_") or d.startswith("vae-"):
            if "vae" in dossiers:
                retenus = [(dd, f) for dd, f in retenus if dd != d]
    dossiers = {d for d, _ in retenus}
    # Layout diffusers présent : le checkpoint racine est une autre distribution du même modèle.
    principaux = {"unet", "transformer", "model", "dit", "diffusion_model"}
    if dossiers & principaux and "" in dossiers:
        retenus = [(d, f) for d, f in retenus if d != ""]
    return [f for _, f in retenus], {d for d, _ in retenus}


def variante_depuis_safetensors(repo, depot_id, categorie, noms_inclus=None):
    if noms_inclus:
        # Dépôt à checkpoints alternatifs (Chatterbox, F5-TTS…) : la source curatée
        # désigne le jeu de fichiers réellement requis, tailles toujours mesurées.
        voulu = set(noms_inclus)
        fichiers = [f for f in fichiers_poids(repo) if f["nom"] in voulu]
        dossiers = {f["nom"].split("/", 1)[0] if "/" in f["nom"] else "" for f in fichiers}
    else:
        fichiers, dossiers = _selectionner_poids(fichiers_poids(repo))
    if not fichiers:
        return None
    total = sum(f["taille_octets"] for f in fichiers)
    # Estimation mémoire pour les pipelines multi-composantes (diffusers…) :
    # groupe principal (unet/transformer) + 25 % du reste (encodeurs souvent déchargés ou castés en fp16).
    memoire = total
    if categorie in ("image", "video", "musique", "3d") and len(dossiers) >= 2:
        groupes = {}
        for f in fichiers:
            dossier = f["nom"].split("/", 1)[0] if "/" in f["nom"] else ""
            groupes[dossier] = groupes.get(dossier, 0) + f["taille_octets"]
        principaux = {"unet", "transformer", "model", "dit", "diffusion_model"}
        cible = next((d for d in ("transformer", "unet", "model", "dit") if d in groupes), None)
        principal = groupes[cible] if cible else max(groupes.values())
        memoire = int(principal + 0.25 * (total - principal))
    noms = " ".join(f["nom"].lower() for f in fichiers)
    if ".nemo" in noms:
        format_ = "NeMo"
        quant = "FP32/FP16 (dépôt)"
    elif ".fp16" in noms:
        format_ = "Safetensors"
        quant = "FP16"
    elif ".onnx" in noms and ".safetensors" not in noms:
        format_ = "ONNX"
        quant = "FP32 (dépôt)"
    else:
        format_ = "Safetensors"
        quant = "BF16/FP16"
    return {
        "nom": "(ensemble de fichiers du dépôt)",
        "format": format_,
        "quantification": quant,
        "bits_effectifs": 16.0,
        "taille_octets": total,
        "memoire_octets_estimee": memoire,
        "taille_estimee": False,
        "depot": depot_id,
        "url": f"https://huggingface.co/{depot_id}",
    }


PREFIXES_AUXILIAIRES_GGUF = ("dflash-", "mtp-", "draft-", "eagle3-", "eagle-")


def variantes_gguf(repo, depot_id):
    """Retourne (variantes, fichiers_supplementaires). mmproj est requis en
    plus du GGUF principal pour les modèles vision : sa taille est ajoutée
    à chaque variante (téléchargement total) et détaillée à part.
    Les GGUF shardés (-00001-of-00002…) sont regroupés en une seule variante
    (somme des parties) ; les têtes auxiliaires (dflash/mtp/draft) sont
    reléguées en supplémentaires, ce ne sont pas des modèles complets."""
    fichiers = fichiers_poids(repo)
    groupes = {}  # nom de base (hors suffixe de shard) -> liste de fichiers
    supplementaires = []
    taille_mmproj = 0
    for f in fichiers:
        base = os.path.basename(f["nom"])
        if "mmproj" in base.lower():
            taille_mmproj += f["taille_octets"]
            supplementaires.append({
                "nom": base,
                "taille_octets": f["taille_octets"],
                "url": f"https://huggingface.co/{depot_id}/resolve/main/{f['nom']}",
            })
        elif base.lower().startswith(PREFIXES_AUXILIAIRES_GGUF):
            supplementaires.append({
                "nom": base,
                "taille_octets": f["taille_octets"],
                "url": f"https://huggingface.co/{depot_id}/resolve/main/{f['nom']}",
            })
        elif base.lower().endswith(".gguf"):
            cle = re.sub(r"-\d+-of-\d+\.gguf$", ".gguf", base, flags=re.I)
            groupes.setdefault(cle, []).append(f)
    variantes = []
    for cle, parties in groupes.items():
        parties.sort(key=lambda f: f["nom"])
        total = sum(f["taille_octets"] for f in parties) + taille_mmproj
        quant = quantification_du_fichier(cle) or "GGUF"
        nom_affiche = cle if len(parties) == 1 else f"{cle} ({len(parties)} parties)"
        variantes.append({
            "nom": nom_affiche,
            "format": "GGUF",
            "quantification": quant,
            "bits_effectifs": bits_pour_quantification(quant),
            "taille_octets": total,
            "memoire_octets_estimee": total,
            "taille_estimee": False,
            "depot": depot_id,
            "url": f"https://huggingface.co/{depot_id}/resolve/main/{parties[0]['nom']}",
        })
    variantes.sort(key=lambda v: v["taille_octets"])
    return variantes, supplementaires


def variantes_estimees(entree):
    """Repli quand aucune taille mesurée n'est disponible : estimation à
    partir des paramètres (toujours signalée taille_estimee=True)."""
    params = entree.get("parametres")
    if not params:
        params, _ = extraire_parametres(entree.get("nom", ""))
    if not params:
        return []
    depot = entree.get("repo_gguf") or entree.get("repo") or ""
    url = f"https://huggingface.co/{depot}" if depot else None
    cat = entree.get("categorie")
    variantes = []
    if cat in CATEGORIES_LLM:
        for quant in ("Q8_0", "Q5_K_M", "Q4_K_M", "Q3_K_M"):
            bits = bits_pour_quantification(quant)
            taille = int(params * bits / 8 * 1.05 * 1e9)
            variantes.append({
                "nom": f"(estimé) {quant}", "format": "GGUF (estimé)",
                "quantification": quant, "bits_effectifs": bits,
                "taille_octets": taille, "memoire_octets_estimee": taille,
                "taille_estimee": True, "depot": depot, "url": url,
            })
    else:
        bits = 32.0 if cat == "embeddings" else 16.0
        taille = int(params * bits / 8 * 1.08 * 1e9)
        variantes.append({
            "nom": "(estimé) poids complets", "format": "Safetensors (estimé)",
            "quantification": "FP32" if bits == 32 else "BF16/FP16",
            "bits_effectifs": bits,
            "taille_octets": taille, "memoire_octets_estimee": taille,
            "taille_estimee": True, "depot": depot, "url": url,
        })
    return variantes


class FetchHF:
    """Client métadonnées HF avec cache disque optionnel. Statuts : ok/404/gated/erreur."""

    def __init__(self, cache_dir=None, token=None, hors_ligne=False, delai=0.15):
        self.cache_dir = cache_dir
        self.token = token or os.environ.get("HF_TOKEN")
        self.hors_ligne = hors_ligne
        self.delai = delai

    def _chemin_cache(self, depot_id):
        if not self.cache_dir:
            return None
        return os.path.join(self.cache_dir, depot_id.replace("/", "__") + ".json")

    def _requete(self, depot_id, envoyer_token):
        url = f"https://huggingface.co/api/models/{depot_id}?blobs=true"
        req = urllib.request.Request(url, headers={"User-Agent": "MatosLocal/1.0 (catalogue metadata)"})
        if envoyer_token and self.token:
            req.add_header("Authorization", f"Bearer {self.token}")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp), "ok"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, "404"
            if e.code in (401, 403):
                return None, "gated"
            if e.code == 429:
                return None, "rate-limit"
            return None, f"http-{e.code}"
        except Exception:
            return None, "reseau"

    def repo(self, depot_id):
        cache = self._chemin_cache(depot_id)
        if cache and os.path.exists(cache):
            try:
                with open(cache, encoding="utf-8") as f:
                    return json.load(f), "ok"
            except (OSError, ValueError):
                pass
        if self.hors_ligne:
            return None, "hors-ligne"
        data, statut = self._requete(depot_id, envoyer_token=True)
        if statut == "404" and self.token:
            # HF masque certains dépôts gated en 404 aux comptes non autorisés,
            # alors qu'ils répondent 401 en anonyme : retenter sans token pour
            # retrouver le vrai statut (gated -> repli estimé, pas suppression).
            data2, statut2 = self._requete(depot_id, envoyer_token=False)
            if statut2 != "404":
                data, statut = data2, statut2
        if self.delai:
            time.sleep(self.delai)
        if statut != "ok":
            return None, statut
        if cache:
            try:
                os.makedirs(os.path.dirname(cache), exist_ok=True)
                with open(cache, "w", encoding="utf-8") as f:
                    json.dump(data, f)
            except OSError:
                pass
        return data, "ok"


RUNTIMES_PAR_CATEGORIE = {
    "texte": ["Ollama", "llama.cpp"],
    "vision": ["Ollama", "llama.cpp"],
    "embeddings": ["sentence-transformers", "transformers"],
    "image": ["ComfyUI", "diffusers"],
    "video": ["ComfyUI", "diffusers"],
    "parole": ["whisper.cpp", "faster-whisper"],
    "musique": ["ComfyUI", "audiocraft", "transformers"],
    "3d": ["ComfyUI"],
}


def _runtime(entree, capacites):
    if entree.get("runtime"):
        return entree["runtime"]
    if "synthese-vocale" in capacites:
        return ["TTS (moteur officiel du dépôt)"]
    runtimes = list(RUNTIMES_PAR_CATEGORIE.get(entree.get("categorie"), []))
    if entree.get("ollama") and "Ollama" not in runtimes:
        runtimes.insert(0, "Ollama")
    return runtimes


def _capacites(entree, repo):
    caps = list(entree.get("capacites") or [])
    pipe = (repo or {}).get("pipeline_tag") or ""
    tags = " ".join(repo.get("tags") or []) if repo else ""
    if pipe in ("image-text-to-text",) and "vision" not in caps:
        caps.append("vision")
    if "code" in tags and "code" not in caps and entree.get("categorie") in CATEGORIES_LLM:
        caps.append("code")
    return caps


def _date_iso(valeur):
    return valeur[:10] if isinstance(valeur, str) and len(valeur) >= 10 else None


def construire_modele(entree, fetcher):
    """Retourne (modele_ou_None, journal). None si la fiche ne peut pas être publiée."""
    journal = []
    cat = entree.get("categorie")
    fichiers = []
    supplementaires = []
    repo_principal = None
    repo_pour_meta = None

    if entree.get("repo_gguf"):
        repo_gguf, statut = fetcher.repo(entree["repo_gguf"])
        if statut == "ok" and repo_gguf:
            variantes, supp = variantes_gguf(repo_gguf, entree["repo_gguf"])
            if variantes:
                fichiers = variantes
                supplementaires = supp
                repo_pour_meta = repo_gguf
            else:
                journal.append(f"{entree['id']}: GGUF sans fichier .gguf exploitable")
        else:
            journal.append(f"{entree['id']}: dépôt GGUF {entree['repo_gguf']} -> {statut}")

    if not fichiers and entree.get("repo") and not entree.get("fichiers_manuels"):
        repo, statut = fetcher.repo(entree["repo"])
        if statut == "ok" and repo:
            repo_principal = repo
            repo_pour_meta = repo_pour_meta or repo
            variante = variante_depuis_safetensors(repo, entree["repo"], cat, entree.get("fichiers_inclus"))
            if variante:
                fichiers = [variante]
                # Pour un LLM sans GGUF mesuré, proposer aussi les GGUF estimés.
                if cat in CATEGORIES_LLM:
                    fichiers.extend(variantes_estimees(entree))
            else:
                journal.append(f"{entree['id']}: aucun fichier de poids dans {entree['repo']}")
        elif statut == "404":
            journal.append(f"{entree['id']}: dépôt principal introuvable (404) : {entree['repo']}")
            if not entree.get("fichiers_manuels"):
                return None, journal
        else:
            journal.append(f"{entree['id']}: dépôt principal {entree['repo']} -> {statut} (repli estimé)")

    if entree.get("fichiers_manuels"):
        for fm in entree["fichiers_manuels"]:
            fichiers.append({
                "nom": fm.get("nom", "(fichier manuel)"),
                "format": fm.get("format", "ONNX"),
                "quantification": fm.get("quantification", "FP32"),
                "bits_effectifs": fm.get("bits_effectifs"),
                "taille_octets": int(fm.get("taille_octets") or 0),
                "memoire_octets_estimee": int(fm.get("taille_octets") or 0),
                "taille_estimee": bool(fm.get("taille_estimee", False)),
                "depot": fm.get("depot", ""),
                "url": fm.get("url"),
            })

    if not fichiers:
        fichiers = variantes_estimees(entree)
        if not fichiers:
            journal.append(f"{entree['id']}: aucun fichier mesuré ni estimation possible -> fiche refusée")
            return None, journal

    params = entree.get("parametres")
    params_actifs = entree.get("parametres_actifs")
    if params is None:
        params, params_actifs = extraire_parametres(entree.get("nom", ""))
    if params_actifs is None:
        params_actifs = params

    lien_repo = entree.get("repo_gguf") or entree.get("repo") or ""
    meta = repo_pour_meta or {}
    modele = {
        "id": entree["id"],
        "nom": entree.get("nom") or entree["id"],
        "auteur": entree.get("auteur") or "Non précisé",
        "famille": entree.get("famille") or "",
        "categorie": cat,
        "pipeline_tag": meta.get("pipeline_tag") or entree.get("pipeline_tag") or "",
        "parametres_totaux": params,
        "parametres_actifs": params_actifs,
        "contexte_max": entree.get("contexte_max"),
        "capacites": _capacites(entree, meta),
        "licence": licence_depuis(meta),
        "date_sortie": _date_iso(meta.get("createdAt")),
        "date_maj": _date_iso(meta.get("lastModified")),
        "popularite": {
            "downloads": int(meta.get("downloads") or 0),
            "likes": int(meta.get("likes") or 0),
        },
        "description": entree.get("description"),
        "runtime": _runtime(entree, _capacites(entree, meta)),
        "install": ({"label": "Ollama", "commande": f"ollama run {entree['ollama']}"} if entree.get("ollama") else None),
        "lien_hf": f"https://huggingface.co/{lien_repo}" if lien_repo else None,
        "fichiers": fichiers,
        "fichiers_supplementaires": supplementaires,
    }
    return modele, journal


def valider_catalogue(data):
    erreurs = []
    vus = set()
    for m in data.get("modeles", []):
        mid = m.get("id", "?")
        if mid in vus:
            erreurs.append(f"id dupliqué : {mid}")
        vus.add(mid)
        if m.get("categorie") not in CATEGORIES:
            erreurs.append(f"{mid}: catégorie inconnue {m.get('categorie')!r}")
        if not m.get("fichiers"):
            erreurs.append(f"{mid}: aucun fichier")
        for f in m.get("fichiers") or []:
            if not f.get("taille_octets") or int(f["taille_octets"]) <= 0:
                erreurs.append(f"{mid}: fichier sans taille valide ({f.get('nom')})")
    return erreurs
