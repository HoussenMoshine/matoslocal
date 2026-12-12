# 05 — Base de données et modèle de données

## Décision de départ : pas de serveur de base de données au MVP

Le site est **statique** (voir `07`) : la « base de données » du MVP est un
**catalogue JSON généré** par le pipeline local, versionné dans le dépôt du projet
et servi tel quel à la page. Avantages pour nos contraintes :

- aucun serveur à héberger ni à payer, aucune base à administrer sur un PC ancien ;
- la donnée est lisible, diffable dans Git (on voit chaque fiche ajoutée) ;
- les mises à jour sont des commits — retour arrière trivial ;
- la page reste rapide : un seul fichier catalogue compressé, chargé une fois.

**SQLite** est la montée en charge naturelle si un jour la sonde locale doit
conserver des profils ou si le pipeline grossit : fichier unique, zéro administration,
lisible par les mêmes outils légers. Postgres/MySQL sont hors de propos ici.

## Entités cibles

### Modèle père (`models`)

| Champ | Origine | Remarque |
|---|---|---|
| `id` | Interne, stable | Ex. `qwen3-9b`. Ne change jamais, même si le dépôt source change. |
| `nom` | Hub | Nom lisible (« Qwen3 9B »). |
| `auteur` | Hub | Éditeur d'origine (Alibaba, Google…). |
| `famille` | Normalisation | Ligne de modèles (Qwen3, Gemma 4…). Sert au regroupement. |
| `parametres_totaux` | Nom + config | En milliards. Pour les MoE : distinct des actifs. |
| `parametres_actifs` | Nom + config | Seulement pour les MoE ; sinon = totaux. Décide de la vitesse. |
| `contexte_max` | Config / fiche | Fenêtre maximale du modèle (tokens). |
| `capacites` | Métadonnées | `chat`, `vision`, `outils`, `thinking`, `code`… |
| `licence` | Tags Hub | `license:apache-2.0`, `license:mit`, custom… |
| `date_sortie`, `date_maj` | Hub | Fraîcheur et tri « récents ». |
| `popularite` | Hub | Téléchargements / likes du dépôt principal (tri par défaut). |

### Fichiers de quantification (`model_files`)

Un modèle père a plusieurs fichiers ; c'est eux que le calcul manipule.

| Champ | Origine | Remarque |
|---|---|---|
| `model_id` | Rattachement | Clé vers le modèle père. |
| `quantification` | Nom de fichier | `Q4_K_M`, `Q8_0`, `Q2_K`… (+ bits effectifs calculés, voir `06`). |
| `taille_octets` | Hub (`siblings`) | **Mesurée**, donc fiable : c'est elle qui décide du stockage. |
| `depot_source` | Hub | Dépôt d'où vient le fichier (auteur ou convertisseur GGUF). |
| `url_telechargement` | Hub | Lien direct vers le fichier sur le Hub. |
| `commande_ollama` | Correspondance | `ollama run …` si le modèle existe dans la bibliothèque Ollama, sinon vide. |

### Fiches GPU (`gpus`)

Table **curée à la main** — le principal travail éditorial du projet.

| Champ | Remarque |
|---|---|
| `nom_court`, `noms_alias` | Pour la correspondance avec les chaînes WebGL détectées (§03). |
| `marque`, `famille` | NVIDIA / AMD / Intel / Apple ; génération. |
| `vram_go` | Par variante : une même référence peut exister en plusieurs tailles (RTX 4060 8/16 Go). Modéliser la **variante** comme ligne propre. |
| `bande_passante_go_s` | Décide de la vitesse estimée. |
| `memoire_unifiée` (booléen) | Apple Silicon et certains APU : la « VRAM » est la RAM système. |
| `prevalence` | Fréquence estimée dans la nature — sert à choisir la variante par défaut quand la détection est ambiguë. |

### Scores et benchmarks (optionnel, phase ultérieure)

Un modèle père peut recevoir des scores publics (code, raisonnement…) en
**surcharge**, jamais comme critère de compatibilité. Au MVP : aucun champ de ce
type, pour ne pas promettre un palmarès que nous ne maintiendrons pas.

### Profil de machine (format d'échange, pas une table)

La sonde locale et la détection navigateur produisent le **même format** :

| Champ | Source possible |
|---|---|
| `cpu_cores`, `cpu_modele` (optionnel) | Détection / sonde |
| `ram_go` | Détection approximative, curseur, ou sonde exacte |
| `ram_disponible_go_estimee` | Calculée côté page (RAM − marge OS) |
| `gpu_nom`, `gpu_vram_go`, `gpu_bande_passante` | Correspondance table GPU |
| `mode_cpu_seul` (booléen) | Choix utilisateur ou absence de GPU |
| `espace_libre_go` | Saisie ou sonde |
| `os`, `architecture` | Détection / sonde |
| `contexte_vise` | Choix utilisateur (4k par défaut) |

Ce format est **figé dès le MVP** : la page accepte déjà un profil importé,
même si la sonde qui le produit n'arrive qu'en phase 4 de la roadmap.

## Règles de cohérence à appliquer à la génération

1. **La taille mesurée prime** : si le fichier GGUF fait 5,4 Go, c'est ce chiffre
   qui entre dans le calcul de stockage et de mémoire, pas une estimation par paramètres.
2. **Paramètres = repli** : on n'estime la taille que pour les fichiers dont la
   taille est inconnue (rares), et on le signale.
3. **Une fiche incomplète n'est pas publiée** : pas de paramètres, pas de fichier
   avec taille connue → pas de fiche au catalogue public (mieux vaut 120 fiches
   fiables que 1 800 douteuses).
4. **Historique** : le dépôt Git du catalogue garde la trace de chaque génération ;
   un mauvais normalisation se corrige par un commit, pas par une migration.

## Volume et poids estimés

- ~150 modèles pères × ~6 fichiers : ~1 000 lignes de fichiers, quelques centaines
  de Ko de JSON non compressé — négligeable, et le fichier servi peut être scindé :
  un index léger au premier chargement, le détail à la demande (voir `07`).
- La table GPU (≈ 100–200 variantes au départ, concentrée sur les cartes courantes)
  est de la même taille négligeable.

## Ce qui ferait basculer vers SQLite

- La sonde locale doit stocker et comparer des profils dans le temps.
- Le pipeline doit régénérer le catalogue en incrémental sur des milliers de dépôts.
- Un besoin de requêtes complexes côté génération (pas côté visiteur).

Tant que ces besoins n'apparaissent pas, JSON + Git restent le choix le plus sobre.
