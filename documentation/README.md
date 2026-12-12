# MatosLocal — documentation du projet

> **État au 12 décembre 2026 : première version implémentée** (site dans `docs/`,
> pipeline dans `pipeline/`, sonde dans `sonde/`, tests dans `tests/`).
> Journal et décisions d'implémentation : `10-implementation.md`.
> Les documents 01–09 restent la trace de la planification qui a précédé le code ;
> là où l'implémentation les a dépassés (périmètre multi-modalités, publication
> depuis `docs/`), `10` le signale explicitement.

## Le projet en une phrase

Une page web qui **détecte automatiquement la configuration du PC du visiteur**
(processeur, mémoire, GPU, espace disque) et affiche **les IA locales compatibles**
avec cette machine — au lieu de lui demander de choisir son GPU dans une liste,
comme le fait [llmrun.dev](https://llmrun.dev/).

Nom : **MatosLocal** (`matoslocal`), choisi le 11/12/2026 pour sa clarté en
français — matériel détecté chez le visiteur, IA en local. Voir la décision
D1 dans `09-risques-questions-ouvertes.md`.

## Pourquoi ce projet

- llmrun.dev répond déjà à la question « cette IA tourne-t-elle sur mon GPU ? »,
  mais la réponse exige de connaître sa carte graphique et de la retrouver dans une liste.
- La plupart des visiteurs ne connaissent ni leur VRAM, ni la RAM totale exacte, ni l'espace libre.
- Une détection automatique, **corrigible à la main en un clic**, supprime cette friction.

## Le point technique à connaître dès le départ

Un navigateur web ne peut **pas** lire toute la machine : la RAM exacte, le modèle de CPU
et la taille du disque sont hors de portée dans Firefox/Safari, et la VRAM n'est jamais
exposée directement. Le projet repose donc sur **trois niveaux complémentaires**,
détaillés dans `03-detection-materiel.md` :

1. **Détection navigateur** — cœurs CPU, RAM approximative (Chrome), nom du GPU (WebGL).
2. **Correction manuelle** — des curseurs pré-remplis que l'utilisateur ajuste si besoin.
3. **Sonde locale optionnelle** (phase ultérieure) — un petit script à lancer chez soi
   qui produit un rapport exact du matériel, importable dans la page.

La promesse honnête n'est donc pas « 100 % automatique et exact », mais :
**« zéro question obligatoire, résultat immédiat, correction possible en 10 secondes »**.

## Index des documents

| Fichier | Contenu |
|---|---|
| `01-cadrage-et-vision.md` | Problème, promesse, publics visés, périmètre MVP et hors-périmètre |
| `02-analyse-llmrun-dev.md` | Ce que fait llmrun.dev (visitée le 11/12/2026), ce qu'on reprend, ce qui nous différencie |
| `03-detection-materiel.md` | Le cœur du projet : ce qu'un navigateur peut réellement détecter, limites, et la sonde locale |
| `04-sources-de-donnees-ia.md` | D'où viennent les fiches modèles : Hugging Face, Ollama, dépôts GGUF ; pipeline de mise à jour |
| `05-base-de-donnees-et-modele.md` | Modèle de données : commencer en catalogue JSON généré, SQLite plus tard ; schéma cible |
| `06-moteur-de-compatibilite.md` | Les calculs : poids du modèle, cache KV, VRAM/RAM, stockage, vitesse estimée, verdicts |
| `07-architecture-et-stack.md` | Choix techniques légers adaptés à un PC ancien et une connexion limitée |
| `08-roadmap-par-phases.md` | Construction en phases, avec critères de passage d'une phase à l'autre |
| `09-risques-questions-ouvertes.md` | Risques identifiés et décisions à prendre avant d'écrire du code |
| `10-implementation.md` | Journal de la première version livrée (12/12/2026) : ce qui est construit, décisions tranchées, heuristiques du pipeline, reste à faire |

## Contraintes de conception rappelées

- **PC de développement modeste** : Linux Mint 21.3, Intel i3-3240, 8 Go de RAM,
  pas de GPU dédié. Le site et ses outils de génération doivent rester légers.
- **Connexion limitée** (Madagascar) : page rapide et légère, catalogue compressé,
  aucun téléchargement de poids de modèles pour « tester » une compatibilité.
- **Public visé au-delà des RTX récentes** : les PC anciens en inférence CPU pure
  (8–16 Go de RAM) sont un public de premier plan, pas un cas limite.

> **Reprise de travail (prochaines sessions)** : commencer par [`../HANDOFF.md`](../HANDOFF.md)
> à la racine du dépôt — état publié, architecture, commandes, limites et backlog.

## Ordre de lecture conseillé

`01` → `02` → `03` (le nerf du projet) → `06` (les calculs) → `08` (l'ordre de construction).
Les décisions en attente sont regroupées dans `09`.
