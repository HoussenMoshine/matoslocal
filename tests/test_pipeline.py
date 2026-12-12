"""Tests du pipeline catalogue et de la sonde. Lancement :
  python3 -m unittest discover -s tests -v
Bibliothèque standard uniquement."""
import json
import os
import sys
import unittest

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RACINE, "pipeline"))
sys.path.insert(0, os.path.join(RACINE, "sonde"))

import catalogue  # noqa: E402
import sonde  # noqa: E402


class TestNormalisation(unittest.TestCase):
    def test_quantification_depuis_nom(self):
        self.assertEqual(catalogue.quantification_du_fichier("Qwen3-8B-Q4_K_M.gguf"), "Q4_K_M")
        self.assertEqual(catalogue.quantification_du_fichier("modele-UD-Q5_K_XL.gguf"), "UD-Q5_K_XL")
        self.assertEqual(catalogue.quantification_du_fichier("modele-IQ3_S.gguf"), "IQ3_S")
        self.assertIsNone(catalogue.quantification_du_fichier("modele-README.md"))

    def test_bits_croissants(self):
        ordre = ["Q2_K", "Q3_K_M", "Q4_K_M", "Q5_K_M", "Q6_K", "Q8_0"]
        bits = [catalogue.bits_pour_quantification(q) for q in ordre]
        self.assertEqual(bits, sorted(bits))
        self.assertEqual(catalogue.bits_pour_quantification("F16"), 16.0)

    def test_parametres_depuis_nom(self):
        self.assertEqual(catalogue.extraire_parametres("Qwen3 30B-A3B (MoE)"), (30.0, 3.0))
        self.assertEqual(catalogue.extraire_parametres("Gemma 3 12B IT"), (12.0, 12.0))
        self.assertEqual(catalogue.extraire_parametres("Whisper Tiny"), (None, None))

    def test_selection_poids_diffusers(self):
        faux = [
            {"nom": "sd_xl_base.safetensors", "taille_octets": 7_000_000_000},  # racine : ignorée (layout diffusers présent)
            {"nom": "unet/diffusion_pytorch_model.safetensors", "taille_octets": 10_000_000_000},
            {"nom": "unet/diffusion_pytorch_model.fp16.safetensors", "taille_octets": 5_000_000_000},
            {"nom": "unet/openvino_model.bin", "taille_octets": 10_000_000_000},
            {"nom": "text_encoder/model.safetensors", "taille_octets": 500_000_000},
            {"nom": "text_encoder/model.fp16.safetensors", "taille_octets": 250_000_000},
            {"nom": "vae/diffusion_pytorch_model.fp16.safetensors", "taille_octets": 170_000_000},
            {"nom": "vae_1_0/diffusion_pytorch_model.fp16.safetensors", "taille_octets": 170_000_000},
        ]
        retenus, dossiers = catalogue._selectionner_poids(faux)
        total = sum(f["taille_octets"] for f in retenus)
        self.assertEqual(total, 5_000_000_000 + 250_000_000 + 170_000_000)
        self.assertNotIn("vae_1_0", dossiers)

    def test_selection_poids_bin_seuls(self):
        # MusicGen : que des .bin, pas de safetensors -> tout est gardé.
        faux = [
            {"nom": "pytorch_model.bin", "taille_octets": 1_200_000_000},
            {"nom": "compression_state_dict.bin", "taille_octets": 200_000_000},
        ]
        retenus, _ = catalogue._selectionner_poids(faux)
        self.assertEqual(sum(f["taille_octets"] for f in retenus), 1_400_000_000)

    def test_gguf_shardes_et_auxiliaires(self):
        def sib(nom, go):
            return {"rfilename": nom, "lfs": {"size": int(go * 1e9)}}

        repo = {"siblings": [
            sib("Modele-Q4_K_M-00001-of-00002.gguf", 10),
            sib("Modele-Q4_K_M-00002-of-00002.gguf", 10),
            sib("Modele-Q8_0.gguf", 30),
            sib("dflash-Modele-Q4_K_M.gguf", 1),
            sib("mmproj-Modele.gguf", 0.5),
        ]}
        variantes, supp = catalogue.variantes_gguf(repo, "a/b")
        self.assertEqual(len(variantes), 2)
        q4 = next(v for v in variantes if v["quantification"] == "Q4_K_M")
        self.assertEqual(q4["taille_octets"], 20_500_000_000)  # 2 parties + mmproj
        self.assertIn("2 parties", q4["nom"])
        self.assertEqual(len(supp), 2)  # dflash + mmproj, pas des variantes

    def test_variante_estimee_llm(self):
        v = catalogue.variantes_estimees({"categorie": "texte", "parametres": 8, "repo": "x/y"})
        quants = {x["quantification"] for x in v}
        self.assertIn("Q4_K_M", quants)
        q4 = next(x for x in v if x["quantification"] == "Q4_K_M")
        self.assertTrue(4.5e9 < q4["taille_octets"] < 5.5e9)
        self.assertTrue(q4["taille_estimee"])


class TestFetchHFRetry(unittest.TestCase):
    def _faux_fetch(self, reponses):
        appels = []

        class Faux(catalogue.FetchHF):
            def _requete(self, depot_id, envoyer_token):
                appels.append(envoyer_token)
                return reponses.pop(0)

        return Faux(cache_dir=None, token="jeton-test", delai=0), appels

    def test_404_avec_token_retente_sans_token(self):
        # Dépôt gated masqué en 404 avec token, 401 en anonyme -> "gated", pas suppression.
        fetch, appels = self._faux_fetch([(None, "404"), (None, "gated")])
        _, statut = fetch.repo("a/b")
        self.assertEqual(statut, "gated")
        self.assertEqual(appels, [True, False])

    def test_404_avec_token_retente_sans_token_ok(self):
        fetch, appels = self._faux_fetch([(None, "404"), ({"id": "a/b"}, "ok")])
        data, statut = fetch.repo("a/b")
        self.assertEqual(statut, "ok")
        self.assertEqual(data, {"id": "a/b"})
        self.assertEqual(appels, [True, False])

    def test_404_reel_reste_404(self):
        fetch, appels = self._faux_fetch([(None, "404"), (None, "404")])
        _, statut = fetch.repo("a/b")
        self.assertEqual(statut, "404")
        self.assertEqual(appels, [True, False])

    def test_succes_avec_token_pas_de_retry(self):
        fetch, appels = self._faux_fetch([({"id": "a/b"}, "ok")])
        _, statut = fetch.repo("a/b")
        self.assertEqual(statut, "ok")
        self.assertEqual(appels, [True])


class TestCatalogueReel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(os.path.join(RACINE, "docs", "donnees", "modeles.json"), encoding="utf-8") as f:
            cls.data = json.load(f)
        with open(os.path.join(RACINE, "docs", "donnees", "gpu.json"), encoding="utf-8") as f:
            cls.gpu = json.load(f)["gpu"]

    def test_validation(self):
        self.assertEqual(catalogue.valider_catalogue(self.data), [])
        self.assertGreaterEqual(len(self.data["modeles"]), 80)

    def test_categories_couvertes(self):
        cats = {m["categorie"] for m in self.data["modeles"]}
        self.assertEqual(cats, {"texte", "vision", "embeddings", "image", "video", "parole", "musique", "3d"})

    def test_chaque_categorie_a_des_fichiers_mesures(self):
        for cat in ("texte", "image", "parole"):
            mesures = [f for m in self.data["modeles"] if m["categorie"] == cat for f in m["fichiers"] if not f["taille_estimee"]]
            self.assertTrue(mesures, cat)

    def test_table_gpu(self):
        noms = [g["nom_court"] for g in self.gpu]
        self.assertEqual(len(noms), len(set(noms)), "nom_court doit être unique (clé du sélecteur)")
        for g in self.gpu:
            if g.get("memoire_unifiee"):
                self.assertIsNone(g["vram_go"], g["nom_court"])
            else:
                self.assertGreater(g["vram_go"], 0, g["nom_court"])
            self.assertGreater(g["bande_passante_go_s"], 0, g["nom_court"])


class TestSonde(unittest.TestCase):
    def test_mode_depuis_gpu(self):
        self.assertEqual(sonde.mode_depuis_gpu("Apple M2 Pro", None), "unifiee")
        self.assertEqual(sonde.mode_depuis_gpu("NVIDIA GeForce RTX 4060", 8), "gpu-dedie")
        self.assertEqual(sonde.mode_depuis_gpu("", None), "cpu-seul")

    def test_sonder_machine_courante(self):
        profil = sonde.sonder(espace_force=42.5)
        for cle in ("version", "cpu_cores", "ram_go", "gpu_nom", "mode_memoire",
                    "mode_memoire_resolu", "espace_libre_go", "contexte_vise", "os"):
            self.assertIn(cle, profil)
        self.assertEqual(profil["espace_libre_go"], 42.5)
        self.assertGreater(profil["ram_go"], 0)
        # Aucune donnée personnelle dans le rapport.
        texte = json.dumps(profil)
        self.assertNotIn(os.path.expanduser("~"), texte)


if __name__ == "__main__":
    unittest.main()
