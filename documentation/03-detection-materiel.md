# 03 — Détection du matériel : faisabilité réelle

C'est le document central du projet. La question posée : **une page web peut-elle
connaître la configuration du PC du visiteur ?** Réponse courte : **partiellement**.
Ce document détaille ce qui est accessible, navigateur par navigateur, puis la stratégie
en trois niveaux qui contourne proprement les limites.

## 1. Ce qu'un navigateur peut obtenir sans rien demander

### 1.1 Nombre de cœurs logiques — fiable, partout

- API : `navigator.hardwareConcurrency`.
- Présente dans Chrome, Firefox, Safari, Edge. Valeur = cœurs logiques (threads),
  pas la fréquence ni le modèle de CPU.
- Utile pour : distinguer « CPU très modeste » (2 cœurs) de « CPU correct » (8+),
  et estimer grossièrement la vitesse CPU.

### 1.2 RAM approximative — Chrome/Edge seulement, et arrondie

- API : `navigator.deviceMemory` (gigaoctets).
- **Chrome et Edge uniquement.** Firefox et Safari ne l'exposent pas.
- Volontairement imprécise : valeur arrondie (par paliers), plafonnée bas sur
  beaucoup de configurations. Elle donne un ordre de grandeur (4 / 8), pas un diagnostic.
- Conséquence : sur Firefox/Safari, la RAM démarrera sur la valeur par défaut
  proposée (par ex. préparer la liste pour 8 Go) et restera corrigeable.

### 1.3 Nom du GPU — souvent accessible via WebGL

- Technique : lire le renderer WebGL masqué/non masqué
  (`UNMASKED_RENDERER_WEBGL` via l'extension de débogage WebGL).
- Chrome/Firefox : retourne fréquemment le vrai nom, ex. « NVIDIA GeForce RTX 4060 »,
  « AMD Radeon RX 7900 XTX », ou « Intel Iris Xe Graphics ».
- Safari : masque fréquemment le nom réel (Apple Silicon y apparaît de façon générique),
  et certaines plateformes renvoient des noms tronqués ou « SwiftShader » (rendu logiciel).
- Le nom seul ne donne pas la VRAM : il faut une **table de correspondance manuelle**
  nom de GPU → VRAM, bande passante, famille (voir `05`). Cette table est un travail
  éditorial permanent, comme chez llmrun.dev (176 GPU).
- Cas piège : GPU intégré Intel/AMD dont le nom ne dit pas la RAM partagée
  (« Intel UHD Graphics » sous des CPU très différents).

### 1.4 Plateforme et architecture — Chrome surtout

- API moderne : `navigator.userAgentData.getHighEntropyValues()`
  (Chrome/Edge) peut donner plateforme, architecture (x86/arm), bitness.
- Ailleurs : analyse de la chaîne `userAgent`, fragile et de moins en moins précise
  (les navigateurs réduisent volontairement ces informations).
- Utile surtout pour choisir la bonne commande d'installation et écarter les GPU
  impossibles (ex. pas de CUDA sur ARM).

### 1.5 Ce que le navigateur ne donne pas (et ne donnera pas)

| Information | Pourquoi elle est inaccessible | Parade |
|---|---|---|
| **VRAM exacte du GPU** | Aucune API web ne l'expose. WebGPU (`navigator.gpu`) donne des infos d'adaptateur hétérogènes selon les navigateurs, mais pas une taille de VRAM fiable et comparable. | Table GPU curée (nom → VRAM) + curseur de correction |
| **RAM totale exacte** | `deviceMemory` absent (Firefox/Safari) ou arrondi/plafonné (Chrome) | Curseur de correction pré-rempli au mieux |
| **Modèle exact du CPU** | Aucune API ; seul le nombre de cœurs est connu | Champ texte optionnel « modèle du CPU » + curseurs |
| **Espace disque total et libre** | `navigator.storage.estimate()` donne le **quota du navigateur**, pas le disque | Saisie de l'espace libre (avec aide par OS) ; sonde locale plus tard |
| **Drivers, CUDA/ROCm, version d'Ollama** | Hors du bac à sable navigateur, par conception | La fiche modèle indique les prérequis à vérifier |

**Conclusion de conception** : la détection web seule ne peut pas tenir la promesse
« configuration complète automatique ». Elle peut tenir celle-ci :
**pré-remplir correctement la majorité des cas courants, et rendre la correction
triviale pour le reste.** D'où les trois niveaux ci-dessous.

## 2. Stratégie en trois niveaux

### Niveau 1 — Détection navigateur (MVP)

Au chargement, la page tente, silencieusement et sans traqueur :

1. cœurs logiques ;
2. RAM approximative si disponible ;
3. nom de GPU via WebGL (+ correspondance vers la table GPU) ;
4. plateforme/architecture si disponible.

Elle affiche alors un **profil détecté** résumé, par exemple :

> « Détecté : 8 cœurs · ~8 Go de RAM · NVIDIA GeForce RTX 4060 (8 Go, d'après la fiche)
> · Windows 11 x64 »

avec un badge de confiance par champ (« détecté », « estimé », « à confirmer »).
La liste de modèles compatibles se calcule immédiatement.

### Niveau 2 — Correction manuelle (MVP, toujours présent)

Chaque champ du profil est éditable, au même endroit :

- curseur ou liste RAM totale (4 / 8 / 16 / 32 / 64 / 128 Go) ;
- GPU : liste déroulante alimentée par la table GPU **ou** saisie libre de la VRAM
  en Go, plus l'option explicite « CPU seul (pas de GPU dédié) » ;
- espace disque libre (saisie en Go, avec un lien d'aide montrant où le lire
  sous Windows / macOS / Linux) ;
- contexte visé (4k / 8k / 32k / 128k) car il change le cache KV (voir `06`).

Règle d'or UX : **la correction ne doit jamais être obligatoire pour voir un résultat.**
Même si aucune détection n'aboutit (Safari strict, GPU masqué), la page propose
un profil par défaut raisonnable (8 Go, CPU seul) et des curseurs.

### Niveau 3 — Sonde locale optionnelle (phase ultérieure)

Pour la précision complète (CPU exact, RAM exacte, VRAM, disques), la seule voie
honnête est un petit programme **que l'utilisateur lance chez lui** :

- Forme envisagée : un script autonome (Python bibliothèque standard uniquement,
  ou équivalent shell/PowerShell) qui lit la machine et produit un **rapport JSON**.
- L'utilisateur importe/glisse ce rapport dans la page (2e option : la page lit
  un serveur local lancé par l'utilisateur — plus délicat côté sécurité des
  navigateurs modernes, *Private Network Access* ; à éviter au MVP).
- Sources d'information par OS (existantes, natives, sans installation lourde) :

| OS | CPU | RAM | GPU / VRAM | Disques |
|---|---|---|---|---|
| Linux | `lscpu`, `/proc/cpuinfo` | `free` | `lspci`, `nvidia-smi` (NVIDIA), `rocm-smi` (AMD) | `df`, `lsblk` |
| Windows | `Get-CimInstance Win32_Processor` | `Win32_OperatingSystem` | `Win32_VideoController`, `nvidia-smi` | `Win32_LogicalDisk` |
| macOS | `sysctl` (marque du CPU) | `sysctl hw.memsize` | `system_profiler SPDisplaysDataType` | `df` |

- La sonde est un projet dans le projet : elle arrive **après** la preuve de valeur
  du site (voir roadmap). Son format de sortie doit être figé dès le MVP
  dans le modèle de données (`05`), pour que la page sache déjà l'accepter.

## 3. Correspondance GPU détecté → fiche GPU

Le maillon fragile du niveau 1 : passer d'une chaîne WebGL libre
(« ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 …) ») à une ligne de la table GPU.

Approche envisagée, par ordre de robustesse :

1. **Normalisation** de la chaîne (retirer les préfixes « ANGLE », les wrappers
   navigateur, ne garder que le cœur du nom).
2. **Recherche par mots-clés** dans la table curée (marque + modèle + taille si présente).
3. **Règle de repli** : si plusieurs variantes existent (RTX 4060 8 Go vs 16 Go),
   prendre la plus fréquente **et marquer le champ « à confirmer »** avec la liste
   des variantes à un clic.
4. **Cas Apple Silicon** : mémoire unifiée = RAM totale ; le GPU « fiche » est le SoC
   (M1/M2/…), la VRAM lue est la RAM elle-même. À traiter comme un type de machine
   à part entière, pas comme un GPU classique.

La table GPU (nom, variantes, VRAM, bande passante, famille) est une **donnée curée**,
maintenue à la main au départ, extensible ensuite (voir `05`). C'est le principal
travail éditorial du projet, devant même le catalogue de modèles.

## 4. Vie privée et sécurité

- La détection se fait **dans le navigateur du visiteur** ; aucun envoi du profil
  matériel vers un serveur n'est nécessaire au MVP (tout le calcul est local).
- Ne pas constituer d'empreinte durable : pas d'identifiant par machine, pas de
  stockage distant. Si un historique « mes profils » existe un jour, stockage local uniquement.
- La page ne doit jamais tenter d'interroger `localhost` sans action explicite de
  l'utilisateur (les navigateurs bloquent ou interdisent ces accès inter-origines
  depuis des pages publiques ; contourner cette protection serait en outre suspect).
- Le rapport de la sonde locale est un fichier que l'utilisateur choisit d'importer ;
  il ne contient ni nom d'utilisateur, ni numéro de série, ni liste de fichiers —
  uniquement les champs du profil (voir schéma dans `05`).

## 5. Ce que la phase 0 doit vérifier empiriquement

Avant tout engagement, de petits essais jetables (voir roadmap, phase 0) :

- [ ] Valeurs réelles de `hardwareConcurrency`, `deviceMemory`, renderer WebGL
      sur la machine de développement et sur Firefox + Chrome.
- [ ] Comportement avec un GPU intégré Intel (cas probable de la machine actuelle).
- [ ] Rendu de la chaîne WebGL brute sur Windows/macOS si accessible via retour d'utilisateurs.
- [ ] Ce que WebGPU expose ou n'expose pas là où il existe (sans en dépendre).

Ces essais tranchent entre « la correspondance GPU couvrira 80 % des visiteurs »
et « il faudra mettre la correction manuelle encore plus en avant ».
