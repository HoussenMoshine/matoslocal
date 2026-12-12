# 10 — Journal d’implémentation (12 décembre 2026)

> Statut du projet après cette passe : **première version complète et fonctionnelle**,
> publiée statiquement depuis `docs/`. Ce document consigne ce qui a été construit,
> les décisions tranchées au passage et les écarts assumés par rapport au plan initial.

## Livré

| Élément | Emplacement |
|---|---|
| Page (détection, profil corrigeable, presets, filtres par modalité, recherche, cartes verdicts, variantes dépliables, commande Ollama copiable) | `docs/index.html`, `docs/app.js`, `docs/styles.css` |
| Moteur de compatibilité pur (testable sous Node) | `docs/compatibilite.js` |
| Détection navigateur + correspondance nom GPU → fiche (avec ambiguïté signalée) | `docs/detection.js` |
| Table GPU curée (≈ 85 variantes, VRAM + bande passante, mémoire unifiée Apple) | `docs/donnees/gpu.json` |
| Catalogue généré : **89 modèles, 723 fichiers**, 8 catégories | `docs/donnees/modeles.json` |
| Pipeline de génération (Python stdlib, métadonnées HF uniquement, cache, mode hors-ligne) | `pipeline/` |
| Liste curatée des modèles suivis | `pipeline/sources.json` |
| Sonde locale (Linux/macOS/Windows, rapport JSON au format du profil) | `sonde/sonde.py` |
| Tests (13 JS, 12 Python) + workflows GitHub (validation, mise à jour hebdomadaire) | `tests/`, `.github/workflows/` |

## Décisions tranchées pendant l’implémentation

- **D3 (périmètre) dépassée par la demande du 12/12** : au lieu du MVP « texte seul »
  puis extension phase 5, les huit catégories sont livrées dès la v1 : `texte`,
  `vision`, `embeddings`, `image`, `video`, `parole` (transcription **et** synthèse
  vocale, distinguées par les capacités), `musique`, `3d`. Le moteur partage un
  socle (besoin = poids + activation + runtime vs budget VRAM/RAM, disque) avec des
  activations propres à chaque modalité : cache KV pour les LLM, activation latents
  pour l’image/vidéo, quasi nul pour la parole et les embeddings ; plafond « Limite »
  pour l’image/vidéo/3D en CPU seul.
- **D5 (publication) tranchée** : GitHub Pages classique depuis le dossier **`docs/`**
  (branche `main`), aucun build, chemins relatifs. Le dossier `site/` de `07` devient
  donc `docs/`.
- **Phase 0 vérifiée en conditions réelles** : l’API Hugging Face (`?blobs=true`)
  fournit les tailles mesurées de chaque fichier — c’est elle qui alimente le
  catalogue (723 fichiers, dont 27 estimés faute de dépôt accessible et signalés
  comme tels dans l’interface). La sonde a été exécutée sur la machine de
  développement (i3-3240, 8 Go RAM, `GeForce GT 730` via `nvidia-smi`, disque du
  dossier personnel) et la page a été pilotée dans un navigateur headless
  (détection, préréglages, filtres, recherche : aucun erreur console).
- **Correspondance GPU prudente** : une correspondance partielle exige un token de
  modèle commun (avec chiffre) — « GeForce GT 730 » ne se voit attribuer aucune des
  RTX de la table, plutôt une mauvaise VRAM en toute confiance. Les variantes
  ambiguës (RTX 3060 8/12 Go…) sont proposées en boutons, plus fréquente présélectionnée.

## Heuristiques du pipeline (à connaître)

Les dépôts diffusers contiennent souvent plusieurs distributions des mêmes poids
(checkpoint racine, layout diffusers, variantes fp16/fp32/OpenVINO). Le pipeline
choisit **un** ensemble cohérent par dépôt : déduplication par jeu logique et par
sous-dossier (fp16 plutôt que fp32), suppression des dossiers alternatifs
(`onnx/`, `vae_1_0`…), et pour la mémoire d’un pipeline multi-composantes :
groupe principal (unet/transformer) + 25 % du reste (encodeurs souvent déchargés).
Quand un dépôt contient plusieurs checkpoints **alternatifs** (Chatterbox, F5-TTS),
la source curatée désigne le jeu requis via `fichiers_inclus` — les tailles restent
mesurées. Les fichiers `mmproj` des modèles vision sont ajoutés au téléchargement
de chaque variante GGUF.

## Reste à faire (non bloquant)

- Caler les marges sur des lancements réels variés (aujourd’hui : profils simulés
  des publics de `01` + cas de la doc `06` en tests automatisés).
- Étendre la table GPU et la liste de modèles au fil des corrections des visiteurs
  (le retour « GPU non reconnu » de la page est l’indicateur à suivre).
- Décider, en phase 3, de la licence des données générées (question ouverte de `09`).
- Traduction EN éventuelle : les libellés de verdicts sont isolés dans
  `docs/compatibilite.js` (`LIBELLES`).
