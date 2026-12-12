# 06 — Moteur de compatibilité : les calculs

Ce document décrit **comment la page décide** qu'un modèle « tourne » sur une machine.
Aucun chiffre exact n'existe pour l'inférence locale : nous calculons des ordres de
grandeur **à afficher comme des fourchettes**, avec des hypothèses visibles.

## 1. Les quatre budgets à vérifier

Pour chaque modèle et chaque quantification proposée, la page compare :

1. **Mémoire** — le fichier du modèle + le cache KV doivent tenir dans la VRAM
   (GPU dédié) ou dans la RAM (CPU seul / mémoire unifiée).
2. **Mémoire système disponible** — même en GPU, le système et le logiciel
   d'exécution ont besoin d'une marge ; en CPU seul, tout passe par la RAM.
3. **Stockage** — la taille réelle du fichier (mesurée, voir `05`) doit tenir
   dans l'espace libre déclaré.
4. **Vitesse plausible** — une fourchette de tok/s estimée, pour distinguer
   « tourne » de « tourne si lentement que c'est inutilisable ».

## 2. Taille des poids en mémoire

Règle de base :

```
poids (Go) ≈ paramètres_totaux (en milliards) × bits_effectifs_par_paramètre / 8
             (avec ~5 % d'overhead pour échelles/métadonnées)
```

Bits effectifs moyens par quantification courante (valeurs de planification,
à recaler sur les tailles mesurées des fichiers au moment de l'implémentation) :

| Quantification | Bits effectifs ≈ | Taille pour 9B (approx.) | Usage type |
|---|---|---|---|
| Q8_0 | 8,5 | ~9,5 Go | Qualité maximale locale |
| Q6_K | 6,6 | ~7,4 Go | Très bonne qualité |
| Q5_K_M | 5,7 | ~6,4 Go | Bon compromis |
| **Q4_K_M** | **4,8** | **~5,4 Go** | **Défaut recommandé** (qualité/taille) |
| Q3_K_M | 3,9 | ~4,4 Go | Machines serrées |
| Q2_K | 2,6 | ~2,9 Go | Dernier recours, qualité dégradée |

Point important : **quand la taille réelle du fichier est connue (cas normal,
voir `05`), elle remplace intégralement cette estimation.** Le tableau ci-dessus
ne sert qu'au repli et aux explications pédagogiques (« pourquoi Q4_K_M ? »).

Pour les **MoE** (mixture-of-experts) : tous les paramètres voyagent en mémoire
(tous les experts doivent être présents), mais seuls les paramètres **actifs**
sont lus à chaque token — la taille mémoire suit les totaux, la vitesse suit les actifs.

## 3. Le cache KV : le coût caché du contexte

Pendant la génération, le modèle garde en mémoire les clés/valeurs des tokens passés.
Ce **cache KV** grandit avec :

- la fenêtre de contexte utilisée (4k, 8k, 32k, 128k…) ;
- le nombre de couches et la dimension interne du modèle.

Ordre de grandeur à retenir : pour un modèle de classe 7–9B, passer de 4k à 32k
de contexte peut ajouter de l'ordre du Go de cache. Le calcul fin exige la
configuration du modèle (couches, têtes KV) ; à défaut, on applique des
**forfaits prudents par tranche de contexte**, calibrés en phase de test.

Conséquence UX : le contexte visé est un **curseur du profil** (4k par défaut),
pas une valeur du modèle. Un modèle « 1M de contexte » ne coûte cher que si
l'utilisateur demande 1M de contexte.

## 4. Règles de verdict

Soit `besoin = poids_du_fichier + cache_KV(contexte) + runtime` où le runtime
(llama.cpp/Ollama et ses tampons) est provisionné à ~0,5–1,5 Go selon le mode.

| Mode machine | Règle de mémoire | Marge appliquée |
|---|---|---|
| GPU dédié | `besoin ≤ VRAM` | On ne compte que ~92 % de la VRAM (fragmentation, affichage partagé) |
| CPU seul | `besoin ≤ RAM_disponible` | `RAM_disponible = RAM_totale − réserve OS/apps` (réserve ~1,5–2 Go, ajustable) |
| Mémoire unifiée (Apple Silicon) | `besoin ≤ RAM_disponible` | Même réserve ; la « part GPU » est plafonnée par l'OS |
| Offload partiel (GPU + RAM) | `besoin ≤ VRAM + RAM_disponible` mais `> VRAM` | Verdict « limite » : ça tourne, mais une partie des couches reste sur CPU → lent |

Verdicts affichés (vocabulaire volontairement simple, pas de lettres S–F copiées) :

- **Tourne bien** — tient largement dans la mémoire du mode choisi, vitesse estimée confortable.
- **Tourne** — tient, vitesse correcte pour un usage conversationnel.
- **Limite** — tient au prix d'un compromis (offload partiel, ou vitesse faible) : utilisable avec patience, pour des contextes courts.
- **Ne tourne pas** — ne tient pas en mémoire dans la quantification la plus serrée proposée.
- **Disque insuffisant** — cas orthogonal : la mémoire suffirait, pas l'espace libre.

La quantification affichée par défaut est la **meilleure qui tienne** dans le budget
(confort d'abord) ; les autres restent dépliables (« aussi disponible en Q3_K_M — 3,1 Go »).

## 5. Estimation de vitesse (tok/s)

La vitesse de génération est dominée par la **bande passante mémoire** : à chaque
token, il faut relire (une grande partie des) poids actifs.

```
tok/s ≈ bande_passante_effective / paramètres_actifs_lus_par_token
```

- Bande passante effective : fiche GPU si GPU dédié ; bande passante RAM
  (très inférieure) en CPU seul ; valeur réduite en offload partiel.
- Paramètres actifs lus : actifs du modèle (MoE) ou totaux (dense), au prorata
  de la quantification (un Q4 relit moins d'octets qu'un Q8).
- Le résultat est **encadré** (×0,5 à ×1,5 en affichage) et présenté comme une
  fourchette : « ~15–35 tok/s estimés ». Jamais un chiffre sec façon banc d'essai.

Seuils d'usage (repères pour les verdicts, pas des promesses) :

| Vitesse estimée | Ressenti |
|---|---|
| > 40 tok/s | Fluide, lecture accélérée |
| 15–40 tok/s | Confortable (vitesse de lecture humaine et au-delà) |
| 5–15 tok/s | Utilisable, patience sur les longues réponses |
| < 5 tok/s | Pénible ; réserver aux petites tâches, contextes courts |

## 6. Exemples de raisonnement (à valider en tests)

**Machine de développement actuelle** — i3-3240 (4 threads), 8 Go RAM, pas de GPU dédié,
contexte 4k :
- Un 3B en Q4_K_M (~2 Go de fichier) + cache KV modeste → tient dans ~6 Go disponibles.
  Verdict attendu : **Tourne** (CPU, quelques tok/s — lent mais réel).
- Un 7–9B en Q4 : ~5 Go de poids + cache + runtime ≈ sature les 8 Go en chargeant
  l'OS. Verdict attendu : **Limite** en Q4/contexte court, **Tourne** en Q3.
- Un 27B : hors budget dans toutes les quantifications raisonnables → **Ne tourne pas**.

**PC gaming 8 Go VRAM** (ex. RTX 4060) :
- 9B en Q4_K_M : ~5,4 Go + cache 8k + runtime ≤ 8 Go → **Tourne bien**.
- 20B en Q4 (~12 Go) : offload partiel possible avec 16+ Go de RAM système →
  **Limite** ; en Q3 serré, peut-être **Tourne** au ralenti.

**Mac 16 Go unifié** :
- Même logique qu'un GPU de 16 Go, en lisant « RAM disponible » ; les MoE de
  classe 30B-A3B deviennent accessibles en petites quantifications.

Ces exemples sont des **hypothèses de planification** : la phase de tests confronte
chaque règle à des lancements réels (Ollama sur la machine de développement au minimum)
et recale marges et forfaits KV en conséquence.

## 7. Ce que le moteur ne prétend pas

- **Pas de prédiction de qualité** : « tourne » ne dit pas « est bon pour coder ».
  Les capacités et scores éventuels sont de l'information annexe.
- **Pas de garantie par modèle** : certains modèles exigent un runtime récent,
  des correctifs, ou refusent les GPU anciens (ex. instructions CPU). La fiche
  modèle doit porter ses prérequis connus ; le verdict reste « compatible en
  mémoire » et le dit (« sous réserve du runtime », mention visible).
- **La première réponse (prefill) sur les longs contextes** peut être très lente
  en CPU : le verdict « Limite » doit le signaler pour les contextes longs en CPU seul.
