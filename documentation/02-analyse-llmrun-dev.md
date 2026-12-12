# 02 — Analyse de llmrun.dev (référence)

Visite effectuée le 11/12/2026. Il s'agit d'observer ce qui existe pour ne pas le réinventer,
pas de copier son contenu (textes, scores, données — qui appartiennent à son auteur).

## Ce que fait llmrun.dev

Accroche : *« Can I Run LLM Model Locally? »* — savoir quelles IA tournent sur sa machine.

Structure observée :

- **« Select Your Hardware »** : l'utilisateur choisit son GPU ou son appareil Apple Silicon
  dans une liste déroulante.
- **« Check Compatibility »** : les modèles sont triés selon qu'ils tiennent dans la VRAM,
  avec une **note de compatibilité (« Fit ») de S à F**.
- **« Run It »** : installation via Ollama, LM Studio ou téléchargement GGUF.

Autour de ce cœur :

- Un catalogue d'environ **1 812 modèles** (page `/model`), chacun avec paramètres,
  VRAM requise à Q4, contexte, capacités (vision, chat, fonctions), downloads/likes.
- Un catalogue matériel d'environ **176 GPU** (+ MacBooks, mini-PC « AI boxes »),
  avec prix indicatifs et vitesses estimées (tok/s) sur des modèles de référence.
- Des classements : « Model Rankings » (score composite maison), « Browse by VRAM »,
  « Browse by use case » (coding, reasoning, vision, tool use, long context, small models).
- Des pages de fiches modèle détaillées (ex. Qwen3.8 27B « runs from 17,9 GB at Q4 »),
  des pages GPU détaillées, et une section « Learn » (guides mensuels, méthodologie
  expliquée : comment les besoins VRAM et le score composite sont calculés).

## Ce qui est bien fait (à reprendre comme idées)

1. **Le trio hardware → compatibilité → installation** est simple et juste.
2. **La quantification est au centre** : un modèle n'a pas une taille, il en a plusieurs
   (Q2 → Q8) ; afficher « à partir de X Go en Q4 » est la bonne unité pour l'utilisateur.
3. **La note Fit S–F** traduit un calcul abstrait en jugement immédiatement lisible.
4. **La VRAM d'abord, la bande passante pour la vitesse** : les pages GPU distinguent
   « ce qui décide de la taille maximale » (VRAM) de « ce qui décide de la vitesse »
   (bande passante mémoire) — c'est exactement le modèle mental à transmettre.
5. **L'installation concrète** (commande Ollama, fichier GGUF) boucle le parcours :
   savoir ne suffit pas, il faut pouvoir lancer.

## Les limites que ce projet corrige

| Limite de llmrun.dev | Notre réponse |
|---|---|
| GPU choisi dans une liste : il faut connaître son modèle et sa VRAM | Détection automatique du nom de GPU, correspondance vers la fiche GPU, correction possible |
| Pensé « GPU d'abord » : le cas CPU seul / vieux PC n'est pas un parcours de premier plan | Mode CPU seul explicite, verdicts adaptés aux machines 8–16 Go |
| RAM système et espace disque absents du calcul principal | Intégrés : RAM (dont cache KV et marge OS) et taille du fichier vs espace libre |
| Catalogue très large mais lecture par fiches individuelles | Réponse personnalisée d'emblée : « voici ce qui tourne chez vous », trié par confort |
| Score composite opaque pour un débutant | Verdicts en langage clair + fourchettes de vitesse explicites (voir `06`) |

## Ce que nous ne copierons pas

- **Le score composite et les classements éditoriaux** (« meilleurs modèles du mois ») :
  coûteux à maintenir, et notre valeur est la personnalisation, pas le palmarès.
- **Les prix et guides d'achat de GPU** : autre métier, autre maintenance.
- **Les pages SEO par GPU/modèle en masse** avant d'avoir prouvé la détection :
  d'abord un outil utile avec une centaine de fiches, l'indexation viendra après.

## Différenciation assumée

llmrun.dev est un **annuaire** (modèles × GPU en fiches croisées) qu'on interroge manuellement.
MatosLocal veut être un **diagnostic** : la page connaît (approximativement) la machine,
calcule, et répond. Si la détection échoue, le repli reste une saisie manuelle simple —
auquel cas on offre au minimum la même commodité, plus la RAM et le disque dans le calcul.

## Vigilance

- Les chiffres et modèles cités ici (1 812 modèles, 176 GPU) datent de la visite ;
  le catalogue réel de llmrun évolue vite. Ne pas fonder de décision sur ces volumes.
- Ne pas aspirer son catalogue : notre pipeline source est Hugging Face et les
  plateformes publiques (voir `04`), avec nos propres calculs.
