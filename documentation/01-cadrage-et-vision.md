# 01 — Cadrage et vision

## Le problème

Pour savoir quelle IA locale installer, il faut répondre à quatre questions :

1. Combien de mémoire (VRAM GPU ou RAM système) ai-je ?
2. Mon GPU est-il compatible (NVIDIA/AMD/Intel/Apple, drivers, ROCm/CUDA) ?
3. Mon processeur est-il assez rapide pour une inférence CPU ?
4. Ai-je assez d'espace disque pour le fichier du modèle ?

Aujourd'hui, chaque outil (llmrun.dev, fiches Hugging Face, docs Ollama) suppose que
l'utilisateur **connaît déjà** les réponses et les saisit lui-même. Or :

- beaucoup de visiteurs ignorent leur modèle de GPU et leur quantité de VRAM ;
- « 8 Go de RAM » ne dit pas combien est réellement disponible ;
- les chiffres « 9B », « 27B » des modèles ne se traduisent pas en Go nécessaires
  sans calcul (quantification, cache KV, contexte).

Résultat : des téléchargements de plusieurs Go qui échouent ou tournent à 2 tok/s,
et des utilisateurs qui abandonnent.

## La promesse du projet

> Ouvrir la page → voir sa machine détectée → voir la liste des IA compatibles,
> classées par confort d'utilisation, avec la taille à télécharger et la commande
> d'installation (Ollama ou lien GGUF).

Trois engagements de conception :

- **Zéro question obligatoire.** La détection navigateur et les valeurs par défaut
  produisent un résultat immédiat, même imparfait.
- **Correction en un geste.** Chaque valeur détectée est affichée et ajustable
  (curseurs RAM/VRAM/disque, liste GPU) ; la liste se recalcule instantanément.
- **Honnêteté sur l'incertitude.** Les estimations de vitesse sont des fourchettes,
  pas des chiffres marketing. Les limites de la détection sont dites clairement.

## Publics visés

| Public | Besoin principal | Exemple |
|---|---|---|
| PC modeste / ancien (8–16 Go RAM, CPU seul) | Aller à l'essentiel : les petits modèles qui tournent en CPU | Machine de développement actuelle : i3-3240, 8 Go — les modèles 1B–4B quantifiés, voire 7–9B en Q4 au ralenti |
| PC gaming milieu de gamme (GPU 8–16 Go VRAM) | Le meilleur modèle qui tient dans la VRAM | RTX 4060/4070, RX 7600… |
| Mac / mémoire unifiée | Modèles plus gros que la VRAM des GPU équivalents | M1/M2/M3/M4 avec 16–64 Go unifiés |
| Débutant LLM local | Une recommandation simple plutôt qu'un tableau | « Installe celui-ci, il prendra 4,7 Go » |
| Utilisateur avancé | Filtres par usage, quantification, contexte | Coding, vision, tool use, embeddings |

## Périmètre du MVP (première version utile)

- Détection navigateur (cœurs, RAM approximative si disponible, nom GPU si disponible).
- Curseurs de correction : RAM totale, VRAM (ou « CPU seul »), espace disque libre, contexte visé.
- Catalogue d'environ 50 à 150 modèles texte **locaux et quantifiables** (GGUF/Ollama),
  sélectionnés pour leur popularité — pas les 1 800 fiches d'llmrun.dev d'emblée.
- Pour chaque modèle : verdict de compatibilité, quantification recommandée,
  taille du fichier à télécharger, estimation de vitesse (fourchette), lien/commande d'installation.
- Mode « CPU seul » explicite, pas seulement les verdicts GPU.

## Hors périmètre (volontairement)

- **Télécharger ou exécuter des modèles sur le site.** La page indique quoi installer ;
  elle ne lance jamais d'inférence.
- Comptes utilisateurs, historique synchronisé, « ma machine » sauvegardée en ligne
  (la configuration reste dans le navigateur, par vie privée).
- Benchmarks mesurés maison à grande échelle (contrairement à llmrun, pas de banc d'essai GPU).
- Comparateur de prix de GPU / guides d'achat (le créneau d'llmrun.dev « Learn »).
- Modèles purement cloud (API payantes) : le sujet est l'IA **locale**, sur la machine du visiteur.
- Image/vidéo générative et audio dans le MVP (phase ultérieure éventuelle, voir roadmap).

## Critères de réussite (au-delà du MVP)

1. **Friction** : un visiteur qui ne connaît pas sa VRAM obtient une liste utile
   sans rien saisir.
2. **Exactitude** : sur les machines courantes, au moins 8 verdicts sur 10 confirmés
   par l'expérience réelle (le modèle se lance à une vitesse du bon ordre de grandeur).
3. **Fraîcheur** : le catalogue intègre les nouveaux modèles populaires sous 2 semaines.
4. **Légèreté** : page initiale utile en moins de ~300 Ko transférés, utilisable
   sur un PC ancien et une connexion limitée.

## Principes directeurs

- **Le catalogue est généré, pas écrit à la main.** Les fiches viennent des plateformes
  (Hugging Face en tête) et sont normalisées par un pipeline local (voir `04`).
- **Statique d'abord.** Pas de serveur applicatif 24 h/24 : la maintenance doit tenir
  sur la machine de développement actuelle.
- **La détection sert le calcul, pas l'inverse.** Si une donnée n'est pas détectable
  (VRAM, disque), on pré-remplit au mieux et on laisse corriger — plutôt que de simuler
  une précision mensongère.
