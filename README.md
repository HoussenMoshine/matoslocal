# MatosLocal

Page web qui détecte la configuration du PC du visiteur (cœurs CPU, RAM approximative
sous Chrome, nom du GPU via WebGL) et affiche les **IA locales compatibles avec cette
machine** — LLM, vision, embeddings, génération d’images, vidéo, parole (transcription et
synthèse vocale), musique et 3D — là où [llmrun.dev](https://llmrun.dev/) demande de
choisir son GPU dans une liste.

**État (12/12/2026) : première version implémentée, servie depuis `docs/`.**
La réflexion qui a précédé le code est dans [`documentation/`](documentation/README.md),
avec le journal d’implémentation dans
[`documentation/10-implementation.md`](documentation/10-implementation.md).
Reprise des prochaines sessions : [`HANDOFF.md`](HANDOFF.md).

## Voir le site en local

Le site est statique (HTML/CSS/JS vanilla, zéro dépendance, zéro envoi de données).
Servez le dossier `docs/` en HTTP (l’affichage en `file://` est bloqué par le
chargement du catalogue JSON) :

```bash
cd docs
python3 -m http.server 8000
# puis http://localhost:8000
```

Ouverture, détection, préréglages, filtres et recherche fonctionnent sans compte ni serveur.

## Publication GitHub Pages

Le site vit dans `docs/` : dans les réglages du dépôt GitHub
(**Settings → Pages → Build and deployment → Source : Deploy from a branch**,
branche `main`, dossier **`/docs**), GitHub Pages le servira tel quel à
`https://houssenmoshine.github.io/matoslocal/` — c’est `docs/index.html` qui
devient la page d’accueil de cette URL, **aucun `index.html` à la racine du
dépôt n’est nécessaire**. Tous les chemins sont relatifs (compatibles avec ce
sous-chemin de projet). Aucune étape de build.

Filet de sécurité : un `index.html` de redirection à la racine du dépôt couvre
le cas où la source Pages serait réglée par erreur sur la racine plutôt que
sur `/docs` (il redirige alors vers `docs/`).

## Mettre à jour la liste des modèles

Le catalogue (`docs/donnees/modeles.json`) est **généré**, jamais écrit à la main :

1. Ajoutez/ajustez une entrée dans [`pipeline/sources.json`](pipeline/sources.json)
   (dépôt Hugging Face principal ou GGUF, runtime Ollama si certain, paramètres…).
2. Régénérez — métadonnées publiques uniquement, **aucun poids de modèle n’est
   téléchargé** (quelques Mo pour une passe complète) :

   ```bash
   python3 pipeline/genere_catalogue.py            # passe complète
   python3 pipeline/genere_catalogue.py --limite 5 # test rapide
   python3 pipeline/genere_catalogue.py --hors-ligne # cache .cache/hf/ seulement
   HF_TOKEN=... python3 pipeline/genere_catalogue.py # token gratuit : quotas relevés
   ```

3. `python3 pipeline/decouverte.py` actualise la découverte automatique des modèles
   récents/populares du Hub (par modalité, dédupliqués par modèle père) que le
   générateur ajoute aux fiches curatées.
4. Commitez les JSON générés : la page les lit tels quels.

Un robot GitHub Actions (`.github/workflows/maj-catalogue.yml`) refait cette passe
chaque lundi et commite le catalogue s’il a changé. Sans secret `HF_TOKEN`, les
dépôts inaccessibles retombent sur des tailles **estimées**, signalées dans l’interface.

Catégories suivies : `texte`, `vision`, `embeddings`, `image`, `video`, `parole`,
`musique`, `3d`. Le pipeline déduit quantifications GGUF, tailles mesurées, licence,
popularité, et choisit un jeu de poids cohérent dans les dépôts diffusers
(déduplication fp16/fp32/.bin, checkpoints alternatifs via `fichiers_inclus`).

## Sonde locale (profil exact, optionnel)

Un navigateur ne peut pas tout lire (VRAM, modèle CPU, disque). Le script
[`sonde/sonde.py`](sonde/sonde.py) (Python stdlib, rien à installer) lit la machine
réelle et produit un `profil.json` importable dans la page par glisser-déposer :

```bash
python3 sonde/sonde.py -o profil.json
```

Voir [`sonde/README.md`](sonde/README.md).

## Tests

```bash
python3 -m unittest discover -s tests   # pipeline, catalogue réel, sonde
node tests/compat.test.js               # moteur de compatibilité + correspondance GPU
```

Le workflow `validation.yml` lance la même chose à chaque push.

## Structure

```
matoslocal/
├── docs/                  ← site publié par GitHub Pages
│   ├── index.html
│   ├── styles.css
│   ├── app.js             ← interface : profil, filtres, cartes
│   ├── detection.js       ← détection navigateur + correspondance GPU
│   ├── compatibilite.js   ← moteur de verdicts (pur, testable sous Node)
│   ├── fonts/             ← Space Grotesk, Inter, JetBrains Mono (variables, auto-hébergées)
│   └── donnees/
│       ├── modeles.json   ← catalogue généré (1 216 modèles, 6 119 fichiers — fiches curatées + découverte automatique HF)
│       └── gpu.json       ← table GPU curée (VRAM, bande passante)
├── pipeline/
│   ├── sources.json       ← liste curatée des modèles suivis
│   ├── catalogue.py       ← collecte HF + normalisation
│   └── genere_catalogue.py
├── sonde/sonde.py         ← rapport matériel local optionnel
├── tests/                 ← tests Python + JS (stdlib / Node natif)
├── documentation/         ← cadrage, faisabilité, moteur, roadmap…
└── .github/workflows/     ← validation + mise à jour hebdomadaire du catalogue
```

## Promesse honnête

« Zéro question obligatoire, résultat immédiat, correction possible en quelques
clics » — pas « configuration exacte automatique » : la VRAM n’est jamais exposée
par un navigateur, la RAM n’est lisible qu’arrondie sous Chrome, et le disque
reste une saisie. Les estimations de vitesse sont des fourchettes. Détail des
limites dans `documentation/03-detection-materiel.md` et `documentation/06-moteur-de-compatibilite.md`.
