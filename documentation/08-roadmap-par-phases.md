# 08 — Roadmap par phases

Principe : **chaque phase produit quelque chose d'utilisable ou de mesurable**,
et ne commence que si la précédente a répondu à ses questions. Les phases 0–1 peuvent
échouer/dévier sans coût : c'est leur rôle.

## Phase 0 — Vérifications techniques jetables

Objectif : trancher les incertitudes des documents `03` et `06` avant tout design.

- [ ] Page de test jetable mesurant, sur la machine de développement (i3-3240,
      GPU intégré Intel) sous Firefox et Chrome : cœurs, `deviceMemory`,
      chaîne WebGL complète, `userAgentData` si présent.
- [ ] Vérification des quotas et champs réels de l'API Hugging Face sur une
      vingtaine de dépôts (fichiers, tailles, licences, paramètres).
- [ ] Lancements réels de 3–4 modèles CPU sous Ollama (ex. classes 1B / 3B / 8B en Q4)
      pour caler marges RAM et fourchettes de vitesse sur la machine actuelle.
- [ ] Décision consignée : taux de couverture attendu de la correspondance GPU détecté → fiche.

**Critère de passage** : on sait ce que la détection navigateur donnera sur
Firefox/Chrome/Safari pour les machines courantes, et les formules de `06`
sont recalées sur au moins des mesures CPU réelles.

## Phase 1 — Catalogue statique v1

Objectif : la donnée, sans interface soignée.

- [ ] Pipeline de collecte ciblé (§04) : liste blanche d'auteurs + tri popularité,
      métadonnées seulement, cache local respectueux des limites du Hub.
- [ ] Normalisation vers le schéma de `05` : modèles pères dédupliqués,
      fichiers avec tailles mesurées et quantifications extraites.
- [ ] Table GPU v1 : les ~30–50 variantes les plus courantes (RTX 3060→5090,
      RX 7600→7900, Intel Arc/UHD fréquents, Apple Silicon M1→M4), VRAM + bande passante.
- [ ] Catalogue publié en JSON versionné ; contrôle visuel des fiches.

**Critère de passage** : ~50–100 fiches modèles fiables, zéro taille inventée,
chaque fiche pointant vers un fichier téléchargeable réel.

## Phase 2 — Page MVP (parité avec llmrun + surplus)

Objectif : un outil complet utilisable par un tiers.

- [ ] Page statique (`07`) : profil détecté (niveau 1) + corrections (niveau 2),
      curseurs RAM/VRAM/disque/contexte, mode CPU seul.
- [ ] Moteur de compatibilité de `06` côté visiteur ; verdicts, quantification
      recommandée, taille, fourchette de vitesse, commande Ollama ou lien GGUF.
- [ ] Filtres : usage (chat/code/vision), taille maximale, « tourne bien seulement ».
- [ ] Tests sur la machine de développement (CPU seul, 8 Go) et sur les profils
      simulés des autres publics de `01`.

**Critère de passage** : un visiteur ne connaissant pas sa VRAM obtient une
liste juste en corrigeant au plus deux champs ; la page reste légère
(objectif ~300 Ko) sur connexion limitée.

## Phase 3 — Fraîcheur et couverture

Objectif : ne pas devenir un catalogue mort.

- [ ] Passe de mise à jour rendue routinière (script unique, aperçu des diffs,
      publication en un commit) ; rythme hebdomadaire ou bi-hebdomadaire.
- [ ] Extension du catalogue (~150 fiches) et de la table GPU d'après les
      recherches réelles des visiteurs (corrections de GPU les plus faites).
- [ ] Fiches modèles enrichies prudemment : capacités vérifiées, prérequis runtime connus.
- [ ] Éventuellement : indexation SEO sobre (une page de synthèse par famille
      de modèles ou par tranche VRAM) — seulement après preuve d'usage.

**Critère de passage** : les nouveaux modèles populaires du mois entrent au
catalogue sans réécriture du pipeline.

## Phase 4 — Sonde locale optionnelle

Objectif : la précision complète pour qui le souhaite (`03` niveau 3).

- [ ] Script autonome (Linux d'abord, puis Windows/macOS) émettant le profil
      JSON figé en `05` : CPU exact, RAM, GPU/VRAM réels (`nvidia-smi` etc.),
      espaces disques.
- [ ] Import du rapport dans la page (glisser-déposer), profils pré-remplis.
- [ ] Documentation d'usage courte, dans la page et dans `documentation/`.

**Critère de passage** : sur la machine de développement, le profil importé
est exact au champ près, et la liste résultante correspond aux lancements réels.

## Phase 5 — Extensions possibles (rien n'est promis)

- Modèles d'images (diffusion) et audio (Whisper) : autres pipelines de taille
  (pas de cache KV), autres prérequis — chantier séparé (§04) ;
- Historique local de profils (« comparer avant/après upgrade »), 100 % navigateur ;
- Scores de qualité en surcharge pour départager deux modèles « Tourne bien » ;
- Traduction EN si un public anglophone se présente.

## Rythme et garde-fous

- Des sessions courtes et fréquentes plutôt que de longues sessions :
  chaque phase se termine par un artefact montrable (mesures, catalogue, page).
- **Aucune phase ne télécharge de poids de modèles** pour « tester », sauf
  les micro-outils de la phase 0 (quelques Go une fois, sur décision explicite
  au vu de la connexion limitée).
- Si la phase 0 montre que la détection GPU navigateur est trop peu fiable,
  la phase 2 bascule son accent sur la correction guidée (recherche de GPU
  assistée) — le projet reste viable, la promesse « zéro saisie » devient
  « saisie guidée en 3 clics ». Décision à consigner dans `09`.
