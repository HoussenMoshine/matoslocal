/* MatosLocal — détection navigateur du matériel (documentation/03).
   Aucune donnée ne quitte le navigateur. La VRAM n'est jamais lue directement :
   le nom du GPU (WebGL) est rapproché de la table curée docs/donnees/gpu.json,
   puis tout reste corrigeable à la main dans l'interface. */
(function (global) {
  "use strict";

  function normaliserNomGpu(texte) {
    if (!texte) return "";
    var s = String(texte).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    // ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D…) : ne garder que le cœur du nom.
    var entreParentheses = s.match(/\(([^)]+)\)/);
    if (entreParentheses && /angle|direct3d|opengl|metal/.test(s)) {
      var partie = entreParentheses[1].split(",").pop();
      if (partie && partie.trim().length >= 4) s = partie;
    }
    s = s.replace(/[^a-z0-9]+/g, " ").trim();
    var motsArretes = ["angle", "inc", "corporation", "corp", "ltd", "technologies", "technology", "direct3d", "opengl", "metal"];
    return s.split(/\s+/).filter(function (w) { return w && motsArretes.indexOf(w) === -1; }).join(" ");
  }

  function tokens(texte) {
    return normaliserNomGpu(texte).split(/\s+/).filter(Boolean);
  }

  function scoreEntree(detecteNorm, entree) {
    if (!detecteNorm || !entree) return 0;
    var alias = [entree.nom_court].concat(entree.noms_alias || []);
    var meilleur = 0;
    alias.forEach(function (a) {
      var an = normaliserNomGpu(a);
      if (!an) return;
      if (an === detecteNorm) meilleur = Math.max(meilleur, 1000 + an.length);
      else if (detecteNorm.indexOf(an) !== -1) meilleur = Math.max(meilleur, 800 + an.length);
      else if (an.indexOf(detecteNorm) !== -1 && detecteNorm.length >= 6) meilleur = Math.max(meilleur, 600 + detecteNorm.length);
      else {
        var at = tokens(an);
        var dt = {};
        tokens(detecteNorm).forEach(function (t) { dt[t] = true; });
        var communs = at.filter(function (t) { return dt[t]; });
        var aliasAUnModele = at.some(function (t) { return /\d/.test(t); });
        var modeleCommun = communs.some(function (t) { return /\d/.test(t); });
        // Sans token de modèle commun (ex. « GeForce » seul face à une RTX), pas de correspondance :
        // mieux vaut avouer l'inconnu que d'attribuer la mauvaise VRAM.
        if (communs.length && (!aliasAUnModele || modeleCommun)) {
          var score = (communs.length / Math.max(at.length, 1)) * 400;
          if (modeleCommun) score += 200;
          meilleur = Math.max(meilleur, score);
        }
      }
    });
    return meilleur;
  }

  function correspondreGpu(nomDetecte, tableGpu) {
    var norm = normaliserNomGpu(nomDetecte);
    if (!norm || !tableGpu || !tableGpu.length) return { meilleure: null, candidates: [], ambigu: false };
    // Cas Apple Silicon générique parfois renvoyé par Safari : « Apple M1 » suffit à cibler le SoC.
    var chip = String(nomDetecte).match(/\bM[1-4]\s*(Pro|Max|Ultra)?\b/i);
    if (chip && /apple/i.test(String(nomDetecte))) {
      norm = normaliserNomGpu("Apple " + chip[0]);
    }
    var scores = tableGpu.map(function (g) {
      return { gpu: g, score: scoreEntree(norm, g) };
    }).filter(function (x) { return x.score > 0; });
    scores.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (b.gpu.prevalence || 0) - (a.gpu.prevalence || 0);
    });
    if (!scores.length) return { meilleure: null, candidates: [], ambigu: false };
    var candidates = scores.slice(0, 5).map(function (x) { return x.gpu; });
    var meilleure = scores[0].gpu;
    var ambigu = false;
    if (scores.length > 1) {
      var deux = scores[1];
      if (Math.abs(scores[0].score - deux.score) < 80 && (scores[0].gpu.vram_go !== deux.gpu.vram_go || !!scores[0].gpu.memoire_unifiee !== !!deux.gpu.memoire_unifiee)) {
        ambigu = true;
      }
    }
    return { meilleure: meilleure, candidates: candidates, ambigu: ambigu };
  }

  function profilParDefaut() {
    return {
      version: 1,
      cpu_cores: 4,
      cpu_modele: "",
      ram_go: 8,
      gpu_nom: "",
      gpu_vram_go: null,
      gpu_bande_passante_go_s: null,
      mode_memoire: "cpu-seul",
      mode_memoire_resolu: "cpu-seul",
      espace_libre_go: null,
      contexte_vise: 4096,
      os: "",
      architecture: "",
    };
  }

  function appliquerFicheGpu(profil, entree) {
    if (!entree || !profil) return profil;
    profil.gpu_nom = entree.nom_court;
    profil.gpu_vram_go = entree.memoire_unifiee ? null : entree.vram_go;
    profil.gpu_bande_passante_go_s = entree.bande_passante_go_s || null;
    profil.mode_memoire = entree.memoire_unifiee ? "unifiee" : "gpu-dedie";
    profil.mode_memoire_resolu = profil.mode_memoire;
    return profil;
  }

  var MODES = ["cpu-seul", "gpu-dedie", "unifiee"];

  function validerProfilImporte(donnees) {
    if (!donnees || typeof donnees !== "object") throw new Error("Profil illisible (JSON attendu).");
    var p = profilParDefaut();
    function num(cle, min, max) {
      var v = parseFloat(donnees[cle]);
      if (isFinite(v) && v >= min && v <= max) p[cle] = v;
    }
    function txt(cle) {
      if (typeof donnees[cle] === "string") p[cle] = donnees[cle].trim().slice(0, 120);
    }
    num("cpu_cores", 1, 256);
    num("ram_go", 1, 2048);
    num("gpu_vram_go", 0, 512);
    num("gpu_bande_passante_go_s", 1, 10000);
    num("espace_libre_go", 0.1, 100000);
    num("contexte_vise", 256, 4000000);
    txt("cpu_modele"); txt("gpu_nom"); txt("os"); txt("architecture");
    // Mode : accepter les libellés de la sonde comme ceux de l'interface.
    var modeBrut = String(donnees.mode_memoire || donnees.mode_memoire_resolu || "").toLowerCase();
    if (MODES.indexOf(modeBrut) !== -1) { p.mode_memoire = modeBrut; p.mode_memoire_resolu = modeBrut; }
    if (donnees.mode_cpu_seul === true) { p.mode_memoire = "cpu-seul"; p.mode_memoire_resolu = "cpu-seul"; }
    return p;
  }

  /* ---- Lecture navigateur (silencieuse, sans envoi) ---- */

  function lireNomGpuWebGL() {
    try {
      var canvas = document.createElement("canvas");
      var gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) return "";
      var ext = gl.getExtension("WEBGL_debug_renderer_info");
      var cle = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      var nom = gl.getParameter(cle);
      return typeof nom === "string" ? nom : "";
    } catch (e) {
      return "";
    }
  }

  function analyserUserAgent(ua) {
    var os = "";
    var arch = "";
    if (/Windows NT/i.test(ua)) os = "Windows";
    else if (/Android/i.test(ua)) os = "Android";
    else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
    else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
    else if (/Linux/i.test(ua)) os = "Linux";
    if (/arm64|aarch64/i.test(ua)) arch = "arm64";
    else if (/x86_64|x64|Win64|Intel Mac OS/i.test(ua)) arch = "x86_64";
    else if (/i686|i386/i.test(ua)) arch = "x86";
    return { os: os, architecture: arch };
  }

  function detecterNavigateur() {
    var out = { profil: {}, infos: {} };
    if (typeof navigator === "undefined") return Promise.resolve(out);
    if (navigator.hardwareConcurrency) out.profil.cpu_cores = navigator.hardwareConcurrency;
    if (typeof navigator.deviceMemory === "number" && navigator.deviceMemory > 0) {
      out.profil.ram_go = navigator.deviceMemory; // Chrome/Edge : ordre de grandeur arrondi
      out.infos.ram_approNature = true;
    }
    out.infos.gpu_brut = lireNomGpuWebGL();
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      return Promise.race([
        navigator.userAgentData.getHighEntropyValues(["platform", "architecture", "bitness", "model"]),
        new Promise(function (res) { setTimeout(function () { res(null); }, 1200); }),
      ]).then(function (vals) {
        if (vals) {
          out.profil.os = vals.platform || "";
          out.profil.architecture = vals.architecture || "";
        } else {
          var ua = analyserUserAgent(navigator.userAgent || "");
          out.profil.os = ua.os; out.profil.architecture = ua.architecture;
        }
        return out;
      }).catch(function () {
        var ua = analyserUserAgent(navigator.userAgent || "");
        out.profil.os = ua.os; out.profil.architecture = ua.architecture;
        return out;
      });
    }
    var ua2 = analyserUserAgent(navigator.userAgent || "");
    out.profil.os = ua2.os;
    out.profil.architecture = ua2.architecture;
    return Promise.resolve(out);
  }

  var api = {
    normaliserNomGpu: normaliserNomGpu,
    correspondreGpu: correspondreGpu,
    profilParDefaut: profilParDefaut,
    appliquerFicheGpu: appliquerFicheGpu,
    validerProfilImporte: validerProfilImporte,
    analyserUserAgent: analyserUserAgent,
    detecterNavigateur: detecterNavigateur,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MatosDetection = api;
})(typeof window !== "undefined" ? window : globalThis);
