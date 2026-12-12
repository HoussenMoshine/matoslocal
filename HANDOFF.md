# HANDOFF — MatosLocal (reprise de travail)

> **État au 12 décembre 2026 : projet terminé en v1, publié et en ligne.**
> Ce fichier est le point d’entrée des prochaines sessions : il résume ce qui a été
> fait, où tout se trouve, comment l’exploiter et ce qui reste ouvert.
> Contexte et journal détaillé : `documentation/` (surtout `10-implementation.md`).

## En ligne

- **Site** : https://houssenmoshine.github.io/matoslocal/ (GitHub Pages, source `main` / `/docs`, build *legacy* classique, aucun build)
- **Dépôt** : https://github.com/HoussenMoshine/matoslocal (public, branche `main`, remote SSH `origin`)
- **Catalogue actuel** : 1 216 modèles / 6 119 fichiers (génération du 12/12/2026, `genere_le` dans `docs/donnees/modeles.json`)

## Ce que c’est

Page statique qui détecte la configuration du PC du visiteur dans le navigateur
(cœurs CPU, RAM approximative Chrome, nom du GPU via WebGL), la laisse corriger en
un geste, puis calcule quelles **IA locales** tournent dessus : LLM texte, vision,
embeddings, image, vidéo, parole (ASR + TTS), musique, 3D. Tout est calculé côté
visiteur (vie privée par construction), dans un design « baie de serveurs / rack
local » pensé aussi pour la vidéo : panneaux à vis, rails perforés, diodes d’état,
readout LCD, barre de statut fixe (`X/1216 compatibles · machine · RAM`), thèmes
sombre/clair automatiques selon l’OS.

## Architecture (où est quoi)

| Zone | Contenu |
|---|---|
| `docs/index.html` | Page fr, 3 sections U1 Machine / U2 Résultats / U3 Méthode + Sources |
| `docs/app.js` | Interface : profil, presets, filtres, pagination (120 + « Afficher plus »), import/export sonde, **recherche Hugging Face en direct** en repli |
| `docs/detection.js` | Détection navigateur + correspondance nom GPU → fiche (prudente : token de modèle exigé, ambiguïtés signalées, SwiftShader libellé) |
| `docs/compatibilite.js` | Moteur de verdicts **pur** (testable sous Node) : besoin = poids + activation/KV + runtime vs budget VRAM/RAM ; disque orthogonal ; tok/s en fourchette |
| `docs/styles.css` | Design rack complet + `@font-face` auto-hébergées |
| `docs/fonts/` | Space Grotesk, Inter, JetBrains Mono (variables woff2, ~108 Ko) |
| `docs/donnees/modeles.json` | Catalogue **généré** (3,3 Mo, ~213 Ko gzip) — ne pas éditer à la main |
| `docs/donnees/gpu.json` | Table GPU curée à la main (~85 variantes : VRAM, bande passante, unifiée Apple) |
| `pipeline/sources.json` | Fiches curatées (~89) : repo, repo_gguf, ollama certain, paramètres, capacités |
| `pipeline/decouverte.json` | ~1 199 groupes découverts automatiquement sur HF (régénéré par `decouverte.py`, union sticky) |
| `pipeline/decouverte.py` | Listes HF par `pipeline_tag` (popularité + récents, seuils par catégorie), regroupement par modèle père ; LoRA et dépôts `tiny-*` exclus |
| `pipeline/catalogue.py` | Collecte métadonnées HF (`?blobs=true`, jamais les poids) + normalisation : tailles mesurées, quantifications GGUF, shards regroupés, auxiliaires dflash/mtp en `fichiers_supplementaires`, ensembles safetensors diffusers dédupliqués (fp16 > plain > fp8 > fp32), `fichiers_inclus` pour checkpoints alternatifs (Chatterbox, F5-TTS) |
| `pipeline/genere_catalogue.py` | Fusion curaté + découverte → `docs/donnees/modeles.json` ; options `--limite`, `--seulement`, `--hors-ligne`, `--sans-decouverte`, `--force` |
| `sonde/sonde.py` (+ `sonde/README.md`) | Rapport matériel local Python stdlib (Linux testé ; macOS/Windows écrits non testés sur machines réelles) |
| `tests/` | 13 tests JS (`compat.test.js`), 17 tests Python (`test_pipeline.py`) — catalogue réel et table GPU inclus |
| `.github/workflows/validation.yml` | Tests à chaque push |
| `.github/workflows/maj-catalogue.yml` | **Chaque lundi 06:00 UTC (09:00 Madagascar)** : découverte → génération → tests → commit/push si changement. Déclenchement manuel possible. Secret `HF_TOKEN` requis pour les quotas (voir ci-dessous) |
| `index.html` (racine) | Redirection filet de sécurité vers `docs/` si la source Pages est réglée sur la racine ; **ignoré** avec la config recommandée `/docs` |

## Le secret Hugging Face (important)

- Secret GitHub **`HF_TOKEN`** présent sur le dépôt (créé le 12/12/2026) : token
  Hugging Face **Read**, nom `matoslocal-github-actions`. **Ne jamais mettre sa
  valeur dans le code, un commit ou un message.** En local : `export HF_TOKEN=...`
  dans le terminal seulement.
- Effet mesuré : relevé de quotas + certains dépôts gated accessibles. Point
  d’attention HF : un dépôt gated/non autorisé répond **401 en anonyme mais 404
  avec token** — le pipeline retente alors sans token et retombe en « gated »
  (repli estimé) au lieu de supprimer la fiche (correctif du 12/12, testé).
- Restent en repli estimé les dépôts gated exigeant d’**accepter la licence sur
  leur page HF** avec le compte (ex. GGUF Mistral/Ministral/SmolLM3/Qwen3-Coder) —
  optionnel, non bloquant.

## Commandes utiles

```bash
# Voir le site en local (HTTP obligatoire, pas file://)
cd docs && python3 -m http.server 8000   # → http://localhost:8000

# Tests
python3 -m unittest discover -s tests
node tests/compat.test.js

# Régénérer / découvrir
python3 pipeline/decouverte.py
python3 pipeline/genere_catalogue.py            # complète (cache .cache/hf)
python3 pipeline/genere_catalogue.py --hors-ligne
python3 pipeline/genere_catalogue.py --seulement qwen4-35b-a3b --sortie /tmp/test.json

# Sonde (profil exact de CETTE machine, à générer/tester soi-même)
python3 sonde/sonde.py -o profil.json && python3 sonde/sonde.py

# GitHub
gh run list --repo HoussenMoshine/matoslocal
gh workflow run maj-catalogue.yml --repo HoussenMoshine/matoslocal
```

## Historique (jalons)

1. `331ebbc` — v1 : site, 89 modèles curatés, pipeline, sonde, GPU table.
2. `1309418` — fix retry token/gated ci-dessus.
3. `01ba2e5` — catalogue exhaustif : découverte HF (1 199 groupes), pagination, recherche HF directe, fix shards GGUF.
4. Commits robot `Maj catalogue (date)` — générations hebdomadaires (le premier a porté le catalogue à 1 216 modèles).

## Limites connues (assumées, dite honnêtement dans la page)

- Un navigateur ne lit ni VRAM, ni modèle CPU exact, ni disque : détection =
  pré-remplissage, correction manuelle toujours possible, sonde = précision.
- « Tourne » = compatible en mémoire **sous réserve d’un runtime à jour** ; aucun
  poids n’est téléchargé ni exécuté par le site.
- Tailles estimées signalées (`taille_estimee`, badge « taille estimée ») quand
  aucun fichier mesuré n’est accessible ; mémoire diffusers = groupe principal
  (unet/transformer) + 25 % du reste (heuristique).
- Découverte : le récent inclut des dépôts spam du jour (noms exotiques dans les
  `date_maj` récentes) — voulu « exhaustif », filtrable si la qualité se dégrade.

## Backlog / améliorations possibles (rien n’est bloquant)

1. **Alléger le chargement** si le catalogue grossit : scinder `modeles.json` par
   catégorie (index léger + détails à la demande) — l’objectif « page utile
   < ~300 Ko » est déjà dépassé en transfert catalogue (~213 Ko gzip + polices).
2. **Caler les estimations** sur des lancements réels (image/vidéo surtout) et
   documenter les écarts dans `documentation/06`.
3. **Étendre la table GPU** d’après les « GPU non reconnu » remontés par les
   visiteurs (aucune télémétrie : retour manuel uniquement, vie privée).
4. **Tester la sonde** sur Windows/macOS réels si l’occasion se présente.
5. **Traduction EN** : libellés de verdicts isolés (`LIBELLES` dans `compatibilite.js`).
6. **Actions** : l’avertissement Node 20 des actions (`checkout@v4`/`setup-python@v5`) — monter de version quand pratique.
7. **SEO sobre** (pages par famille/plage VRAM) seulement après preuve d’usage.
8. **Rotation du token HF** si expiration courte choisie à la création — vérifier sa date sur HF.
9. Licence des données générées : question ouverte de `documentation/09`, à trancher avant toute réutilisation publique du catalogue JSON.

## Contraintes à garder en tête

- Machine de dev modeste (Linux Mint, i3-3240, 8 Go) et connexion limitée
  (Madagascar) : **jamais télécharger de poids de modèles** — métadonnées seulement,
  passes sobres, pas de dépendances lourdes (zéro dépendance JS/Python hors stdlib).
- Site 100 % statique et local-first : aucun serveur, aucun tracking, profil
  matériel jamais envoyé (localStorage navigateur uniquement).

## Reprise en prochaine session (checklist)

1. `git pull` dans le projet, lire ce fichier + `documentation/10-implementation.md`.
2. Vérifier l’état en ligne : site + `gh run list` (dernière passe du lundi OK ?).
3. Relancer les tests. Pour tout changement catalogue : éditer `sources.json`
   (curaté) ou lancer `decouverte.py`, régénérer, tester, committer — le robot
   du lundi fait la même chose tout seul.
