# Sphere — Pistes d’évolution hors bâtiments

Note de reprise du 18 décembre 2026 · Code examiné à la révision `eea430e`

Ces pistes sont à reprendre après le chantier des bâtiments. L’ordre proposé reflète leur intérêt pour la planification photographique et astrophotographique. Aucune mise en œuvre n’est décidée. Les gains de performances restent à mesurer.

## Principes à conserver

- Faire évoluer progressivement Three.js, MapLibre, Mapterhorn et l’imagerie satellite en place. Préserver les calculs astronomiques, la météo, la pollution lumineuse, les panoramas et les captures.
- Conserver la couverture mondiale et un mode fluide sur mobile. Éviter toute nouvelle dépendance payante, soumise à un quota bloquant ou nécessitant un abonnement.
- Distinguer ce qui est mesuré, calculé ou simplement simulé. Un effet visuel ne doit pas modifier silencieusement les horaires ou la visibilité.
- Réutiliser les algorithmes éprouvés après vérification des licences du code, des données et des ressources graphiques.

## 1. Premier sujet à reprendre — cohérence des horizons

**Question à trancher** — Pour un même trépied, un même instant et un même azimut, le relief affiché, les horaires corrigés du relief et la recherche d’alignements donnent-ils des résultats compatibles ?

Deux méthodes coexistent pour des usages différents. Leur différence de résolution est justifiée. La convention de réfraction terrestre mérite une vérification indépendante.

| Comportement observé | Profil général | Recherche d’alignements |
|---|---|---|
| Usage | Horaires de lever et coucher avec relief dans le panneau cartographique, filtrage de repères de constellations en panorama | Recherche ciblée autour de l’azimut du sujet |
| Azimut | 360 valeurs interpolées, pas de 1° | Secteur à pas maximal de 0,05° |
| Distance | Départ à 30 m, progression de 6 %, plafond de 150 km | Balayage à partir de 1 m, pas maximal de 250 m, jusqu’à 300 km, raffinement possible près du sujet |
| Courbure du terrain | Correction avec coefficient de réfraction terrestre k = 0,13 | Courbure géométrique dans la fonction de hauteur du terrain |

**Points d’entrée dans le code**

- [terrainHorizonProfile.ts](../src/terrainHorizonProfile.ts) — `terrainAltitudeDeg`, `computeHorizonProfile` et `horizonAltitudeAt`.
- [useDockSkyOverlay.ts](../src/useDockSkyOverlay.ts) — utilisation du profil dans `reliefCrossingUtcMs` pour les horaires.
- [ImmersiveView.tsx](../src/ImmersiveView.tsx) — `horizonProfile` vers la ligne 2963, préparation des alignements vers 3574 et filtrage des repères vers 4197.
- [alignmentSearch.ts](../src/alignmentSearch.ts) — `sampleAlignmentHorizon` et interpolation lors de la recherche.
- [localTerrainMesh.ts](../src/localTerrainMesh.ts) — `earthCurvatureDropM` et `sampleTerrainY`.

À 100 km, la différence théorique entre les deux termes de courbure vaut environ 102 m, soit 0,058° à faible élévation ou environ 12 % du diamètre apparent de la Lune. Ce calcul isole une seule variable. Il ne démontre aucune erreur sur un horaire réel. Par ailleurs, une aiguille rocheuse de 3 m de large à 1 km couvre environ 0,17° et peut échapper au profil à 1°.

### Protocole avant toute correction

1. Verrouiller position, hauteur d’œil, source du relief, qualité et azimut. Comparer les deux méthodes sur un plan, une crête fine et un sommet lointain.
2. À échantillonnage identique, isoler l’effet de k. Puis, à courbure identique, faire varier le pas angulaire, le pas radial et la portée.
3. Suivre séparément la réfraction terrestre et la réfraction astronomique appliquée aux astres. Vérifier les conversions entre altitude physique et coordonnées de rendu, notamment lorsque le trépied s’éloigne du centre du terrain.
4. Comparer la silhouette rendue, l’heure prévue et le résultat d’alignement sur quelques photographies datées et géolocalisées. Consigner les écarts en degrés et en temps pour chaque trajectoire.
5. Si un écart gênant est confirmé, harmoniser la convention physique et tester un raffinement local autour du Soleil et de la Lune. Conserver le profil léger à 360° pour les usages généraux.

**Critère de décision** — expliquer les écarts résiduels et vérifier qu’une correction améliore les cas de référence sans doubler une réfraction déjà appliquée. En l’absence d’écart significatif, documenter les conventions et conserver les deux méthodes.

## 2. Pistes classées par priorité

Les efforts sont relatifs. Faible correspond à une modification locale, moyen à une évolution touchant plusieurs composants et élevé à un prototype nécessitant des mesures ou des validations approfondies.

| Rang | Piste et bénéfice attendu | Premier essai | Effort et coût à surveiller |
|---|---|---|---|
| 1 | Cohérence des horizons et des horaires | Suivre le protocole ci-dessus | Faible pour le diagnostic, correction à chiffrer |
| 2 | Détail adapté à la focale pour les crêtes au téléobjectif | À 600 mm, privilégier les tuiles dans le cadre et comparer avec le détail ciblé existant | Élevé, réseau et mémoire à budget constant |
| 3 | Perspective atmosphérique pour distinguer les plans montagneux | Faire varier contraste et couleur avec la distance, le Soleil et la visibilité météo | Moyen à élevé, coût GPU et risque de double brume |
| 4 | Réduire le travail GPU hors champ | Découper un anneau lointain en secteurs et mesurer le rejet selon la projection | Élevé, arbitrage entre triangles évités et appels de rendu |
| 5 | Transitions plus douces entre niveaux de détail | Interpoler les hauteurs aux raccords lors du passage de l’aperçu au terrain final | Moyen, faible coût GPU attendu, stabiliser avant capture |
| 6 | Heure des premiers rayons sur un sommet | Calculer l’horizon depuis le sommet choisi dans la direction du Soleil | Moyen à élevé, calcul ponctuel en arrière-plan |
| 7 | Reflets du Soleil et de la Lune sur l’eau | Tester une bande de reflet sur un lac identifié, modulée par le vent | Élevé, masque d’eau, altitude du lac et coût GPU |
| 8 | Qualité réelle du relief sous le réticule | Afficher distance, altitude, zoom obtenu, repli parent et source probable | Faible à moyen, métadonnées à qualifier |
| 9 | Captures plus nettes | Accumuler plusieurs images à temps et caméra figés, comparer crêtes et étoiles | Moyen, mémoire et attente à la capture |
| 10 | Horizon personnel calibré | Aligner un panorama sur deux repères connus et conserver un masque daté par trépied | Élevé, précision du calage et parallaxe |
| 11 | Marge de déplacement autour d’un alignement | Échantillonner une grille locale et afficher les positions et horaires compatibles | Élevé, calcul en worker, accès physique au lieu inconnu |
| 12 | Ombres dynamiques du relief | Tester une ombre locale stabilisée et comparer au calcul ponctuel d’éclairement | Très élevé, passes GPU supplémentaires |
| 13 | Végétation de proximité | Tester des instances à densité réglable, avec désactivation mobile | Moyen, surdessin et doublons avec la canopée du relief |
| 14 | Scénario de neige saisonnière | Moduler le matériau selon altitude, pente et exposition avec mention « simulation » | Moyen, faible coût GPU attendu, enneigement réel inconnu |
| 15 | Ponts et points de vue en hauteur | Distinguer quai et tablier avec altitude réglable du trépied | Moyen à élevé, géométrie locale et hauteur incertaine |

### Trois idées à garder en tête

- **Premier rayon sur un sommet** — Le point de calcul est le sujet photographié. Distinguer le premier contact solaire, l’éclairage complet du disque et la lumière effectivement reçue sous les nuages. Cette fonctionnalité peut être étudiée avant les ombres 3D à grande distance.
- **Horizon personnel** — Commencer par une superposition visuelle. Réserver son éventuelle utilisation dans les calculs à une option explicite après validation du calage. Invalider le masque si la position ou la hauteur de l’œil change sensiblement.
- **Marge de déplacement** — Afficher une zone compatible avec le cadrage et la tolérance temporelle. Tester sa sensibilité à une erreur de position GPS ou de hauteur du trépied. Ne pas déduire qu’une position est accessible.

## 3. Autres idées utiles pour l’ergonomie et le moteur

- **Navigation** — amortir l’approche du sol en déplacement libre. En visée verrouillée, laisser l’utilisateur décider de déplacer le trépied.
- **Repérage reproductible** — enregistrer heure UTC, optique, hauteur, couches, qualité, provenance et révision du terrain avec le cadrage. Prévoir l’omission des coordonnées privées lors du partage.
- **Lecture du relief** — proposer des courbes de niveau adaptées au pas réel des données et une sonde au clic comparant surface dessinée et altitude source. Une maille plus fine ne crée aucune information supplémentaire.
- **Éclairage** — conserver un vecteur solaire commun au ciel et au sol. Distinguer la simulation lumineuse d’une exposition de repérage facilitant la lecture de nuit.
- **Budget de rendu** — mesurer le coût de chaque passe, désactiver les passes inutilisées et prioriser les données visibles sans affamer les calculs hors écran. Vérifier le coût du tampon conservé pour les vignettes avant de changer ce mécanisme.

## 4. Où reprendre les recherches

Les références externes sont figées sur les révisions consultées. Elles servent à retrouver les techniques étudiées. Leur présence ici n’implique aucune installation.

| Sujet | Dans Sphere | Référence externe |
|---|---|---|
| Détail ciblé, niveaux de détail et visibilité | [localTerrainMesh.ts](../src/localTerrainMesh.ts), [targetTerrain.ts](../src/targetTerrain.ts) | [iTowns, taille projetée](https://github.com/iTowns/itowns/blob/0815003/packages/Main/src/Layer/TiledGeometryLayer.js#L436), [geo-three, seuils distincts de subdivision et simplification](https://github.com/tentone/geo-three/blob/0ae6f86/source/lod/LODFrustum.ts#L41) |
| Raccord des anneaux | [localTerrainMesh.ts](../src/localTerrainMesh.ts) | [Streets GL, interpolation des hauteurs](https://github.com/StrandedKitty/streets-gl/blob/2412c8e/src/resources/shaders/terrainRingHeight.frag#L54) |
| Atmosphère et lumière | [atmosphereSky.ts](../src/atmosphereSky.ts), [viewfinderWeather.ts](../src/viewfinderWeather.ts) | [Three Geospatial, perspective aérienne](https://github.com/takram-design-engineering/three-geospatial/blob/b012ad0/packages/atmosphere/src/AerialPerspectiveEffect.ts#L487), [lumière solaire](https://github.com/takram-design-engineering/three-geospatial/blob/b012ad0/packages/atmosphere/src/SunDirectionalLight.ts#L59) |
| Eau et ombres | [localTerrainMesh.ts](../src/localTerrainMesh.ts), [ImmersiveView.tsx](../src/ImmersiveView.tsx) | [Streets GL, normales de l’eau](https://github.com/StrandedKitty/streets-gl/blob/2412c8e/src/resources/shaders/terrain.frag#L154), [ombres en cascades](https://github.com/StrandedKitty/streets-gl/blob/2412c8e/src/app/render/passes/ShadowMappingPass.ts#L78) |
| Provenance et précision | [TerrainQualityDialog.tsx](../src/TerrainQualityDialog.tsx), [mapterhornSafeDem.ts](../src/mapterhornSafeDem.ts) | [Mapterhorn, sources visibles](https://github.com/mapterhorn/mapterhorn/blob/7540754/website/examples/attribute-visible-sources/example.html#L121), [couverture](https://mapterhorn.com/coverage/) |
| Navigation et partage | [ImmersiveView.tsx](../src/ImmersiveView.tsx), [immersiveMapDock.ts](../src/immersiveMapDock.ts) | [iTowns, collisions](https://github.com/iTowns/itowns/blob/0815003/packages/Main/src/Controls/GlobeControls.js#L423), [Open 3D Terrain Map, état des couches](https://github.com/kosteck/open-3d-terrain-map/blob/dd67c7d/index.html#L841) |
| Végétation et ponts | [localTerrainMesh.ts](../src/localTerrainMesh.ts) | [three-map-terrain, instances](https://github.com/whidrubeld/three-map-terrain/blob/95d1a17/src/layers/vegetation/vegetation.ts#L516), [profil de tablier](https://github.com/whidrubeld/three-map-terrain/blob/95d1a17/src/layers/roads/bridges.ts#L312) |

## 5. Comment évaluer une piste à la reprise

Choisir un seul essai à la fois et vérifier d’abord ce qui a changé depuis la révision de référence. Conserver un cadrage témoin avec mêmes coordonnées, heure, météo, focale et qualité. Comparer sur ordinateur et mobile, cache froid puis chaud.

- **Précision** — consigner les écarts angulaires, horaires et éventuelles données manquantes.
- **Aspect visuel** — comparer une crête au téléobjectif, une vallée au crépuscule et un panorama étoilé. Contrôler particulièrement les silhouettes pendant les transitions.
- **Fluidité** — relever le temps de trame au 95e percentile, le délai de chargement, les appels de rendu, les octets transférés et la mémoire après plusieurs déplacements.
- **Décision** — retenir l’amélioration si son bénéfice est reproductible et si les modes existants restent fiables. Documenter les limites observées avant de passer à la piste suivante.
