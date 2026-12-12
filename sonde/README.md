# Sonde locale MatosLocal

Petit script **Python (bibliothèque standard uniquement, rien à installer)** qui lit la configuration réelle de votre machine et produit le profil JSON que la page web sait importer (glisser-déposer dans la zone prévue, ou bouton « Importer un profil JSON »).

## Usage

```bash
python3 sonde/sonde.py                # affiche le JSON sur la sortie standard
python3 sonde/sonde.py -o profil.json # écrit le fichier à glisser dans la page
```

Puis sur la page MatosLocal : glissez `profil.json` dans la zone « Rapport de la sonde locale », ou cliquez « Importer un profil JSON ».

## Ce qu’elle lit

| Champ | Linux | macOS | Windows |
|---|---|---|---|
| Cœurs CPU | `os.cpu_count()` | idem | idem |
| Modèle CPU | `/proc/cpuinfo` | `sysctl` | `platform.processor()` puis CIM |
| RAM totale | `/proc/meminfo` | `sysctl hw.memsize` | `GlobalMemoryStatusEx` |
| GPU / VRAM | `nvidia-smi`, `rocm-smi`, sinon `lspci` | `system_profiler` (mémoire unifiée Apple détectée) | `nvidia-smi`, sinon CIM `Win32_VideoController` |
| Espace libre | espace libre du dossier personnel (`shutil.disk_usage`) | idem | idem |

La bande passante GPU n’est pas mesurée : si le nom du GPU correspond à une fiche de la table curée du site, la page complète VRAM/bande passante d’après cette fiche.

## Vie privée

Le rapport ne contient **ni nom d’utilisateur, ni nom de machine, ni numéro de série, ni liste de fichiers** : uniquement les champs du profil ci-dessus. Il est produit chez vous, pour vous ; c’est vous qui décidez de l’importer dans la page (tout reste ensuite dans votre navigateur).
