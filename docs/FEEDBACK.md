# Retours utilisateurs

Notes à garder en tête (Instagram, tests, etc.). Mettre à jour au fil des fix / nouveaux retours.

---

## 1. Précision altitude / azimut — deepscapes (Andromède)

| | |
|---|---|
| **Auteur** | [galactic_kiwi](https://www.instagram.com/galactic_kiwi/) |
| **Source** | Instagram ([commentaire](https://www.instagram.com/p/Dg5lYIktNMr/c/18133342972875083/), [autre](https://www.instagram.com/p/Dg5lYIktNMr/c/17919805875580264/)) |
| **Date** | ~déc. 2025 (posts ~7–9 h) |
| **Statut** | Partiellement fixé |

### Problème

Utilisateur deepscape : composition connue, écart notable vs Stellarium.

- Montagne : **8°** d’altitude depuis le point de vue (référence terrain OK côté user).
- Andromède attendue : **~9° altitude**, **356° azimut** (Stellarium).
- Dans l’app : Andromède ~**7.5° sous le sommet** de la montagne → trop basse d’environ **~6–7°** (ou au moins plusieurs degrés) par rapport à la réalité.
- Message clé : *« With deepscapes every degree matters. »*

### Pourquoi ça compte

Les deepscapes (Voie lactée / galaxies / objets bas sur l’horizon) exigent une précision **≤1°**. Un offset de plusieurs degrés rend l’app inutilisable pour planifier une composition photo.

### Pistes / causes possibles (à valider)

- Réfraction atmosphérique (Stellarium souvent ON par défaut près de l’horizon).
- Epoch / précession / catalogues (équatoriales vs horizontales).
- Géodésie du point de vue (lat/lon/élévation observer).
- Projection / warp stéréographique vs altitude angulaire “vraie”.
- Alignement DEM / horizon local vs azimut astronomique.

### Suivi

- [ ] Écart altitude Andromède vs Stellarium ramené à ~1° (ou mieux) sur cas de test connu.
- [ ] Vérifier azimut 356° sur le même cas.
- [ ] Documenter le réglage réfraction (ON/OFF) pour comparaison fair avec Stellarium.
- [ ] Cas de non-régression : objet bas (alt ~5–15°) + azimut connu.

### Notes internes

Premier retour en partie déjà corrigé — préciser ici ce qui a changé quand c’est clair (formule, epoch, réfraction, etc.).

---

## 2. Longueur du tracé Soleil / Lune (spot lointain)

| | |
|---|---|
| **Auteur** | [miguel_claro](https://www.instagram.com/miguel_claro/) |
| **Source** | Instagram / DM |
| **Date** | (à préciser) |
| **Statut** | À faire — tu as promis de le traiter |

### Problème

Le tracé (path) du Soleil / de la Lune est **trop court** quand on vise un spot **loin** du point de vue.

- Depuis le spot sélectionné, la ligne ne s’étend pas assez pour matcher une composition lointaine.
- Effet zoom : les arcs **paraissent plus longs en dézoom**, mais **raccourcissent au zoom** — le rendu / clipping dépend du FOV, pas seulement d’une longueur angulaire fixe utile.

Citation synthétique : *« increasing the length of the sun and moon path… when you try to match a spot farway the line is very short »* · *« They seem larger only if zoom out but when zoom in they shorten »*.

### Pourquoi ça compte

Planifier un alignement Soleil/Lune avec un relief lointain demande de **voir** le path jusqu’au cadre utile, même zoomé. Un path qui “mange” au zoom force à dézoomer et perd la précision de placement.

### Suivi

- [ ] Allonger le path Soleil / Lune (plus d’arc / plus loin en azimut–altitude depuis le spot / POV).
- [ ] Comportement stable au zoom-in : la ligne ne doit pas “disparaître” / se raccourcir de façon gênante quand on cadre un détail lointain.
- [ ] Vérifier phone / laptop / desktop (lisibilité du stroke + longueur utile).

### Notes internes

Réponse déjà donnée à l’utilisateur : *« I will try to do this today »* + notif une fois fait.

---

## 3. Ciel de nuit qui blanchit / jaunît (terrain view)

| | |
|---|---|
| **Auteur** | [michaelstevenharris](https://www.instagram.com/michaelstevenharris/) |
| **Source** | Instagram |
| **Date** | (à préciser) |
| **Statut** | À investiguer |

### Problème

Après un moment en **terrain view** (vue immersive / terrain), le ciel de nuit devient **lavé, jaunâtre / blanchâtre** : les étoiles (et le détail du ciel) ne se voient plus.

- Se produit **même sans changer l’heure** ni toucher aux contrôles.
- L’utilisateur n’est pas sûr que ce soit généralisé (*« not sure if it only happens to me »*).

Citation : *« after a little while in the 'terrain view' the night sky seems to turn a washed out yellowy/white and you can't see the stars etc. It happens even if I don't change the time or anything on the screen. »*

### Pourquoi ça compte

Le mode nuit / immersion est le cœur du produit pour l’astro. Un ciel qui “brûle” après idle = session inutilisable sans refresh.

### Pistes / causes possibles (à valider)

- Accumulation / drift d’un uniform (soleil, twilight, exposure, haze, light pollution) qui ne se met plus à jour correctement.
- Texture / FBO / sky material qui dérive ou se réutilise mal après un moment (cache, mip, tone mapping).
- Timer / clock qui avance en silence malgré “pas de changement UI”, ou un effet jour qui fuit dans le pass nuit.
- GPU / driver spécifique (à confirmer si repro multi-device).

### Suivi

- [ ] Reproduire : ouvrir terrain view de nuit, ne rien toucher, attendre (durée ?).
- [ ] Noter device / navigateur / OS de l’auteur si possible.
- [ ] Fix + non-régression (ciel nuit stable après N minutes idle).
