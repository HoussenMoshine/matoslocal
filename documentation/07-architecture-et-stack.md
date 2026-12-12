# 07 — Architecture et choix de stack

## Contraintes qui décident de tout

1. **Machine de développement ancienne** : Linux Mint 21.3, i3-3240, 8 Go de RAM.
   Pas d'IDE lourd, pas de chaîne de build gourmande, pas de conteneur nécessaire.
2. **Connexion limitée** : chaque test, chaque dépendance téléchargée coûte.
   Le produit fini doit aussi être léger pour ses visiteurs.
3. **Maintenance par une seule personne** : le système doit pouvoir rester
   sans surveillance des semaines (catalogue figé = site toujours fonctionnel).
4. **Hébergement simple et gratuit possible** : le site doit tenir sur un
   hébergeur statique ou un simple dossier servi en local.

## Architecture cible (MVP)

```
[Machine de développement]
  Pipeline local (script Python, bibliothèque standard)
    → requêtes métadonnées Hugging Face (quelques Mo/semaine)
    → catalogue JSON normalisé (modèles, fichiers, GPU)
    → commit dans le dépôt Git
                │
                ▼
[Hébergeur statique ou dossier local]
  Page HTML/CSS/JS unique + catalogue JSON
    → détection navigateur (niveaux 1–2 de 03)
    → calculs de compatibilité 100 % côté visiteur (06)
    → aucun serveur applicatif, aucun suivi, aucune base
```

Conséquences assumées :

- **Le visiteur calcule pour lui-même.** Son profil matériel ne quitte jamais
  son navigateur (vie privée par construction, cf. `03` §4).
- **Le site ne peut pas être « intelligent » côté serveur** : pas de profils
  sauvegardés, pas de recommandations personnalisées persistantes au MVP.
  C'est un choix, pas une lacune : la page recalcule à chaque visite.
- **La fraîcheur du catalogue dépend d'une passe manuelle** hebdomadaire
  au départ (voir roadmap). Le site reste correct entre deux passes.

## Choix techniques recommandés

### Site : HTML/CSS/JavaScript vanilla, sans framework

- Un seul document principal, styles sobres, JavaScript sans dépendance externe.
- Pourquoi pas de framework (React/Vue…) : aucun besoin d'hydratation serveur,
  un build Node serait une dette permanente et une consommation de bande passante
  au développement, pour zéro bénéfice visiteur.
- Pourquoi pas PHP : l'utilisateur a déjà des projets PHP, mais ici **aucune
  page n'est générée côté serveur** — tout est calculé chez le visiteur. Du statique
  pur est plus simple à héberger et impossible à « casser » côté serveur.
- Conséquence : l'hébergement peut être GitHub Pages (cohérent avec le dossier
  `/mnt/serveur/Mes-projets-GitHub` et les autres sites GitHub de l'utilisateur).

### Pipeline de génération : script Python, bibliothèque standard uniquement

- Python est présent partout ; la bibliothèque standard suffit pour requêtes HTTP,
  JSON et fichiers — **zéro dépendance à installer** (`huggingface_hub` est un
  confort, pas une nécessité : l'API REST répond en JSON simple).
- Tourne très bien sur 8 Go de RAM : le pipeline ne manipule que des métadonnées.
- Alternative shell/jq possible, mais Python gère mieux la normalisation/déduplication.

### Données : JSON généré + Git (SQLite plus tard)

Voir `05`. Le catalogue JSON est l'artefact versionné ; la question « quelle base ? »
est volontairement différée jusqu'à ce qu'un besoin réel apparaisse.

### Sonde locale (phase 4) : même philosophie

- Script Python bibliothèque standard (ou équivalent natif par OS), aucun installeur,
  aucune dépendance : il lit les commandes système natives (`03` §2) et émet le
  format de profil déjà figé dans `05`.
- Windows/macOS : mêmes lectures natives, pas de compilation exigée de l'utilisateur.

## Structure de dossier cible du projet

```
matoslocal/
├── README.md                 ← pointe vers documentation/
├── documentation/            ← ce dossier (planification, puis manuels)
├── site/                     ← page statique livrée aux visiteurs
│   ├── index.html
│   ├── styles.css (ou équivalent sobre)
│   ├── app.js                ← détection + calculs côté visiteur
│   └── donnees/
│       ├── modeles.json      ← catalogue généré (index léger)
│       └── gpu.json          ← table GPU curée
├── pipeline/                 ← génération du catalogue (machine de dev)
│   └── (scripts de collecte + normalisation, phases suivantes)
└── sonde/                    ← script local optionnel (phase 4)
```

Détail important de sobriété : scinder le catalogue en **index léger**
(id, nom, tailles clés) chargé d'emblée et **détail à la demande**
(lien de téléchargement, licence…) pour tenir l'objectif « page utile < ~300 Ko ».

## Ce qui est explicitement écarté (et pourquoi)

| Option | Pourquoi pas (pour l'instant) |
|---|---|
| Application bureau (Electron/Tauri) | Le besoin « détecter ma machine » ne justifie pas une installation ; la sonde JSON suffit |
| Backend + vraie BDD serveur | Hébergement, administration, coût, vie privée dégradée — pour un calcul 100 % local |
| Framework JS + build | Dette et bande passante sans bénéfice visiteur |
| Téléchargement de modèles pour « tester » | Interdit par nos contraintes de bande passante ; la compatibilité se calcule (§06) |
| Scraping massif d'Ollama | Fragile et questionnable en conditions d'usage (§04) ; Ollama sert d'abord de cible d'installation |

## Questions techniques laissées aux phases de test

- Le catalogue doit-il être servi compressé (gzip du serveur statique suffit
  en général) ou pré-scindé en plusieurs fichiers ? → trancher au premier
  hébergement réel, avec des chiffres.
- Faut-il un service worker pour un usage hors-ligne du catalogue déjà chargé ?
  Utile pour les connexions irrégulières, mais complexité de cache à gérer :
  décision en phase 2, pas avant.
- Internationalisation (FR/EN) : la page est pensée en français d'abord ;
  les libellés de verdicts sont isolés pour une traduction ultérieure éventuelle.
