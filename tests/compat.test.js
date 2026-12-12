/* Tests du moteur de compatibilité — cas de référence : documentation/06 §6.
   Lancement : node tests/compat.test.js */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Compat = require("../docs/compatibilite.js");
const Det = require("../docs/detection.js");

let passes = 0;
function test(nom, fn) {
  try { fn(); passes++; console.log("ok -", nom); }
  catch (e) { console.error("ÉCHEC -", nom, "\n ", e.message); process.exitCode = 1; }
}
function fichier(tailleGo, quant, bits) {
  return { nom: "modele-" + quant + ".gguf", format: "GGUF", quantification: quant, bits_effectifs: bits, taille_octets: Math.round(tailleGo * 1e9), memoire_octets_estimee: Math.round(tailleGo * 1e9), taille_estimee: false, depot: "test/test", url: "https://example.invalid/f.gguf" };
}
function llm(params, actifs) {
  return { id: "test-" + params, nom: "Test " + params + "B", categorie: "texte", parametres_totaux: params, parametres_actifs: actifs || params, contexte_max: 131072, fichiers: [] };
}
const cpuSeul8 = { cpu_cores: 4, ram_go: 8, mode_memoire: "cpu-seul", mode_memoire_resolu: "cpu-seul", espace_libre_go: null, contexte_vise: 4096 };
const rtx4060 = { cpu_cores: 8, ram_go: 16, mode_memoire: "gpu-dedie", mode_memoire_resolu: "gpu-dedie", gpu_nom: "RTX 4060", gpu_vram_go: 8, gpu_bande_passante_go_s: 272, espace_libre_go: null, contexte_vise: 8192 };
const mac16 = { cpu_cores: 8, ram_go: 16, mode_memoire: "unifiee", mode_memoire_resolu: "unifiee", gpu_nom: "Apple M2", gpu_vram_go: null, gpu_bande_passante_go_s: 100, espace_libre_go: null, contexte_vise: 4096 };

test("budget CPU seul : RAM 8 Go -> ~6,2 Go disponibles", () => {
  assert.ok(Math.abs(Compat.ramDisponibleGo(cpuSeul8) - 6.2) < 0.01);
});

test("i3-3240 / 8 Go : 3B Q4 -> Tourne (quelques tok/s)", () => {
  const a = Compat.analyserVariante(llm(3), fichier(2.0, "Q4_K_M", 4.8), cpuSeul8);
  assert.strictEqual(a.verdict, "tourne");
  assert.ok(a.vitesse.max < 8 && a.vitesse.max > 4, "vitesse CPU plausible : " + a.vitesse.max);
});

test("i3-3240 / 8 Go : 8B Q4 et Q3 tiennent en mémoire mais restent Limite (vitesse)", () => {
  // Doc 06 §5 : < 5 tok/s = pénible. Le Q3 tient en mémoire (verdictMemoire "tourne")
  // mais la bande passante RAM du i3 plafonne à ~3 tok/s -> Limite, en toute honnêteté.
  const q4 = Compat.analyserVariante(llm(8), fichier(5.0, "Q4_K_M", 4.8), cpuSeul8);
  assert.strictEqual(q4.verdict, "limite");
  const q3 = Compat.analyserVariante(llm(8), fichier(4.35, "Q3_K_M", 3.9), cpuSeul8);
  assert.strictEqual(q3.verdictMemoire, "tourne");
  assert.strictEqual(q3.verdict, "limite");
  assert.ok(q3.vitesse.max < 4, "tok/s max i3 : " + q3.vitesse.max);
});

test("i3-3240 / 8 Go : 27B -> Ne tourne pas", () => {
  const a = Compat.analyserVariante(llm(27), fichier(16, "Q4_K_M", 4.8), cpuSeul8);
  assert.strictEqual(a.verdict, "ne-tourne-pas");
});

test("RTX 4060 (8 Go) : 9B Q4 tient, 20B Q4 -> Limite (offload)", () => {
  const a9 = Compat.analyserVariante(llm(9), fichier(5.4, "Q4_K_M", 4.8), rtx4060);
  assert.ok(["tourne", "tourne-bien"].includes(a9.verdict), a9.verdict);
  assert.ok(a9.vitesse.max > 20, "tok/s GPU plausibles : " + a9.vitesse.max);
  const a20 = Compat.analyserVariante(llm(20), fichier(12, "Q4_K_M", 4.8), rtx4060);
  assert.strictEqual(a20.verdict, "limite");
  assert.strictEqual(a20.offloadPartiel, true);
});

test("Mac 16 Go unifiés : MoE 30B-A3B en petite quantification tourne", () => {
  const moe = llm(30, 3);
  const q2 = Compat.analyserVariante(moe, fichier(9.8, "Q2_K", 2.6), mac16);
  assert.ok(["tourne", "tourne-bien"].includes(q2.verdict), q2.verdict);
  const q4 = Compat.analyserVariante(moe, fichier(18, "Q4_K_M", 4.8), mac16);
  assert.strictEqual(q4.verdict, "ne-tourne-pas");
});

test("disque : verdict orthogonal quand l'espace libre est connu", () => {
  const p = Object.assign({}, cpuSeul8, { espace_libre_go: 3 });
  const petit = Compat.analyserVariante(llm(3), fichier(2.0, "Q4_K_M", 4.8), p);
  assert.notStrictEqual(petit.verdict, "disque-insuffisant");
  const gros = Compat.analyserVariante(llm(8), fichier(5.0, "Q4_K_M", 4.8), Object.assign({}, p, { ram_go: 32 }));
  assert.strictEqual(gros.verdict, "disque-insuffisant");
});

test("image : SDXL sur RTX 4060 tourne, en CPU seul plafonné à Limite", () => {
  const sdxl = { id: "sdxl", nom: "SDXL", categorie: "image", parametres_totaux: 2.6, fichiers: [] };
  const f = { nom: "(ensemble)", format: "Safetensors", quantification: "FP16", bits_effectifs: 16, taille_octets: 6.95e9, memoire_octets_estimee: 5.59e9, taille_estimee: false };
  const gpu = Compat.analyserVariante(sdxl, f, rtx4060);
  assert.strictEqual(gpu.verdict, "tourne");
  const cpu = Compat.analyserVariante(sdxl, f, Object.assign({}, cpuSeul8, { ram_go: 32 }));
  assert.strictEqual(cpu.verdict, "limite");
});

test("parole : Whisper tiny tourne bien en CPU seul", () => {
  const w = { id: "whisper-tiny", nom: "Whisper Tiny", categorie: "parole", parametres_totaux: 0.039, fichiers: [] };
  const f = { nom: "(ensemble)", format: "Safetensors", quantification: "FP32", bits_effectifs: 32, taille_octets: 0.15e9, memoire_octets_estimee: 0.15e9, taille_estimee: false };
  assert.strictEqual(Compat.analyserVariante(w, f, cpuSeul8).verdict, "tourne-bien");
});

test("vidéo : Wan 1.3B (mémoire estimée du dépôt) sur RTX 4090 tourne bien", () => {
  const wan = { id: "wan", nom: "Wan2.1 1.3B", categorie: "video", parametres_totaux: 1.3, fichiers: [] };
  const f = { nom: "(ensemble)", format: "Safetensors", quantification: "BF16/FP16", bits_effectifs: 16, taille_octets: 28.9e9, memoire_octets_estimee: 11.48e9, taille_estimee: false };
  const p = Object.assign({}, rtx4060, { gpu_vram_go: 24, gpu_bande_passante_go_s: 1008, ram_go: 32 });
  assert.strictEqual(Compat.analyserVariante(wan, f, p).verdict, "tourne-bien");
});

test("choix de variante : la meilleure qui tient dans le budget", () => {
  const m = llm(8);
  m.fichiers = [fichier(9.5, "Q8_0", 8.5), fichier(5.0, "Q4_K_M", 4.8), fichier(4.35, "Q3_K_M", 3.9)];
  const r = Compat.analyserModele(m, Object.assign({}, rtx4060, { contexte_vise: 4096 }));
  assert.strictEqual(r.choix.fichier.quantification, "Q4_K_M");
});

test("correspondance GPU : chaînes WebGL réelles", () => {
  const table = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "donnees", "gpu.json"), "utf8")).gpu;
  const c1 = Det.correspondreGpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0)", table);
  assert.strictEqual(c1.meilleure.nom_court, "RTX 4060");
  assert.strictEqual(c1.meilleure.vram_go, 8);
  const c2 = Det.correspondreGpu("NVIDIA GeForce RTX 3060", table);
  assert.strictEqual(c2.ambigu, true); // 8 Go et 12 Go existent
  assert.strictEqual(c2.meilleure.vram_go, 12); // la plus fréquente par défaut
  const c3 = Det.correspondreGpu("NVIDIA GeForce GT 730", table);
  assert.strictEqual(c3.meilleure, null); // inconnu plutôt que mauvaise VRAM
  const c4 = Det.correspondreGpu("Apple M2 Pro", table);
  assert.strictEqual(c4.meilleure.nom_court, "Apple M2 Pro");
  assert.strictEqual(c4.meilleure.memoire_unifiee, true);
  const c5 = Det.correspondreGpu("ANGLE (Intel, Intel Iris Xe Graphics Direct3D11)", table);
  assert.strictEqual(c5.meilleure.nom_court, "Iris Xe (iGPU)");
});

test("profil importé : nettoyage et bornes", () => {
  const p = Det.validerProfilImporte({ ram_go: "16", cpu_cores: 0, gpu_vram_go: 12, mode_memoire: "gpu-dedie", truc: "ignore" });
  assert.strictEqual(p.ram_go, 16);
  assert.strictEqual(p.gpu_vram_go, 12);
  assert.strictEqual(p.cpu_cores, 4); // 0 invalide -> défaut
  assert.strictEqual(p.mode_memoire_resolu, "gpu-dedie");
});

console.log("\n" + passes + " tests JS OK");
