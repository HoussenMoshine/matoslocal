/* MatosLocal — interface : détection, correction du profil, affichage des verdicts.
   Tout est calculé localement ; le profil peut rester dans ce navigateur
   (localStorage) ou être exporté/importé (format de la sonde locale). */
(function () {
  "use strict";

  var Det = window.MatosDetection;
  var Compat = window.MatosCompat;

  var CATEGORIES = {
    "tous": "Tous",
    "texte": "Texte / LLM",
    "vision": "Vision",
    "embeddings": "Embeddings",
    "image": "Image",
    "video": "Vidéo",
    "parole": "Parole (audio)",
    "musique": "Musique & son",
    "3d": "3D",
  };
  var ORDRE_CATEGORIES = ["texte", "vision", "embeddings", "image", "video", "musique", "parole", "3d"];
  var CLE_STOCKAGE = "matoslocal.profil.v1";

  var etat = {
    profil: Det.profilParDefaut(),
    confiance: {}, // champ -> texte d'origine
    gpuTable: [],
    modeles: [],
    meta: null,
    selectionGpu: "auto", // auto | cpu-seul | unifiee | libre | nom_court de la fiche
    filtreCat: "tous",
    limiteAffichage: 120,
    alternativesGpu: [],
    gpuBrut: "",
  };

  function $(id) { return document.getElementById(id); }
  function echapper(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function formatGo(go) {
    if (!isFinite(go)) return "—";
    if (go < 0.1) return Math.round(go * 1000) + " Mo"; // décimal : le catalogue est en octets SI
    return go.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " Go";
  }
  function formatParams(modele) {
    var t = modele.parametres_totaux;
    if (!t) return "";
    var txt = (t < 1 ? String(Math.round(t * 1000)) + " M" : t.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + "B");
    if (modele.parametres_actifs && modele.parametres_actifs !== t) {
      txt += " dont " + modele.parametres_actifs.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + "B actifs";
    }
    return txt;
  }
  function messageProfil(texte) { $("message-profil").textContent = texte || ""; }

  /* ---------- Mode résolu ---------- */
  function resoudreProfil() {
    var choixMode = $("mode-select").value; // auto | explicite
    var resolu;
    if (choixMode !== "auto") resolu = choixMode;
    else if (etat.selectionGpu === "cpu-seul") resolu = "cpu-seul";
    else if (etat.selectionGpu === "unifiee") resolu = "unifiee";
    else if (etat.selectionGpu === "libre" || etat.selectionGpu !== "auto") resolu = "gpu-dedie";
    else resolu = etat.profil.mode_memoire_resolu || "cpu-seul";
    etat.profil.mode_memoire = choixMode;
    etat.profil.mode_memoire_resolu = resolu;
    return resolu;
  }

  /* ---------- Formulaire <-> profil ---------- */
  function remplirSelectGpu() {
    var sel = $("gpu-select");
    sel.innerHTML = "";
    function option(valeur, libelle) {
      var o = document.createElement("option");
      o.value = valeur; o.textContent = libelle; sel.appendChild(o); return o;
    }
    option("auto", "Détection automatique / à choisir");
    option("cpu-seul", "CPU seul (pas de GPU dédié)");
    option("unifiee", "Mémoire unifiée (VRAM = RAM)");
    option("libre", "Autre GPU — saisir la VRAM ci-dessous");
    ["NVIDIA", "AMD", "Intel", "Apple"].forEach(function (marque) {
      var fiches = etat.gpuTable.filter(function (g) { return g.marque === marque; });
      if (!fiches.length) return;
      var grp = document.createElement("optgroup");
      grp.label = marque;
      fiches.forEach(function (g) {
        var o = document.createElement("option");
        o.value = g.nom_court;
        o.textContent = g.memoire_unifiee ? g.nom_court + " — mémoire unifiée" : g.nom_court + " — " + g.vram_go + " Go";
        grp.appendChild(o);
      });
      sel.appendChild(grp);
    });
    sel.value = etat.selectionGpu;
  }

  function synchroniserFormulaire() {
    var p = etat.profil;
    $("ram-select").value = String(p.ram_go);
    if ($("ram-select").value !== String(p.ram_go)) $("ram-select").value = "8";
    $("cores-input").value = p.cpu_cores || "";
    $("cpu-modele-input").value = p.cpu_modele || "";
    $("espace-input").value = p.espace_libre_go == null ? "" : p.espace_libre_go;
    $("contexte-select").value = String(p.contexte_vise || 4096);
    $("vram-input").value = p.gpu_vram_go == null ? "" : p.gpu_vram_go;
    $("bande-input").value = p.gpu_bande_passante_go_s || "";
    $("gpu-select").value = etat.selectionGpu;
    $("vram-input").disabled = etat.selectionGpu === "unifiee";
  }

  function rendreResumeEtConfiance() {
    var p = etat.profil;
    var morceaux = [];
    if (p.cpu_cores) morceaux.push(p.cpu_cores + " cœurs logiques");
    if (p.cpu_modele) morceaux.push(echapper(p.cpu_modele));
    morceaux.push("~" + p.ram_go + " Go de RAM");
    resoudreProfil();
    if (p.mode_memoire_resolu === "cpu-seul") morceaux.push("CPU seul (aucun GPU dédié retenu)");
    else if (p.mode_memoire_resolu === "unifiee") morceaux.push((p.gpu_nom || "mémoire unifiée") + " (mémoire unifiée = RAM)");
    else morceaux.push((p.gpu_nom || "GPU") + (p.gpu_vram_go ? " (" + p.gpu_vram_go + " Go d'après la fiche ou votre saisie)" : ""));
    if (p.espace_libre_go) morceaux.push(p.espace_libre_go + " Go libres annoncés");
    if (p.os) morceaux.push(p.os + (p.architecture ? " " + p.architecture : ""));
    $("resume-detection").textContent = "Profil retenu : " + morceaux.join(" · ") + ". Corrigez ci-dessous si besoin — la liste se recalcule aussitôt.";

    var ul = $("confiance-liste");
    ul.innerHTML = "";
    Object.keys(etat.confiance).forEach(function (champ) {
      var li = document.createElement("li");
      li.innerHTML = "<b>" + echapper(champ) + "</b> : " + echapper(etat.confiance[champ]);
      ul.appendChild(li);
    });
    if (etat.gpuBrut && !etat.confiance["GPU"]) {
      var li2 = document.createElement("li");
      if (/swiftshader|llvmpipe|virtual|software/i.test(etat.gpuBrut)) {
        li2.innerHTML = "<b>GPU</b> : rendu logiciel détecté (SwiftShader) — aucun GPU matériel n’est visible par ce navigateur, choisissez « CPU seul » ou votre fiche ci-dessous.";
      } else {
        li2.innerHTML = "<b>GPU détecté (non reconnu)</b> : " + echapper(etat.gpuBrut) + " — choisissez la fiche équivalente ci-dessous.";
      }
      ul.appendChild(li2);
    }
    var alt = $("gpu-alternatives");
    if (etat.alternativesGpu.length > 1) {
      alt.hidden = false;
      alt.innerHTML = "Plusieurs variantes possibles pour ce nom — la plus fréquente est présélectionnée, cliquez pour changer&nbsp;: ";
      etat.alternativesGpu.forEach(function (g) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = g.nom_court + (g.vram_go ? " (" + g.vram_go + " Go)" : "");
        b.addEventListener("click", function () { choisirFicheGpu(g, true); });
        alt.appendChild(b);
      });
    } else {
      alt.hidden = true; alt.innerHTML = "";
    }
  }

  function choisirFicheGpu(entree, manuel) {
    if (!entree) return;
    Det.appliquerFicheGpu(etat.profil, entree);
    etat.selectionGpu = entree.nom_court;
    etat.alternativesGpu = manuel ? [] : etat.alternativesGpu;
    etat.confiance["GPU"] = manuel ? "fiche choisie à la main" : (entree.nom_court.indexOf("iGPU") !== -1 ? "nom détecté, VRAM partagée estimée — à confirmer" : "nom détecté via WebGL, VRAM d'après la fiche");
    synchroniserFormulaire();
    rendreResumeEtConfiance();
    recalculer();
  }

  /* ---------- Détection initiale ---------- */
  function appliquerDetection(detection) {
    var p = detection.profil;
    var cfg = etat.confiance;
    if (p.cpu_cores) { etat.profil.cpu_cores = p.cpu_cores; }
    if (p.ram_go) {
      etat.profil.ram_go = p.ram_go;
      cfg["RAM"] = "ordre de grandeur détecté (Chrome/Edge, approximatif) — corrigeable";
    }
    if (p.os) etat.profil.os = p.os;
    if (p.architecture) etat.profil.architecture = p.architecture;
    etat.gpuBrut = detection.infos && detection.infos.gpu_brut ? detection.infos.gpu_brut : "";
    if (etat.gpuBrut) {
      var correspondance = Det.correspondreGpu(etat.gpuBrut, etat.gpuTable);
      if (correspondance.meilleure) {
        etat.alternativesGpu = correspondance.ambigu ? correspondance.candidates : [correspondance.meilleure];
        Det.appliquerFicheGpu(etat.profil, correspondance.meilleure);
        etat.selectionGpu = correspondance.meilleure.nom_court;
        cfg["GPU"] = correspondance.ambigu
          ? "nom détecté, variante ambiguë — à confirmer (boutons ci-dessous)"
          : (correspondance.meilleure.nom_court.indexOf("iGPU") !== -1 ? "GPU intégré détecté, VRAM partagée estimée — à confirmer" : "nom détecté via WebGL, VRAM d'après la fiche");
      }
    }
    if (!cfg["RAM"]) cfg["RAM"] = "non lisible par ce navigateur (8 Go par défaut) — ajustez le curseur";
    if (!cfg["CPU"]) cfg["CPU"] = etat.profil.cpu_cores ? (etat.profil.cpu_cores + " cœurs détectés, modèle inconnu") : "valeur par défaut";
    if (!cfg["Disque"]) cfg["Disque"] = "inconnu (le navigateur ne voit que son propre quota) — saisissez l'espace libre si vous le connaissez";
  }

  function chargerProfilStockeOuDetecte() {
    // 1) Lien partagé (#profil=...) 2) profil local 3) détection navigateur.
    if (location.hash && location.hash.indexOf("profil=") === 0) {
      try {
        var brut = decodeURIComponent(escape(atob(location.hash.slice("profil=".length))));
        etat.profil = Det.validerProfilImporte(JSON.parse(brut));
        etat.confiance = { "Profil": "chargé depuis le lien partagé" };
        apresChargementProfil();
        return;
      } catch (e) { /* on retombe sur la détection */ }
    }
    try {
      var stocke = localStorage.getItem(CLE_STOCKAGE);
      if (stocke) {
        var data = JSON.parse(stocke);
        etat.profil = Det.validerProfilImporte(data.profil || data);
        etat.selectionGpu = data.selectionGpu || "auto";
        etat.confiance = { "Profil": "repris de ce navigateur (localStorage) — modifiable ci-dessous" };
        apresChargementProfil();
        return;
      }
    } catch (e) { /* stockage indisponible : détection */ }
    Det.detecterNavigateur().then(function (detection) {
      appliquerDetection(detection);
      apresChargementProfil();
    });
  }

  function apresChargementProfil() {
    synchroniserFormulaire();
    rendreResumeEtConfiance();
    recalculer();
  }

  function sauvegarder() {
    try {
      localStorage.setItem(CLE_STOCKAGE, JSON.stringify({ profil: etat.profil, selectionGpu: etat.selectionGpu }));
    } catch (e) { /* navigation privée : on continue sans persistance */ }
  }

  /* ---------- Résultats ---------- */
  function qualite(analyse) {
    return parseFloat(analyse.choix.fichier.bits_effectifs) || (analyse.choix.fichier.format === "Safetensors" ? 16 : 4.5);
  }

  function carteHtml(resultat) {
    var m = resultat.modele;
    var c = resultat.choix;
    var f = c.fichier;
    var supp = (m.fichiers_supplementaires || []).reduce(function (s, x) { return s + (x.taille_octets || 0); }, 0);
    var params = formatParams(m);
    var badges = "";
    badges += '<span class="pastille cat">' + echapper(CATEGORIES[m.categorie] || m.categorie) + "</span>";
    (m.capacites || []).forEach(function (cap) {
      badges += '<span class="pastille">' + echapper(cap) + "</span>";
    });
    if (f.taille_estimee) badges += '<span class="pastille estimee">taille estimée</span>';
    if (m._hfDirect) badges += '<span class="pastille estimee">HF en direct</span>';
    if (m.contexte_max && Compat) badges += '<span class="pastille">contexte max ' + Math.round(m.contexte_max / 1000) + "k</span>";

    var raison = c.raisons && c.raisons.length ? c.raisons[0] : "";
    var kvTxt = "";
    if (c.cacheKvGo > 0) kvTxt = " dont cache KV ~" + formatGo(c.cacheKvGo) + " (contexte " + Math.round(c.contexteEffectif / 1000) + "k)";
    var disqueTxt = formatGo(c.tailleGo) + " à télécharger";
    if (etat.profil.espace_libre_go) disqueTxt += " · libre annoncé : " + etat.profil.espace_libre_go + " Go";

    var install = "";
    if (m.install && m.install.commande) {
      install = '<div class="install"><code>' + echapper(m.install.commande) + '</code>' +
        '<button type="button" data-copier="' + echapper(m.install.commande) + '">Copier</button></div>';
    }
    var liens = "";
    if (m.lien_hf) liens += '<a href="' + echapper(m.lien_hf) + '" target="_blank" rel="noopener">Page du modèle (Hugging Face)</a>';
    if (f.url && f.url !== m.lien_hf) {
      var libelleFichier = /\/resolve\//.test(f.url) ? "Fichier " + echapper(f.quantification || f.format) : "Dépôt des fichiers";
      liens += '<a href="' + echapper(f.url) + '" target="_blank" rel="noopener">' + libelleFichier + "</a>";
    }

    var variantes = resultat.analyses.slice().sort(function (a, b) { return a.tailleGo - b.tailleGo; });
    var lignes = variantes.map(function (a) {
      var marque = a.fichier === f ? " ← recommandée" : "";
      return "<tr><td>" + echapper(a.fichier.quantification || a.fichier.format) + " (" + echapper(a.fichier.format) + ")</td>" +
        "<td>" + formatGo(a.tailleGo) + (a.fichier.taille_estimee ? " *" : "") + "</td>" +
        "<td>" + formatGo(a.besoinGo) + "</td>" +
        "<td>" + echapper(Compat.LIBELLES[a.verdict] || a.verdict) + marque + "</td></tr>";
    }).join("");

    return '<article class="carte v-' + echapper(c.verdict) + '">' +
      "<h3>" + echapper(m.nom) + "</h3>" +
      '<p class="meta">' + echapper(m.auteur) + (m.famille ? " · " + echapper(m.famille) : "") +
      (params ? " · " + echapper(params) : "") + " · licence " + echapper(m.licence || "non précisée") + "</p>" +
      '<div class="badges">' + badges + "</div>" +
      '<p class="verdict"><span class="led" aria-hidden="true"></span>' + echapper(Compat.LIBELLES[c.verdict] || c.verdict) + "</p>" +
      (raison ? '<p class="raison">' + echapper(raison) + "</p>" : "") +
      '<dl class="grille-carte">' +
      "<dt>Fichier recommandé</dt><dd>" + echapper(f.quantification || f.format) + " — " + disqueTxt + "</dd>" +
      "<dt>Mémoire estimée</dt><dd>~" + formatGo(c.besoinGo) + kvTxt + " (budget " + echapper(c.sourceBudget) + " ~" + formatGo(c.budgetGo) + ")</dd>" +
      "<dt>Vitesse</dt><dd>" + echapper(c.rapidite) + "</dd>" +
      "<dt>Runtime</dt><dd>" + echapper((m.runtime || []).join(", ") || "—") + "</dd>" +
      "</dl>" +
      install +
      (liens ? '<div class="credits-liens">' + liens + "</div>" : "") +
      (variantes.length > 1 ?
        "<details><summary>Variantes (" + variantes.length + ")</summary>" +
        "<table><thead><tr><th>Quantification</th><th>Taille</th><th>Mémoire est.</th><th>Verdict</th></tr></thead><tbody>" + lignes + "</tbody></table>" +
        (supp ? "<p>* dont fichiers requis supplémentaires (ex. projecteur vision) : " + formatGo(supp / 1e9) + ". Tailles marquées * = estimées depuis les paramètres.</p>" : "<p>* = taille estimée depuis les paramètres.</p>") +
        "</details>" : "") +
      "</article>";
  }

  /* ---------- Recherche Hugging Face en direct (filet pour les modèles hors catalogue) ---------- */
  var TAGS_HF = {
    "text-generation": "texte", "image-text-to-text": "vision",
    "feature-extraction": "embeddings", "sentence-similarity": "embeddings",
    "text-to-image": "image", "image-to-image": "image",
    "text-to-video": "video", "image-to-video": "video",
    "automatic-speech-recognition": "parole", "text-to-speech": "parole",
    "text-to-audio": "musique", "audio-to-audio": "parole",
    "text-to-3d": "3d", "image-to-3d": "3d",
  };
  var cacheHF = new Map();
  var minuteurHF = null;
  var controleurHF = null;

  function parametresDepuisNomHF(nom) {
    var m = String(nom).match(/(\d+(?:[.,]\d+)?)\s*B(?:\s*[-–—]\s*A?\s*(\d+(?:[.,]\d+)?)\s*B)?/i);
    if (m) {
      var totaux = parseFloat(m[1].replace(",", "."));
      return { totaux: totaux, actifs: m[2] ? parseFloat(m[2].replace(",", ".")) : totaux };
    }
    var m2 = String(nom).match(/(\d+(?:[.,]\d+)?)\s*M(?:\b|-|$)/i);
    if (m2) {
      var enMilliards = parseFloat(m2[1].replace(",", ".")) / 1000;
      return { totaux: enMilliards, actifs: enMilliards };
    }
    return { totaux: null, actifs: null };
  }

  function fichiersEstimesHF(categorie, params, repoId) {
    if (!params) return [];
    var url = "https://huggingface.co/" + repoId;
    function fichier(nom, format, quant, bits, taille) {
      return {
        nom: nom, format: format, quantification: quant, bits_effectifs: bits,
        taille_octets: Math.round(taille), memoire_octets_estimee: Math.round(taille),
        taille_estimee: true, depot: repoId, url: url,
      };
    }
    if (categorie === "texte" || categorie === "vision") {
      return [["Q8_0", 8.5], ["Q5_K_M", 5.7], ["Q4_K_M", 4.8], ["Q3_K_M", 3.9]].map(function (q) {
        return fichier("(estimé) " + q[0], "GGUF (estimé)", q[0], q[1], params * q[1] / 8 * 1.05 * 1e9);
      });
    }
    var bits = categorie === "embeddings" ? 32 : 16;
    return [fichier("(estimé) poids complets", "Safetensors (estimé)", bits === 32 ? "FP32" : "BF16/FP16", bits, params * bits / 8 * 1.08 * 1e9)];
  }

  function modeleDepuisHF(item) {
    var categorie = TAGS_HF[item.pipeline_tag];
    if (!categorie || !item.id) return null;
    var nom = item.id.split("/").pop();
    if (/lora/i.test(nom)) return null; // adaptateurs non autonomes
    var params = parametresDepuisNomHF(nom);
    var fichiers = fichiersEstimesHF(categorie, params.totaux, item.id);
    if (!fichiers.length) return null;
    var licence = "non précisée";
    (item.tags || []).forEach(function (t) { if (String(t).indexOf("license:") === 0) licence = String(t).slice(8); });
    var capacites = { "texte": ["chat"], "vision": ["chat", "vision"], "embeddings": ["embeddings"], "image": ["image"], "video": ["video"], "musique": ["musique"], "3d": ["3d"], "parole": [] }[categorie] || [];
    if (item.pipeline_tag === "automatic-speech-recognition") capacites = ["transcription"];
    if (item.pipeline_tag === "text-to-speech") capacites = ["synthese-vocale"];
    var runtimes = { "texte": ["Ollama", "llama.cpp"], "vision": ["Ollama", "llama.cpp"], "embeddings": ["sentence-transformers"], "image": ["ComfyUI", "diffusers"], "video": ["ComfyUI", "diffusers"], "parole": ["whisper.cpp", "faster-whisper"], "musique": ["ComfyUI", "transformers"], "3d": ["ComfyUI"] }[categorie] || [];
    return {
      id: "hf-" + _slugHF(item.id), nom: nom, auteur: item.id.split("/")[0],
      famille: (nom.match(/^([A-Za-z][A-Za-z0-9]{1,14})/) || [])[1] || "",
      categorie: categorie, pipeline_tag: item.pipeline_tag,
      parametres_totaux: params.totaux, parametres_actifs: params.actifs,
      contexte_max: null, capacites: capacites, licence: licence,
      date_maj: item.lastModified ? String(item.lastModified).slice(0, 10) : null,
      popularite: { downloads: item.downloads || 0, likes: item.likes || 0 },
      runtime: runtimes, install: null,
      lien_hf: "https://huggingface.co/" + item.id,
      fichiers: fichiers, fichiers_supplementaires: [],
      _hfDirect: true, _repoId: item.id,
    };
  }

  function _slugHF(repoId) {
    return String(repoId).toLowerCase().replace(/\//g, "-").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function afficherResultatsHF(synthetiques) {
    var zone = $("zone-hf");
    var locaux = {};
    etat.modeles.forEach(function (m) {
      if (m.lien_hf) locaux[m.lien_hf.replace("https://huggingface.co/", "").toLowerCase()] = true;
    });
    var nouveaux = synthetiques.filter(function (m) { return !locaux[String(m._repoId).toLowerCase()]; });
    var analyses = Compat.analyserCatalogue(nouveaux, etat.profil).filter(function (r) {
      return etat.filtreCat === "tous" || r.modele.categorie === etat.filtreCat;
    });
    zone.hidden = false;
    $("texte-hf").textContent = analyses.length
      ? analyses.length + " modèle(s) Hugging Face hors catalogue local — fiches estimées d’après les paramètres du nom, vérifiez la page du modèle avant téléchargement."
      : "Aucun modèle correspondant sur Hugging Face pour cette recherche.";
    $("liste-hf").innerHTML = analyses.map(carteHtml).join("");
  }

  function rechercherHF(recherche) {
    if (cacheHF.has(recherche)) { afficherResultatsHF(cacheHF.get(recherche)); return; }
    $("zone-hf").hidden = false;
    $("texte-hf").textContent = "Recherche sur Hugging Face…";
    $("liste-hf").innerHTML = "";
    if (controleurHF) controleurHF.abort();
    controleurHF = typeof AbortController !== "undefined" ? new AbortController() : null;
    var options = controleurHF ? { signal: controleurHF.signal } : {};
    fetch("https://huggingface.co/api/models?search=" + encodeURIComponent(recherche) + "&limit=30&sort=downloads&direction=-1", options)
      .then(function (r) { if (!r.ok) throw new Error("HF " + r.status); return r.json(); })
      .then(function (data) {
        var synthetiques = (data || []).map(modeleDepuisHF).filter(Boolean);
        cacheHF.set(recherche, synthetiques);
        afficherResultatsHF(synthetiques);
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        $("zone-hf").hidden = false;
        $("texte-hf").textContent = "Hugging Face injoignable pour cette recherche (hors ligne ?) — le catalogue local ci-dessus reste affichable.";
        $("liste-hf").innerHTML = "";
      });
  }

  function recalculer(conserverAffichage) {
    if (!etat.modeles.length) return;
    if (!conserverAffichage) etat.limiteAffichage = 120;
    resoudreProfil();
    var tous = Compat.analyserCatalogue(etat.modeles, etat.profil);
    var compatibles = tous.filter(function (r) { return r.choix.score >= 3; }).length;
    $("stats").textContent =
      etat.modeles.length + " modèles suivis · " + compatibles + " compatibles (« tourne » ou mieux) avec le profil ci-dessous" +
      (etat.meta && etat.meta.genere_le ? " · catalogue du " + etat.meta.genere_le : "");
    var mini = $("mini-stats");
    if (mini) {
      var partieMachine = etat.profil.mode_memoire_resolu === "cpu-seul" ? "CPU seul"
        : etat.profil.mode_memoire_resolu === "unifiee" ? "mémoire unifiée"
        : (etat.profil.gpu_nom || "GPU");
      mini.textContent = compatibles + "/" + etat.modeles.length + " compatibles · " + partieMachine + " · " + etat.profil.ram_go + " Go RAM";
    }

    // Pastilles catégories avec compteurs de compatibilité.
    var nav = $("categories-nav");
    nav.innerHTML = "";
    ["tous"].concat(ORDRE_CATEGORIES).forEach(function (cat) {
      var pool = cat === "tous" ? tous : tous.filter(function (r) { return r.modele.categorie === cat; });
      if (cat !== "tous" && !pool.length) return;
      var nbCompat = pool.filter(function (r) { return r.choix.score >= 3; }).length;
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = (CATEGORIES[cat] || cat) + " (" + nbCompat + "/" + pool.length + ")";
      b.setAttribute("aria-pressed", etat.filtreCat === cat ? "true" : "false");
      b.addEventListener("click", function () { etat.filtreCat = cat; recalculer(); });
      nav.appendChild(b);
    });

    var recherche = ($("recherche-input").value || "").toLowerCase().trim();
    var queBien = $("que-bien-checkbox").checked;
    var correspondanceLocale = !recherche || tous.some(function (r) {
      var hay = [r.modele.nom, r.modele.auteur, r.modele.famille, (r.modele.capacites || []).join(" "), r.modele.id].join(" ").toLowerCase();
      return hay.indexOf(recherche) !== -1;
    });
    var filtres = tous.filter(function (r) {
      if (etat.filtreCat !== "tous" && r.modele.categorie !== etat.filtreCat) return false;
      if (queBien && r.choix.verdict !== "tourne-bien") return false;
      if (recherche) {
        var hay = [r.modele.nom, r.modele.auteur, r.modele.famille, (r.modele.capacites || []).join(" "), r.modele.id].join(" ").toLowerCase();
        if (hay.indexOf(recherche) === -1) return false;
      }
      return true;
    });

    var tri = $("tri-select").value;
    filtres.sort(function (a, b) {
      if (tri === "popularite") return (b.modele.popularite.downloads || 0) - (a.modele.popularite.downloads || 0);
      if (tri === "leger") return a.choix.tailleGo - b.choix.tailleGo || b.choix.score - a.choix.score;
      if (tri === "recent") return String(b.modele.date_maj || "").localeCompare(String(a.modele.date_maj || ""));
      if (tri === "nom") return a.modele.nom.localeCompare(b.modele.nom, "fr");
      if (b.choix.score !== a.choix.score) return b.choix.score - a.choix.score;
      if (qualite(b) !== qualite(a)) return qualite(b) - qualite(a);
      return (b.modele.popularite.downloads || 0) - (a.modele.popularite.downloads || 0);
    });

    var visibles = filtres.slice(0, etat.limiteAffichage);
    $("compte-resultats").textContent = filtres.length + " modèle(s) affiché(s) sur " + tous.length + "." +
      (visibles.length < filtres.length ? " Affichage des " + visibles.length + " premiers — bouton ci-dessous pour la suite." : "");
    $("liste-cartes").innerHTML = visibles.map(carteHtml).join("");
    $("plus-btn").hidden = visibles.length >= filtres.length;
    $("aucun-resultat").hidden = filtres.length > 0;
    if (minuteurHF) { clearTimeout(minuteurHF); minuteurHF = null; }
    if (recherche && !correspondanceLocale) {
      minuteurHF = setTimeout(function () { rechercherHF(recherche); }, 600);
    } else {
      $("zone-hf").hidden = true;
      if (controleurHF) controleurHF.abort();
    }
    sauvegarder();
  }

  /* ---------- Presets ---------- */
  var PRESETS = {
    dev: { ram_go: 8, cpu_cores: 4, selectionGpu: "cpu-seul", contexte_vise: 4096, espace_libre_go: 25, gpu_bande_passante_go_s: null },
    gaming8: { ram_go: 16, cpu_cores: 8, selectionGpu: "RTX 4060", contexte_vise: 8192, espace_libre_go: 100 },
    gaming16: { ram_go: 32, cpu_cores: 8, selectionGpu: "RTX 4070 Ti Super", contexte_vise: 16384, espace_libre_go: 200 },
    mac16: { ram_go: 16, cpu_cores: 8, selectionGpu: "unifiee", contexte_vise: 8192, espace_libre_go: 100, gpu_bande_passante_go_s: 200, gpu_nom: "Apple (mémoire unifiée)" },
    station24: { ram_go: 64, cpu_cores: 16, selectionGpu: "RTX 4090", contexte_vise: 32768, espace_libre_go: 500 },
  };

  function appliquerPreset(nom) {
    var preset = PRESETS[nom];
    if (!preset) return;
    var fiche = etat.gpuTable.find(function (g) { return g.nom_court === preset.selectionGpu; });
    etat.profil = Det.profilParDefaut();
    Object.keys(preset).forEach(function (k) {
      if (k !== "selectionGpu") etat.profil[k] = preset[k];
    });
    etat.selectionGpu = preset.selectionGpu;
    if (fiche) Det.appliquerFicheGpu(etat.profil, fiche);
    if (preset.selectionGpu === "cpu-seul") { etat.profil.mode_memoire_resolu = "cpu-seul"; etat.profil.gpu_nom = "CPU seul"; }
    if (preset.selectionGpu === "unifiee") { etat.profil.mode_memoire_resolu = "unifiee"; if (preset.gpu_bande_passante_go_s) etat.profil.gpu_bande_passante_go_s = preset.gpu_bande_passante_go_s; }
    $("mode-select").value = "auto";
    etat.confiance = { "Profil": "préréglage « " + nom + " » — ajustez les curseurs à votre machine" };
    etat.alternativesGpu = [];
    synchroniserFormulaire();
    rendreResumeEtConfiance();
    recalculer();
  }

  /* ---------- Événements ---------- */
  function lierEvenements() {
    $("mode-select").addEventListener("change", function () { rendreResumeEtConfiance(); recalculer(); });
    $("gpu-select").addEventListener("change", function () {
      var v = this.value;
      etat.alternativesGpu = [];
      if (v === "cpu-seul") {
        etat.selectionGpu = v;
        etat.profil.mode_memoire_resolu = "cpu-seul";
        etat.profil.gpu_nom = "CPU seul";
        etat.profil.gpu_vram_go = null;
        etat.profil.gpu_bande_passante_go_s = null;
        etat.confiance["GPU"] = "CPU seul choisi";
      } else if (v === "unifiee") {
        etat.selectionGpu = v;
        etat.profil.mode_memoire_resolu = "unifiee";
        etat.profil.gpu_nom = "Mémoire unifiée";
        etat.profil.gpu_vram_go = null;
        etat.confiance["GPU"] = "mémoire unifiée choisie (VRAM = RAM)";
      } else if (v === "libre") {
        etat.selectionGpu = v;
        etat.profil.mode_memoire_resolu = "gpu-dedie";
        etat.profil.gpu_nom = "GPU personnalisé";
        if (!etat.profil.gpu_vram_go) etat.profil.gpu_vram_go = parseFloat($("vram-input").value) || 8;
        etat.confiance["GPU"] = "GPU personnalisé (VRAM saisie)";
      } else if (v !== "auto") {
        var fiche = etat.gpuTable.find(function (g) { return g.nom_court === v; });
        if (fiche) { choisirFicheGpu(fiche, true); return; }
      } else {
        etat.selectionGpu = "auto";
      }
      synchroniserFormulaire();
      rendreResumeEtConfiance();
      recalculer();
    });
    $("ram-select").addEventListener("change", function () {
      etat.profil.ram_go = parseFloat(this.value);
      etat.confiance["RAM"] = "corrigée à la main";
      rendreResumeEtConfiance(); recalculer();
    });
    $("vram-input").addEventListener("change", function () {
      var v = parseFloat(this.value);
      if (isFinite(v)) {
        etat.profil.gpu_vram_go = v;
        if (etat.selectionGpu !== "libre") { etat.selectionGpu = "libre"; $("gpu-select").value = "libre"; }
        etat.profil.mode_memoire_resolu = "gpu-dedie";
        etat.confiance["GPU"] = "VRAM saisie à la main";
      }
      rendreResumeEtConfiance(); recalculer();
    });
    $("bande-input").addEventListener("change", function () {
      var v = parseFloat(this.value);
      etat.profil.gpu_bande_passante_go_s = isFinite(v) && v > 0 ? v : null;
      if (etat.profil.gpu_bande_passante_go_s && etat.selectionGpu !== "libre" && etat.selectionGpu !== "auto") {
        etat.selectionGpu = "libre"; $("gpu-select").value = "libre";
      }
      recalculer();
    });
    $("cores-input").addEventListener("change", function () {
      var v = parseInt(this.value, 10);
      if (v >= 1 && v <= 256) etat.profil.cpu_cores = v;
      rendreResumeEtConfiance(); recalculer();
    });
    $("cpu-modele-input").addEventListener("change", function () {
      etat.profil.cpu_modele = this.value.trim().slice(0, 120);
      rendreResumeEtConfiance(); recalculer();
    });
    $("espace-input").addEventListener("change", function () {
      var v = parseFloat(this.value);
      etat.profil.espace_libre_go = isFinite(v) && v > 0 ? v : null;
      recalculer();
    });
    $("contexte-select").addEventListener("change", function () {
      etat.profil.contexte_vise = parseInt(this.value, 10);
      recalculer();
    });
    document.querySelectorAll(".preset").forEach(function (b) {
      b.addEventListener("click", function () { appliquerPreset(this.dataset.preset); });
    });
    ["recherche-input", "tri-select", "que-bien-checkbox"].forEach(function (id) {
      $(id).addEventListener("input", recalculer);
      $(id).addEventListener("change", recalculer);
    });
    $("plus-btn").addEventListener("click", function () {
      etat.limiteAffichage += 240;
      recalculer(true);
    });
    $("liste-cartes").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-copier]");
      if (!btn) return;
      copierTexte(btn.getAttribute("data-copier"), btn);
    });
    $("sonde-file").addEventListener("change", function () {
      if (this.files && this.files[0]) lireFichierProfil(this.files[0]);
      this.value = "";
    });
    var zone = $("zone-depot");
    ["dragenter", "dragover"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("survol"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove("survol"); });
    });
    zone.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) lireFichierProfil(f);
    });
    zone.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("sonde-file").click(); }
    });
    $("exporter-btn").addEventListener("click", exporterProfil);
    $("lien-btn").addEventListener("click", function () {
      var copie = Object.assign({}, etat.profil, { mode_memoire: etat.profil.mode_memoire_resolu });
      var code = btoa(unescape(encodeURIComponent(JSON.stringify(copie))));
      var url = location.origin !== "null" && location.protocol.indexOf("http") === 0
        ? location.href.split("#")[0] + "#profil=" + code
        : "#profil=" + code;
      copierTexte(url, this);
      messageProfil("Lien du profil copié — il contient uniquement ces réglages matériels.");
    });
    $("reset-btn").addEventListener("click", function () {
      try { localStorage.removeItem(CLE_STOCKAGE); } catch (e) {}
      history.replaceState(null, "", location.pathname + location.search);
      etat.profil = Det.profilParDefaut();
      etat.selectionGpu = "auto";
      etat.alternativesGpu = [];
      etat.confiance = {};
      $("mode-select").value = "auto";
      Det.detecterNavigateur().then(function (detection) {
        appliquerDetection(detection);
        apresChargementProfil();
        messageProfil("Profil redétecté.");
      });
    });
    $("profil-form").addEventListener("submit", function (e) { e.preventDefault(); });
  }

  function copierTexte(texte, bouton) {
    function confirme() { if (bouton) { var ancien = bouton.textContent; bouton.textContent = "Copié ✓"; setTimeout(function () { bouton.textContent = ancien; }, 1600); } }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texte).then(confirme, function () { repli(); });
    } else repli();
    function repli() {
      var ta = document.createElement("textarea");
      ta.value = texte; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); confirme(); } catch (e) { messageProfil("Copie impossible ici — sélectionnez le texte à la main."); }
      document.body.removeChild(ta);
    }
  }

  function lireFichierProfil(fichier) {
    fichier.text().then(function (texte) {
      var donnees = JSON.parse(texte);
      etat.profil = Det.validerProfilImporte(donnees);
      // Retrouver la fiche GPU si le rapport donne un nom connu.
      var fiche = etat.gpuTable.find(function (g) { return g.nom_court === etat.profil.gpu_nom; });
      if (!fiche && etat.profil.gpu_nom) {
        var corr = Det.correspondreGpu(etat.profil.gpu_nom, etat.gpuTable);
        fiche = corr.meilleure;
      }
      if (fiche) {
        Det.appliquerFicheGpu(etat.profil, fiche);
        etat.selectionGpu = fiche.nom_court;
      } else if (etat.profil.mode_memoire_resolu === "cpu-seul") etat.selectionGpu = "cpu-seul";
      else if (etat.profil.mode_memoire_resolu === "unifiee") etat.selectionGpu = "unifiee";
      else if (etat.profil.gpu_vram_go) etat.selectionGpu = "libre";
      etat.confiance = { "Profil": "importé depuis " + fichier.name + " (sonde locale)" };
      $("mode-select").value = "auto";
      synchroniserFormulaire();
      rendreResumeEtConfiance();
      recalculer();
      messageProfil("Profil importé : " + fichier.name);
    }).catch(function () {
      messageProfil("Impossible de lire ce fichier : JSON de profil attendu (sortie de sonde/sonde.py).");
    });
  }

  function exporterProfil() {
    resoudreProfil();
    var copie = Object.assign({}, etat.profil, { mode_memoire: etat.profil.mode_memoire_resolu, _source: "MatosLocal (export navigateur)" });
    var blob = new Blob([JSON.stringify(copie, null, 2) + "\n"], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "profil-matoslocal.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    messageProfil("Profil exporté (profil-matoslocal.json).");
  }

  /* ---------- Démarrage ---------- */
  function demarrer() {
    lierEvenements();
    Promise.all([
      fetch("donnees/gpu.json").then(function (r) { if (!r.ok) throw new Error("gpu " + r.status); return r.json(); }),
      fetch("donnees/modeles.json").then(function (r) { if (!r.ok) throw new Error("modeles " + r.status); return r.json(); }),
    ]).then(function (res) {
      etat.gpuTable = res[0].gpu || [];
      etat.modeles = res[1].modeles || [];
      etat.meta = res[1].meta || null;
      if (etat.meta && etat.meta.genere_le) $("date-catalogue").textContent = etat.meta.genere_le;
      remplirSelectGpu();
      chargerProfilStockeOuDetecte();
    }).catch(function (err) {
      console.error(err);
      $("erreur-chargement").hidden = false;
      $("resume-detection").textContent = "Catalogue indisponible — voir le message ci-dessus.";
      $("stats").textContent = "Catalogue non chargé.";
      var miniErr = $("mini-stats");
      if (miniErr) miniErr.textContent = "Catalogue non chargé — voir le message ci-dessus";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
