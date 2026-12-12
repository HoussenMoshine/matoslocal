# 09 — Risques et questions ouvertes

À trancher **avant ou pendant** les phases concernées de la roadmap.
Rien ici n'est bloquant aujourd'hui : ce sont les décisions qui coûteraient cher à prendre trop tard.

## Décisions à prendre

| # | Question | Options | Recommandation actuelle | Échéance |
|---|---|---|---|---|
| D1 | **Nom définitif** | `canirun-llm` (anglais, clair) / nom français (« Tourne sur mon PC »…) / marque propre | **Décidé le 11/12/2026 : MatosLocal** (`matoslocal`) — clarté immédiate en français (matos + local), aucun compte GitHub à ce nom au moment du choix. Reste à vérifier disponibilité de domaine et absence de collision de marque avant toute promotion publique | Avant phase 2 (promotion) |
| D2 | **Langue du site** | FR seul / FR+EN / EN seul (public llmrun-like) | FR d'abord (public naturel de l'auteur), libellés isolés pour traduction ultérieure | Phase 2 |
| D3 | **Périmètre modèles** | Texte seul / + vision / + image/audio | Texte seul au MVP ; vision seulement si la donnée Hub est propre sans travail supplémentaire — **Tranché à l'implémentation (12/12/2026) : les huit catégories dès la v1** (texte, vision, embeddings, image, vidéo, parole, musique, 3D), voir `10-implementation.md` | Phases 1–2 |
| D4 | **Accent si détection GPU faible** | « Zéro saisie » vs « saisie guidée 3 clics » | Trancher après phase 0 selon les mesures Firefox/Chrome/Safari | Fin phase 0 |
| D5 | **Hébergement** | GitHub Pages / hébergeur statique du bureau / serveur local | GitHub Pages en **site de projet** du compte `HoussenMoshine` → `https://houssenmoshine.github.io/matoslocal/` (le site hub est déjà en ligne). Conséquences : chemins relatifs obligatoires (aucun `/styles.css` absolu), et source de publication à trancher avant la phase 2 (`docs/` en publication classique, ou dossier `site/` publié via GitHub Actions) — **Tranché à l'implémentation (12/12/2026) : GitHub Pages classique depuis `docs/`** (branche `main`, dossier `/docs`), aucun build, voir `10-implementation.md` | Phase 2 |
| D6 | **Commande Ollama affichée** | Seulement si correspondance propre / toujours avec lien GGUF de repli | Afficher la commande Ollama uniquement quand le tag est certain (§04) ; sinon lien GGUF seul | Phase 1 |
| D7 | **Afficher des modèles sous licence restrictive** | Oui avec licence visible / non | Oui, licence affichée : informer vaut mieux qu'omettre, aucune redistribution n'est en jeu | Phase 1 |

## Risques techniques

1. **Détection GPU trompeuse** — une chaîne WebGL mal reconnue attribue la mauvaise
   VRAM (ex. variante 8 Go d'une carte existant aussi en 16 Go) et le verdict
   devient faux en toute confiance. Parade : badge « à confirmer » sur les
   correspondances ambiguës, correction en un clic toujours visible (`03`, `06`).
2. **VRAM jamais exposée par le navigateur** — impossible à contourner côté web ;
   la table GPU curée est la seule parade. Risque corollaire : table incomplète
   au départ → privilégier les GPU les plus répandus, étendre d'après les corrections réelles.
3. **Estimations de vitesse contestables** — les fourchettes protègent, mais un
   verdict « Tourne bien » suivi d'un modèle inutilisable décrédibilise l'outil.
   Le préfill CPU sur contextes longs est le cas le plus sournois (§06) :
   le signaler explicitement pour les gros contextes en CPU seul.
4. **Métadonnées Hub imparfaites** — paramètres déclaratifs faux, dépôts abandonnés,
   conversions GGUF de qualité inégale. Parade : taille mesurée prioritaire,
   fiches incomplètes refusées, convertisseurs reconnus en priorité (§04, `05`).
5. **Limites de débit de l'API publique** — le pipeline doit rester sobre
   (cache, pagination, passes espacées). Si les quotas gênent, un token gratuit
   puis, seulement si nécessaire, une relecture des conditions d'usage avant tout contournement.
6. **Compatibilité runtime ≠ compatibilité mémoire** — un modèle peut « tenir »
   et refuser de se lancer (runtime ancien, GPU trop vieux pour CUDA récent,
   jeu d'instructions CPU). Le verdict doit rester honnête : « compatible en
   mémoire » + prérequis affichés, jamais « garanti ».

## Risques de produit et de contexte

7. **llmrun.dev évolue** : son catalogue (1 800+ modèles en décembre 2026) et son
   avance SEO sont réels. Notre niche n'est pas « plus gros catalogue » mais
   « réponse personnalisée sans saisie » — y compris pour les PC sans GPU.
   Si la détection s'avère trop faible (D4), la niche se réduit à la saisie guidée
   + RAM/disque dans le calcul : rester viable, mais moins différenciant.
8. **Maintenance éditoriale** : la table GPU et la sélection de modèles sont un
   travail continu (nouveaux GPU, nouvelles familles). Le rythme hebdomadaire
   de la phase 3 est le vrai coût du projet — à assumer ou à réduire au catalogue minimal.
9. **Bande passante du développeur** : toute passe de collecte doit rester de
   l'ordre de quelques Mo ; les tests de la phase 0 avec de vrais modèles sont
   l'exception à décider explicitement, une fois, en connaissance de cause.
10. **Machine de développement unique** : CPU seul, Intel intégré, Linux.
    Les cas NVIDIA/AMD/Apple/Windows ne seront vérifiés que via profils simulés
    et, plus tard, retours d'utilisateurs. Le modèle de calcul doit donc rester
    fondé sur des paramètres de fiches (VRAM, bande passante), pas sur des mesures locales.

## Questions ouvertes pour plus tard

- Faut-il un mode « comparer deux machines » (avant/après upgrade RAM/GPU) ?
  Utile et réalisable côté navigateur seul — candidat phase 5.
- La sonde locale doit-elle, à terme, proposer aussi l'installation (Ollama présent ?)
  ou rester un pur rapport ? — rester pur rapport au départ (surface d'attaque et
  de support minimales), la page affiche déjà les commandes.
- Faut-il publier le catalogue JSON comme donnée ouverte réutilisable ?
  Décision à prendre en phase 3, avec une licence explicite pour les données
  générées (les métadonnées d'origine restent soumises à leurs licences).
- Les modèles d'**embeddings** et de **reranking** (petits, très utiles en local,
  aucun cache KV) méritent-ils une section dédiée dès la phase 3 ?
  Probablement oui : peu coûteux à ajouter une fois le pipeline en place.
