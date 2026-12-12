/* MatosLocal — moteur de compatibilité (calcul 100 % côté visiteur).
   Pur et testable sous Node comme dans le navigateur : aucun DOM ici.
   Règles : documentation/06-moteur-de-compatibilite.md
   - besoin = poids (taille mesurée si disponible) + activation/KV + runtime
   - budget = VRAM utile (92 %) ou RAM disponible (RAM - réserve OS)
   - verdicts en langage clair, vitesses en fourchettes pour les LLM. */
(function (global) {
  "use strict";

  var GO = 1e9;
  var SCORES = { "tourne-bien": 4, "tourne": 3, "limite": 2, "disque-insuffisant": 1.5, "ne-tourne-pas": 1 };
  var LIBELLES = {
    "tourne-bien": "Tourne bien",
    "tourne": "Tourne",
    "limite": "Limite",
    "disque-insuffisant": "Disque insuffisant",
    "ne-tourne-pas": "Ne tourne pas",
  };
  var CATEGORIES_LLM = ["texte", "vision"];

  function nombre(valeur, defaut) {
    var n = parseFloat(valeur);
    return isFinite(n) && n > 0 ? n : defaut;
  }

  function reserveOsGo(ramGo) {
    if (ramGo >= 32) return Math.min(6, ramGo * 0.12);
    if (ramGo >= 16) return 2.5;
    return 1.8;
  }

  function ramDisponibleGo(profil) {
    var ram = nombre(profil && profil.ram_go, 8);
    return Math.max(0.5, ram - reserveOsGo(ram));
  }

  function modeResolu(profil) {
    if (profil && profil.mode_memoire && profil.mode_memoire !== "auto") return profil.mode_memoire;
    if (profil && profil.mode_memoire_resolu) return profil.mode_memoire_resolu;
    if (profil && profil.gpu_bande_passante_go_s) return "gpu-dedie";
    if (profil && profil.gpu_vram_go) return "gpu-dedie";
    return "cpu-seul";
  }

  function budgetMemoireGo(profil) {
    var mode = modeResolu(profil);
    if (mode === "gpu-dedie") {
      var vram = nombre(profil.gpu_vram_go, 0);
      if (vram > 0) return { budget: vram * 0.92, mode: mode, source: "VRAM" };
    }
    return { budget: ramDisponibleGo(profil), mode: mode, source: mode === "unifiee" ? "mémoire unifiée" : "RAM" };
  }

  function parametresEstimes(modele, fichier) {
    var totaux = nombre(modele && modele.parametres_totaux, null);
    var actifs = nombre(modele && modele.parametres_actifs, totaux);
    if (totaux) return { totaux: totaux, actifs: actifs || totaux };
    // Dernier recours : déduire des paramètres de la taille et de la quantification.
    if (fichier && fichier.taille_octets && fichier.bits_effectifs) {
      var est = (fichier.taille_octets / GO) * 8 / fichier.bits_effectifs * 0.95;
      return { totaux: est, actifs: est };
    }
    return { totaux: null, actifs: null };
  }

  function cacheKvGo(modele, fichier, contexteVise) {
    if (!modele || CATEGORIES_LLM.indexOf(modele.categorie) === -1) return { kv: 0, contexte: 0 };
    var demande = nombre(contexteVise, 4096);
    var max = nombre(modele.contexte_max, Infinity);
    var contexte = Math.max(1024, Math.min(demande, max));
    var params = parametresEstimes(modele, fichier).totaux;
    if (!params) return { kv: 0.3, contexte: contexte };
    // Ordre de grandeur : ~0,008 Go par tranche de 1k tokens et par milliard de paramètres
    // (8B : ~0,26 Go à 4k, ~2,1 Go à 32k) — prudent, volontairement affiché comme estimé.
    return { kv: (contexte / 1000) * params * 0.008, contexte: contexte };
  }

  function activationGo(categorie, memoireGo, kv) {
    switch (categorie) {
      case "texte": case "vision": return kv;
      case "embeddings": return Math.max(0.15, memoireGo * 0.1);
      case "image": case "3d": return Math.max(0.6, memoireGo * 0.12);
      case "video": return Math.max(1.5, memoireGo * 0.4); // latents de plusieurs frames : poste coûteux
      case "musique": return Math.max(0.4, memoireGo * 0.15);
      case "parole": return Math.max(0.2, memoireGo * 0.1);
      default: return memoireGo * 0.1;
    }
  }

  function runtimeGo(categorie) {
    switch (categorie) {
      case "texte": case "vision": return 0.8;
      case "embeddings": return 0.3;
      case "image": case "3d": return 0.8;
      case "video": return 1.2;
      case "musique": return 0.6;
      case "parole": return 0.4;
      default: return 0.5;
    }
  }

  function bandePassanteRamGoS(profil) {
    var cores = nombre(profil && profil.cpu_cores, 4);
    return Math.min(38, 6 + cores * 1.6);
  }

  function estimerVitesseLLM(modele, fichier, profil, mode, offloadPartiel) {
    var params = parametresEstimes(modele, fichier);
    if (!params.actifs) return null;
    var bits = nombre(fichier && fichier.bits_effectifs, 4.5);
    var octetsParToken = (params.actifs * bits) / 8; // Go relus par token produit
    if (octetsParToken <= 0) return null;
    var bande;
    if (mode === "cpu-seul") {
      bande = bandePassanteRamGoS(profil);
    } else {
      bande = nombre(profil.gpu_bande_passante_go_s, 0) || (mode === "unifiee" ? 100 : 200);
    }
    if (offloadPartiel) bande = bande * 0.4 + bandePassanteRamGoS(profil) * 0.2;
    var centre = bande / octetsParToken;
    function arrondi(x) { return x < 10 ? Math.round(x * 10) / 10 : Math.round(x); }
    return { min: arrondi(centre * 0.45), max: arrondi(centre * 0.95), centre: centre };
  }

  function degrader(verdict, cibleMax) {
    return SCORES[verdict] > SCORES[cibleMax] ? cibleMax : verdict;
  }

  function analyserVariante(modele, fichier, profil) {
    profil = profil || {};
    var cat = modele.categorie || "autre";
    var tailleGo = (fichier.taille_octets || 0) / GO;
    var memoireGo = ((fichier.memoire_octets_estimee || fichier.taille_octets || 0)) / GO;
    var infosBudget = budgetMemoireGo(profil);
    var budget = infosBudget.budget;
    var mode = infosBudget.mode;
    var kvInfos = cacheKvGo(modele, fichier, profil.contexte_vise);
    var activation = activationGo(cat, memoireGo, kvInfos.kv);
    var runtime = runtimeGo(cat);
    var besoin = memoireGo + activation + runtime;
    var raisons = [];
    var verdict;
    var offloadPartiel = false;

    var gpuFaible = mode === "gpu-dedie" && nombre(profil.gpu_bande_passante_go_s, 999) < 120;

    if (besoin <= budget) {
      verdict = besoin <= budget * 0.8 ? "tourne-bien" : "tourne";
    } else {
      var ramDispo = ramDisponibleGo(profil);
      var margeOffload = CATEGORIES_LLM.indexOf(cat) !== -1 ? ramDispo : ramDispo * 0.6;
      if (mode === "gpu-dedie" && besoin <= budget + margeOffload) {
        verdict = "limite";
        offloadPartiel = true;
        raisons.push("Offload partiel : une partie reste en RAM système, génération plus lente.");
      } else {
        verdict = "ne-tourne-pas";
        raisons.push("Besoin mémoire estimé supérieur au budget disponible.");
      }
    }

    var verdictMemoire = verdict; // avant dégradations vitesse/plafonds (diagnostic)

    // Vitesse (LLM) : une mémoire suffisante ne garantit pas un usage confortable.
    var vitesse = null;
    if (CATEGORIES_LLM.indexOf(cat) !== -1 && nombre(fichier.bits_effectifs, 99) <= 3.0 && verdict !== "ne-tourne-pas") {
      raisons.push("Quantification très serrée : qualité nettement dégradée, dernier recours.");
    }
    if (CATEGORIES_LLM.indexOf(cat) !== -1) {
      vitesse = estimerVitesseLLM(modele, fichier, profil, mode, offloadPartiel);
      if (vitesse) {
        if (vitesse.max < 4) verdict = degrader(verdict, "limite");
        else if (vitesse.max < 8) verdict = degrader(verdict, "tourne");
        if (mode === "cpu-seul" && kvInfos.contexte >= 32768 && verdict !== "ne-tourne-pas") {
          raisons.push("Contexte long en CPU seul : la première réponse (prefill) peut être très lente.");
        }
      }
    }

    // CPU seul / iGPU faible : image, vidéo, 3D restent possibles mais lents.
    if ((mode === "cpu-seul" || gpuFaible) && ["image", "video", "3d"].indexOf(cat) !== -1 && verdict !== "ne-tourne-pas") {
      verdict = degrader(verdict, "limite");
      raisons.push(mode === "cpu-seul" ? "Inférence CPU : génération lente, à réserver aux tests." : "GPU intégré peu adapté : génération lente.");
    }

    // Disque : orthogonal à la mémoire.
    var disqueLibre = profil.espace_libre_go;
    var disqueOk = true;
    if (disqueLibre !== null && disqueLibre !== undefined && disqueLibre !== "" && isFinite(parseFloat(disqueLibre))) {
      disqueOk = tailleGo <= parseFloat(disqueLibre);
      if (!disqueOk) raisons.push("Le fichier dépasse l'espace libre indiqué.");
    }

    var verdictFinal = verdict;
    if (!disqueOk && verdict !== "ne-tourne-pas") verdictFinal = "disque-insuffisant";

    var rapidite = rapiditeTexte(cat, profil, mode, offloadPartiel, vitesse);

    return {
      fichier: fichier,
      verdict: verdictFinal,
      verdictMemoire: verdictMemoire,
      score: SCORES[verdictFinal],
      besoinGo: besoin,
      budgetGo: budget,
      mode: mode,
      sourceBudget: infosBudget.source,
      tailleGo: tailleGo,
      memoireGo: memoireGo,
      cacheKvGo: kvInfos.kv,
      contexteEffectif: kvInfos.contexte,
      activationGo: activation,
      runtimeGo: runtime,
      vitesse: vitesse,
      rapidite: rapidite,
      disqueOk: disqueOk,
      offloadPartiel: offloadPartiel,
      raisons: raisons,
    };
  }

  function rapiditeTexte(cat, profil, mode, offloadPartiel, vitesse) {
    if (CATEGORIES_LLM.indexOf(cat) !== -1) {
      if (!vitesse) return "Vitesse non estimable (paramètres inconnus)";
      return "~" + vitesse.min + "–" + vitesse.max + " tok/s estimés";
    }
    if (offloadPartiel) return "Lente (offload partiel)";
    if (mode === "unifiee") return "Correcte (mémoire unifiée)";
    if (mode === "gpu-dedie") {
      var bw = nombre(profil.gpu_bande_passante_go_s, 0);
      return bw >= 400 ? "Rapide (GPU dédié)" : "Correcte (GPU dédié)";
    }
    if (cat === "parole" || cat === "embeddings") return "Correcte à lente (CPU seul)";
    return "Lente (CPU seul)";
  }

  function analyserModele(modele, profil) {
    if (!modele || !modele.fichiers || !modele.fichiers.length) return null;
    var analyses = modele.fichiers.map(function (f) { return analyserVariante(modele, f, profil); });
    function qualite(a) { return nombre(a.fichier.bits_effectifs, a.fichier.format === "Safetensors" ? 16 : 4.5); }
    // Doc 06 : la quantification affichée est la MEILLEURE qui tient.
    // "Tourne bien" et "Tourne" forment le même palier acceptable : on y choisit
    // la meilleure qualité, pas seulement la plus grosse marge mémoire.
    function palier(a) { return a.score >= 3 ? 3 : a.score; }
    var ordonnees = analyses.slice().sort(function (a, b) {
      if (palier(b) !== palier(a)) return palier(b) - palier(a);
      if (qualite(b) !== qualite(a)) return qualite(b) - qualite(a);
      if (b.score !== a.score) return b.score - a.score;
      return a.tailleGo - b.tailleGo;
    });
    var choix;
    if (ordonnees[0].score >= 2) {
      choix = ordonnees[0]; // meilleure qualité qui tient (ou le moins mauvais "limite")
    } else {
      // Rien ne tient : montrer la variante la plus proche du budget.
      choix = analyses.slice().sort(function (a, b) {
        if (a.besoinGo !== b.besoinGo) return a.besoinGo - b.besoinGo;
        return qualite(b) - qualite(a);
      })[0];
    }
    return { modele: modele, choix: choix, analyses: analyses };
  }

  function analyserCatalogue(modeles, profil) {
    var out = [];
    (modeles || []).forEach(function (m) {
      var r = analyserModele(m, profil);
      if (r) out.push(r);
    });
    return out;
  }

  var api = {
    SCORES: SCORES,
    LIBELLES: LIBELLES,
    ramDisponibleGo: ramDisponibleGo,
    reserveOsGo: reserveOsGo,
    modeResolu: modeResolu,
    budgetMemoireGo: budgetMemoireGo,
    cacheKvGo: cacheKvGo,
    bandePassanteRamGoS: bandePassanteRamGoS,
    analyserVariante: analyserVariante,
    analyserModele: analyserModele,
    analyserCatalogue: analyserCatalogue,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MatosCompat = api;
})(typeof window !== "undefined" ? window : globalThis);
