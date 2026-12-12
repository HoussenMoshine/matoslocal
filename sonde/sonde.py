#!/usr/bin/env python3
"""Sonde locale MatosLocal — lit VOTRE machine et produit un profil JSON.

Bibliothèque standard uniquement, aucune installation. Le rapport ne contient
ni nom d'utilisateur, ni nom de machine, ni numéro de série, ni liste de
fichiers : uniquement les champs du profil utilisés par la page
(cpu, RAM, GPU/VRAM si l'outil système les donne, espace libre, OS).

Usage :
  python3 sonde.py                      # affiche le JSON sur la sortie standard
  python3 sonde.py -o profil.json       # écrit profil.json (à glisser dans la page)
  python3 sonde.py --espace-libre-go 80 # force une valeur d'espace libre

Linux : /proc/cpuinfo, /proc/meminfo, nvidia-smi / rocm-smi / lspci si présents.
macOS : sysctl, system_profiler.   Windows : PowerShell (CIM), nvidia-smi si présent.
"""
import argparse
import json
import os
import platform
import re
import shutil
import subprocess
import sys

GIB = 1024 ** 3
SONDE_VERSION = "1.0"


def lancer(cmd, delai=15):
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=delai)
        return (res.stdout or "").strip()
    except Exception:
        return ""


def lire_cpu_linux():
    try:
        with open("/proc/cpuinfo", encoding="utf-8", errors="ignore") as f:
            for ligne in f:
                if ligne.lower().startswith("model name"):
                    return ligne.split(":", 1)[1].strip()
    except OSError:
        pass
    return ""


def lire_ram_linux():
    try:
        with open("/proc/meminfo", encoding="utf-8", errors="ignore") as f:
            for ligne in f:
                if ligne.startswith("MemTotal:"):
                    ko = int(ligne.split()[1])
                    return round(ko * 1024 / GIB)
    except (OSError, ValueError, IndexError):
        pass
    return None


def lire_gpu_linux():
    """Retourne (nom, vram_go_ou_None, source)."""
    if shutil.which("nvidia-smi"):
        out = lancer(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        if out:
            premiere = out.splitlines()[0]
            parties = [p.strip() for p in premiere.rsplit(",", 1)]
            if len(parties) == 2 and parties[0]:
                try:
                    return parties[0], round(float(parties[1]) / 1024), "nvidia-smi"
                except ValueError:
                    return parties[0], None, "nvidia-smi"
    if shutil.which("rocm-smi"):
        out = lancer(["rocm-smi", "--showmeminfo", "vram"], delai=20)
        for ligne in out.splitlines():
            m = re.search(r"GPU\[.\].*?Total Memory \(MiB\):\s*([\d.]+)", ligne)
            if m:
                nom = lancer(["rocm-smi", "--showproductname"], delai=20)
                return (nom or "AMD Radeon (ROCM)"), round(float(m.group(1)) / 1024), "rocm-smi"
    if shutil.which("lspci"):
        out = lancer(["lspci"])
        for ligne in out.splitlines():
            if re.search(r"(VGA|3D|Display)\b", ligne):
                m = re.search(r":\s*(?:\[[^\]]+\]\s*)?(.*?)(?:\s*\(rev.*)?$", ligne)
                nom = (m.group(1).strip() if m else ligne.strip()).replace(" Corporation", "").replace(" Advanced Micro Devices, Inc. [AMD/ATI]", "AMD")
                return nom, None, "lspci"
    return "", None, ""


def lire_macos():
    cpu = lancer(["sysctl", "-n", "machdep.cpu.brand_string"])
    if not cpu:
        cpu = lancer(["sysctl", "-n", "brand_string"]) or platform.processor()
    ram = None
    out = lancer(["sysctl", "-n", "hw.memsize"])
    if out:
        try:
            ram = round(int(out) / GIB)
        except ValueError:
            pass
    nom, vram, source = "", None, ""
    profil = lancer(["system_profiler", "SPDisplaysDataType"], delai=25)
    m = re.search(r"Chipset Model:\s*(.+)", profil)
    if m:
        nom = m.group(1).strip()
        source = "system_profiler"
    m = re.search(r"VRAM \(Total\):\s*([\d.,]+)\s*(MB|GB)", profil)
    if m:
        valeur = float(m.group(1).replace(",", "."))
        vram = round(valeur / 1024) if m.group(2) == "MB" else round(valeur)
    return cpu, ram, nom, vram, source


def lire_windows():
    cpu = platform.processor() or os.environ.get("PROCESSOR_IDENTIFIER", "")
    ram = None
    try:
        import ctypes

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        statut = MEMORYSTATUSEX()
        statut.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(statut)):
            ram = round(statut.ullTotalPhys / GIB)
    except Exception:
        pass
    nom, vram, source = "", None, ""
    if shutil.which("nvidia-smi"):
        out = lancer(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        if out:
            parties = [p.strip() for p in out.splitlines()[0].rsplit(",", 1)]
            if len(parties) == 2 and parties[0]:
                nom = parties[0]
                source = "nvidia-smi"
                try:
                    vram = round(float(parties[1]) / 1024)
                except ValueError:
                    pass
    if not nom and shutil.which("powershell"):
        out = lancer(["powershell", "-NoProfile", "-Command",
                      "Get-CimInstance Win32_VideoController | ForEach-Object { \"$($_.Name)|$($_.AdapterRAM)\" }"], delai=25)
        if out:
            premiere = out.splitlines()[0]
            if "|" in premiere:
                nom, ram_brute = premiere.split("|", 1)
                nom = nom.strip()
                source = "Win32_VideoController"
                try:
                    octets = int(ram_brute.strip())
                    # AdapterRAM est plafonné/tronqué au-delà de ~4 Go : ne lui faire confiance que si petit.
                    if 0 < octets < 4 * GIB:
                        vram = round(octets / GIB)
                except ValueError:
                    pass
    if not cpu and shutil.which("powershell"):
        cpu = lancer(["powershell", "-NoProfile", "-Command",
                      "(Get-CimInstance Win32_Processor | Select-Object -First 1).Name"], delai=25)
    return cpu, ram, nom, vram, source


def mode_depuis_gpu(nom, vram):
    if not nom:
        return "cpu-seul"
    if re.search(r"\bM[1-4]\s*(Pro|Max|Ultra)?\b", nom) and re.search(r"apple", nom, re.I):
        return "unifiee"
    return "gpu-dedie"


def sonder(espace_force=None):
    systeme = platform.system()
    profil = {
        "version": 1,
        "cpu_cores": os.cpu_count(),
        "cpu_modele": "",
        "ram_go": None,
        "gpu_nom": "",
        "gpu_vram_go": None,
        "gpu_bande_passante_go_s": None,
        "mode_memoire": "cpu-seul",
        "mode_memoire_resolu": "cpu-seul",
        "espace_libre_go": None,
        "contexte_vise": 4096,
        "os": systeme,
        "architecture": platform.machine(),
        "_sonde": {"outil": "MatosLocal sonde", "version": SONDE_VERSION, "sources": {}},
    }
    sources = profil["_sonde"]["sources"]

    if systeme == "Linux":
        profil["cpu_modele"] = lire_cpu_linux()
        profil["ram_go"] = lire_ram_linux()
        nom, vram, source = lire_gpu_linux()
        if nom:
            profil["gpu_nom"], profil["gpu_vram_go"] = nom, vram
            sources["gpu"] = source
        if profil["cpu_modele"]:
            sources["cpu"] = "/proc/cpuinfo"
        if profil["ram_go"]:
            sources["ram"] = "/proc/meminfo"
    elif systeme == "Darwin":
        cpu, ram, nom, vram, source = lire_macos()
        profil["cpu_modele"], profil["ram_go"] = cpu, ram
        profil["gpu_nom"], profil["gpu_vram_go"] = nom, vram
        if source:
            sources["gpu"] = source
    elif systeme == "Windows":
        cpu, ram, nom, vram, source = lire_windows()
        profil["cpu_modele"], profil["ram_go"] = cpu, ram
        profil["gpu_nom"], profil["gpu_vram_go"] = nom, vram
        if source:
            sources["gpu"] = source
    else:
        sources["os"] = "non reconnu (champs généraux seulement)"

    mode = mode_depuis_gpu(profil["gpu_nom"], profil["gpu_vram_go"])
    profil["mode_memoire"] = mode
    profil["mode_memoire_resolu"] = mode
    if mode == "unifiee":
        profil["gpu_vram_go"] = None  # la VRAM est la RAM elle-même

    if espace_force is not None:
        profil["espace_libre_go"] = espace_force
        sources["espace"] = "valeur forcée (--espace-libre-go)"
    else:
        try:
            libre = shutil.disk_usage(os.path.expanduser("~")).free
            profil["espace_libre_go"] = round(libre / 1e9, 1)
            sources["espace"] = "disque du dossier personnel (shutil.disk_usage)"
        except OSError:
            pass
    return profil


def main(argv=None):
    ap = argparse.ArgumentParser(description="Produire le profil matériel MatosLocal (JSON) pour la page web.")
    ap.add_argument("-o", "--sortie", help="fichier JSON de sortie (défaut : sortie standard)")
    ap.add_argument("--espace-libre-go", type=float, default=None, help="forcer l'espace disque libre en Go")
    args = ap.parse_args(argv)
    profil = sonder(espace_force=args.espace_libre_go)
    texte = json.dumps(profil, ensure_ascii=False, indent=2) + "\n"
    if args.sortie:
        with open(args.sortie, "w", encoding="utf-8") as f:
            f.write(texte)
        print(f"Profil écrit : {args.sortie}", file=sys.stderr)
    else:
        sys.stdout.write(texte)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
