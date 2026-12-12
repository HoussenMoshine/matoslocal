# 04 — Sources de données pour le catalogue de modèles

Question : d'où viennent les fiches « modèle, taille, fichiers GGUF disponibles » ?
Réponse courte : **des métadonnées publiques des plateformes, jamais des poids des modèles**.
Le pipeline télécharge des fiches texte (quelques Ko par modèle), calcule, et publie
un catalogue léger. Aucun modèle n'est téléchargé pour décider s'il « tourne ».

## 1. Hugging Face Hub — source principale

L'API publique du Hub expose les modèles en JSON, sans compte pour la lecture
métadonnées (limites de débit à respecter, voir §5).

Vérification faite le 11/12/2026 sur l'endpoint :

`GET https://huggingface.co/api/models?pipeline_tag=text-generation&filter=gguf&sort=downloads&direction=-1&limit=…`

Réponse utile dès ce niveau (sans détail) : `id` du dépôt, `downloads`, `likes`,
`tags` (dont la licence, ex. `license:mit`), `pipeline_tag`, dates de création.

Avec le détail (`full=true`), on récupère en plus la liste des **fichiers du dépôt
avec leurs tailles** (`siblings\[\].rfilename` et taille), c'est-à-dire exactement
ce dont le calcul de compatibilité a besoin pour chaque fichier GGUF :
nom du fichier (souvent le niveau de quantification y figure, ex. `…Q4_K_M.gguf`)
et taille réelle en octets.

Ce que l'on en extrait par modèle :

- identifiant, auteur, licence ;
- popularité (téléchargements, likes) pour la sélection et le tri par défaut ;
- date de dernière modification (fraîcheur) ;
- fichiers GGUF et tailles (le cœur du calcul stockage/VRAM) ;
- paramètres du modèle quand disponibles (config du dépôt d'origine, nombre de
  paramètres totaux/actifs pour les MoE) ;
- capacité (texte seul, vision…) via `pipeline_tag` et la config.

### Sélection dans le Hub (plutôt que tout télécharger)

Le Hub compte des centaines de milliers de dépôts ; tout aspirer serait illisible
et coûteux en bande passante. Stratégie de sélection :

1. **Filtre de départ** : usage texte (`pipeline_tag=text-generation` et proches),
   présence de fichiers **GGUF** (format d'exécution locale dominant via llama.cpp/Ollama)
   ou, à défaut, dépôts officiels safetensors rattachables à des conversions GGUF connues.
2. **Tri par popularité** (téléchargements sur 30 jours / total) et **liste blanche
   d'auteurs/familles** pour la qualité : Alibaba (Qwen), Google (Gemma), Meta (Llama),
   Mistral, Microsoft (Phi), DeepSeek (distillations), Hugging Face (SmolLM)…,
   plus les convertisseurs GGUF reconnus (voir §3).
3. **Plafond au MVP** : quelques dizaines puis ~150 fiches modèles « père »
   (voir déduplication §4), plutôt que des milliers de dépôts.

### Interrogations utiles à prévoir dans le pipeline

- Recherche par auteur/famille (`author=…`, `search=…`) pour « tous les Qwen3 GGUF ».
- Tri par `lastModified` pour ne récupérer que les nouveautés à chaque passe.
- Fichiers d'un dépôt précis pour les dépôts de conversion (unsloth, bartowski…).

## 2. Ollama — la commande d'installation, pas le catalogue

- La bibliothèque Ollama expose pour chaque modèle des « tags » avec leur **taille
  de téléchargement**, sa fenêtre de contexte et ses capacités (vision, tools, thinking).
  C'est la donnée parfaite pour afficher « `ollama run qwen3:8b` — 5,2 Go ».
- Il n'existe pas d'API publique documentée et stable pour énumérer la bibliothèque :
  l'accès se ferait par lecture des pages. **Fragile** (mise en page libre de changer)
  et à manier avec prudence (conditions du site, débit raisonnable).
- Décision de cadrage : Ollama est d'abord une **cible d'installation affichée**
  (commande à copier), alimentée quand c'est possible proprement ; à défaut,
  le lien de téléchargement GGUF suffit. L'aspiration d'Ollama n'est jamais un
  prérequis du MVP.

## 3. Dépôts de conversion GGUF — là où sont les fichiers

Les poids GGUF prêts à l'emploi vivent sur Hugging Face dans des dépôts tenus par :

- les auteurs originaux du modèle (de plus en plus souvent directement) ;
- des convertisseurs communautaires reconnus (ex. **Unsloth**, **bartowski**, **MaziyarPanahi**…) ;
- parfois sous forme de **dépôts par famille** regroupant plusieurs tailles.

Conséquence pour le modèle de données : séparer le **modèle père** (Qwen3-9B,
paramètres, licence, contexte) de ses **fichiers GGUF** (dépôt source, niveau de
quantification, taille). Un même père peut avoir plusieurs sources de fichiers —
on retient la plus complète/fiable et on affiche ses liens.

## 4. Normalisation : de dix dépôts à une fiche

Le travail principal du pipeline n'est pas de télécharger, c'est de **dédupliquer et nommer** :

- Regrouper les dépôts `…-GGUF` vers leur modèle père (règles sur le nom, auteur, config).
- Extraire la taille en paramètres depuis le nom (« 9B », « 35B-A3B » → 35B totaux,
  3B actifs) **et** la recouper avec la config quand elle existe.
- Extraire le niveau de quantification depuis le nom de fichier
  (`Q4_K_M`, `Q5_K_S`, `Q8_0`, `UD-Q4_K_XL`…), avec une table de correspondance
  vers le nombre de bits effectif (voir `06`).
- Détecter les capacités : vision (pipeline et cartes du modèle), outils/fonctions,
  thinking — champs présents dans les métadonnées quand elles sont propres,
  sinon déduits prudemment et marqués « non vérifié ».
- Marquer licence et date ; un modèle sous licence restrictive reste listable
  (l'information est utile) mais sa licence est affichée.

Point de vigilance : les métadonnées du Hub sont **déclaratives** (remplies par les
auteurs des dépôts). Tailles de fichiers : fiables (mesurées par la plateforme).
Paramètres/capacités : à recouper ; en cas de conflit, la donnée mesurée (taille
de fichier) prime pour le calcul de stockage, et le verdict doit rester prudent.

## 5. Conditions, limites et bon usage des plateformes

- **Limites de débit Hugging Face** : l'API publique est limitée ; un token
  d'accès (gratuit) relève les quotas. Le pipeline doit travailler **par petites
  passes** (quelques centaines de requêtes), mettre en cache, et ne jamais boucler
  sur tout le Hub. Les quotas exacts sont à re-vérifier à l'implémentation.
- **Webhooks/événements Hub** : existent pour les organisations/dépôts suivis —
  hors MVP (voir roadmap : mise à jour hebdomadaire manuelle suffisante au départ).
- **Licences des modèles** : la fiche affiche la licence détectée ; le projet ne
  redistribue aucun poids, seulement des liens vers les dépôts d'origine.
- **Bande passante en développement** : une passe complète du catalogue MVP
  (150 modèles en métadonnées détaillées) représente de l'ordre de quelques Mo.
  Prioriser cette sobriété dans le pipeline (cache local, pagination, jamais de
  téléchargement de fichiers `.gguf`).

## 6. Autres sources envisagées (plus tard)

| Source | Valeur | Limite |
|---|---|---|
| LM Studio (dépôts GGUF mis en avant) | Commandes/liens déjà triés pour l'usage bureau | Pas d'API publique propre ; lecture du Hub déjà couverte |
| ModelScope, Kaggle Models | Modèles populaires hors Hub | Chevauchement fort avec le Hub ; à évaluer après le MVP |
| Classements publics (benchmarks LMArena, Open LLM Leaderboard…) | Score de qualité pour départager deux modèles compatibles | Notre promesse est la compatibilité, pas le palmarès ; données à ajouter en surcharge seulement |
| Fiches llmrun.dev | — | **Exclue** : catalogue d'autrui, pas de réutilisation sans accord (§02) |

## 7. Chaîne de production envisagée (résumé)

1. **Collecte** (machine de développement, session hebdomadaire) : requêtes ciblées
   sur l'API Hub + liste blanche d'auteurs, métadonnées seulement.
2. **Normalisation** : déduplication vers les modèles pères, extraction
   paramètres/quantifications/tailles, contrôles de cohérence.
3. **Publication** : catalogue JSON généré, versionné avec le site ; la page le lit tel quel.
4. **Contrôle visuel** : aperçu des entrées nouvelles/modifiées avant publication
   (une fiche fausse coûte plus cher qu'une fiche en retard).

Le détail du schéma cible est dans `05-base-de-donnees-et-modele.md`.
