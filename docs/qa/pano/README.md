# Panoramas en vue projetée

Le spot des captures initiales est inconnu. Elles indiquent 822 m, le 16 mai 2026 à 02 h 42. Les contrôles ci-dessous utilisent le composant PhotoFrameOverlay sur fond uni, sans dépendance au terrain, à l’heure ou au spot. Ils isolent les cadres blancs, le masque sombre hors couverture et le vert des recouvrements entre voisins.

## Reproduction

Pour retrouver la grille dans l’éditeur, ouvrir Pano puis Éditer le panorama, Prises de vue et Couverture. Réglages du banc de test des cadres en plein format, 35 mm portrait, 9 colonnes × 2 rangées, 40 % de recouvrement. Les captures de cette section isolent les cadres et le recouvrement dans le composant de test. Pour les captures, la fenêtre Chromium mesure 1080 × 540 à 3 px/° ou 390 × 844 à 1,083 px/°. Le zoom correspond à la largeur d’un tour en projection équirectangulaire. La focale reste fixe. Chaque ligne reprend ces réglages sauf indication contraire.

| Projection | Manipulation | Défaut et résultat attendu |
|---|---|---|
| Mercator, cylindrique | Viser 157° à +37°, puis 173° à +70°. Masquer également cadres et recouvrement pour isoler le masque. | À +70°, les 25 recouvrements disparaissaient et le masque formait des dents. Les 25 intersections restent présentes jusqu’au bord visible. Vérification symétrique à −70° en Mercator. |
| Équirectangulaire | Reprendre 173° à +70°. Puis verrouiller à 180° et 0° et regarder vers 0°. | Huit recouvrements manquaient en haut. Un cadre traversant la couture doit se répartir sur les deux bords sans trait ni remplissage au centre. |
| Rectilinéaire | Verrouiller à 90° et 0°, regarder vers 0°. | La partie visible du cadre central doit atteindre le bord droit même si un coin passe derrière la caméra. |
| Stéréographique et Panini | Verrouiller à 179°, 180° ou 181°, altitude 0°. Regarder vers 0°. | Le centre devenait vert dans certaines orientations. Il doit rester sombre. |
| Mercator | Depuis l’horizon, glisser de 210 px vers le bas puis dézoomer de 10 % autour de (500, 220). Continuer jusqu’au zoom minimum. | La hauteur sous le pointeur changeait. Elle reste stable hors butée. Un nouveau dézoom en butée ne doit plus déplacer la vue inclinée. |
| Choix automatique | Sans préférence enregistrée, ouvrir à l’horizon puis faire passer le haut du plan au-delà de 80° et revenir. | Le code recalculait la projection pendant le geste et réinitialisait le zoom. Le choix automatique est désormais fixé à l’ouverture. Ce chemin reste à confirmer dans la vue immersive complète. |
| Équirectangulaire | Glisser verticalement jusqu’en butée dans chaque sens. | La visée pouvait dépasser ±90°. Elle s’arrête aux pôles. |

## Captures

Mercator à +70° [avant](avant.png), [après](mercator.png) et [sur mobile](mobile.png). Le haut de la bande correspond à +80°. Au-delà, Mercator est volontairement coupée dans l’application. Les zones couvertes par une seule photo restent sans vert.

Même plan à +70° en [équirectangulaire](equi.png), [stéréographique](stereo.png) et [rectilinéaire](recti.png). Les différences de forme sont normales. Le nombre d’intersections entre photos voisines reste identique.

Vue opposée au plan en [équirectangulaire](couture.png) et en stéréographique [avant](oppose-avant.png) et [après](oppose.png).

## Analyse et aperçu

Dans **Pano**, choisir **Éditer le panorama**. Les quatre étapes partagent le même plan de prise de vue. **Retour au plan** ou Échap annulent les modifications. **Valider** enregistre les réglages et revient à la vue 3D.

- [Couverture](coverage-editor.png) compte toutes les prises dont le capteur voit une direction. Le rouge indique les zones vides dans le rectangle englobant, y compris ses coins. L’orange indique une prise, le vert deux et le bleu au moins trois.
- [Recadrage](crop-editor.png) montre le plus grand rectangle de cellules couvertes dans la projection choisie. Une marge à l’intérieur des prises limite le risque de retenir des bords incertains. La grille d’analyse, de 160 à 640 cellules sur son grand côté, reste indépendante du zoom. Les dimensions angulaires sont approximatives et le rapport largeur sur hauteur concerne l’image projetée.
- [Aperçu](preview-editor.png) affiche la simulation WebGL recadrée, sans cadres ni repères. La distorsion de l’objectif, le calage réel de l’assemblage et le mouvement des étoiles entre les poses ne sont pas simulés.
- [Optimiser](opt-editor.png) permet de comparer les plans de la grille initiale avant de confirmer. L’algorithme teste le retrait de prises intermédiaires au-delà de 45° d’inclinaison absolue. Il garde les extrémités, vérifie l’intersection des capteurs entre nouveaux voisins horizontaux et conserve les cellules du recadrage, y compris une double couverture lorsqu’elle existait avec marge. Les bords extérieurs peuvent changer.
- Après retrait de prises, **Valider** verrouille le cadrage et numérote les prises retenues. Déplier [Vues par ligne](review-optimized.png) dans le panneau pour lire leurs angles. **Rétablir la grille** réactive toutes les prises. Modifier la focale, la hauteur, le recouvrement ou la géométrie de grille invalide les suppressions si les paramètres ne correspondent plus.

Contrôle de référence avant regroupement des outils, Chromium WebGL sur terrain plat à 45,9813° N, 6,8878° E, sol à 2 352 m, le 16 mai 2026 à 00 h 42 UTC. Vues de 1 152 × 760 et 390 × 844. Les ressources externes ont été neutralisées dans le banc de test. Le glissement de 60 px vers le bas en six étapes depuis +70° a conservé la projection Mercator et l’échelle de 3,2 px/°. Le test a ensuite ramené la visée à 173° et +70°.

| Mesure | Grille de départ | Proposition appliquée |
|---|---:|---:|
| Vues à +86,3° | 9 | 3 |
| Vues à +53,7° | 9 | 9 |
| Durée, pose 20 s et intervalle 30 s | 8 min 50 s | 5 min 50 s |
| Recadrage estimé en Mercator | 220,5° × 52,4° | 220,5° × 52,4° |

Après restauration de la grille, choisir la projection équirectangulaire permet de voir le zénith. Le recadrage estimé passe à 219,4° × 63,0°. L’onglet **Couverture** signale les risques de coupure sans suggérer de changement de projection.

## Orientation et recadrage

Les quatre étapes occupent le bandeau supérieur. Les réglages de l’outil actif apparaissent à gauche sur ordinateur et sous l’image en portrait sur téléphone. [Aperçu](preview-editor.png) libère toute la largeur. Les flèches du bandeau permettent d’annuler et de rétablir les modifications du brouillon, également avec Ctrl+Z et Ctrl+Maj+Z. Un glissement correspond à une seule modification.

La barre inférieure affiche les prises et la durée. Sur ordinateur, les dimensions indiquées sont celles du recadrage retenu. Le bouton Ajuster rétablit le cadrage à 100 %. Utiliser la molette ou les touches + et − de la barre pour examiner les détails. L’outil de déplacement permet de faire glisser la vue agrandie sans modifier l’orientation. La grille des tiers s’aligne sur le rectangle pendant le recadrage.

Dans **Couverture**, les pourcentages utilisent comme référence le rectangle englobant les prises projetées, coins vides compris. Ils représentent des surfaces dans l’image projetée, et varient donc avec la projection. Les contours des photos restent vectoriels au zoom.

Dans Assemblage → [Projection](oriented.png), glisser sur le ciel ou saisir un azimut et une inclinaison. Les prises restent fixes, même sans verrouillage. Le relâchement conserve l’échelle et le centre projeté. Maintenir Espace et glisser pour déplacer la vue, ou double-cliquer sur un point pour en faire le centre de projection. **Centrer sur le cadrage** aligne l’axe sur le plan. Pour Mercator, cylindrique et équirectangulaire, **Horizon droit** rétablit la projection horizontale. Mercator horizontale est limitée ici à ±80°. Tourner l’axe peut ainsi rendre visible le zénith.

Dans **Recadrage**, tirer un coin puis déplacer le rectangle. Seules les cellules entièrement couvertes sont acceptées. **Recadrage auto** retrouve le plus grand rectangle calculé. Une modification de projection ou d’orientation relance le recadrage automatique.

## Composer et préparer deux séries

Dans la [carte Pano](new-pano-card.png), utiliser la petite icône rectangulaire à côté des rangées puis [tirer une diagonale](draw-3d.png) sur la vue 3D. Le tracé renseigne les colonnes et les rangées de la grille standard en utilisant la focale, l’orientation du capteur et le recouvrement de la carte. Au relâchement, le rectangle reste visible avec les tuiles proposées. Tirer un coin ou un bord pour [ajuster le rectangle](draw-adjusted.png), glisser à l’intérieur pour le déplacer et commencer à l’extérieur pour en tracer un autre. Les tuiles suivent les ajustements. Le réticule blanc indique l’axe calculé de la grille. **Valider et centrer** retire le rectangle, verrouille la grille et [oriente la vue 3D](draw-centered.png) sur cet axe, sans roulis ni changement de zoom. La caméra reste limitée à ±85° en inclinaison. Les boutons + et − restent utilisables. Échap ou **Annuler** abandonne le geste. Si une séquence personnalisée est active, le tracé en conserve les réglages et ajuste la zone angulaire à couvrir. Le recadrage final est recalculé.

Le calcul teste d’abord une photo centrée sur la direction du milieu du rectangle. Il compare ensuite les grilles régulières par nombre de prises croissant, autour du centre visuel et du centre angulaire, en gardant le pas correspondant au recouvrement. Pour vérifier le cadre, il teste les quatre limites optiques de chaque capteur et subdivise les zones à cheval sur plusieurs photos. La recherche interactive est limitée à 96 prises et à deux rangées et colonnes supplémentaires dans le calcul du budget. Si aucune couverture complète n’est démontrée, la grille nominale reste proposée avec **Couverture à vérifier**.

Cas de régression [près du zénith](draw-zenith.png) sur terrain plat, visée 218° à +75°, stéréographique 90° vertical, 1 300 × 800, plein format portrait 35 mm et 34 % de recouvrement. Dessiner 242 × 231 px au centre. L’ancienne estimation par étendue d’azimut donnait 7 × 1. Une seule photo couvre le cadre. Les coordonnées du spot à 1 393 m et la focale de la capture d’origine sont inconnues.

Ouvrir le cadenas pour suivre la visée, puis le refermer pour fixer la grille à son nouvel emplacement. Le contrôle WebGL vérifie le suivi à 42°, le verrouillage à 78° et la stabilité lorsque la visée passe à 110°. Il compare aussi le même rectangle à 70 % et à 5 % de recouvrement.

1. Ouvrir [Assemblage](editor.png) depuis la carte Pano. Les trois onglets sont Assemblage, Prises de vue et Aperçu. Le dessin du cadre se fait uniquement dans la vue 3D.
2. **Modifier le cadrage en 3D** enregistre les réglages en cours et ouvre le dessin. Annuler le dessin garde le cadre précédent. Valider le dessin remplace le cadre et recalcule les tuiles. Vérifier la conservation des focales de 35 mm pour le ciel et 24 mm pour le sol à la réouverture.
3. Dans Prises de vue, activer [Séparer le ciel et le sol](split.png). Les cadres sont bleus pour le ciel et verts pour le sol. Ajuster l’horizon et la largeur de raccord en degrés. **Suivre le relief** utilise les 360 échantillons du profil calculé par le moteur de terrain. En l’absence de profil, la référence est l’horizon horizontal. Les boutons de série masquent uniquement les repères.
4. Dans **Assemblage**, choisir la projection puis régler le recadrage. La résolution est indicative, sur la base de 24 MP par défaut, de la plus courte focale active et de l’échelle centrale de la projection. Elle ne tient pas compte des pertes d’assemblage.
5. Dans [Prises de vue](shooting.png), régler séparément les focales, poses, intervalles et dates en UTC. Par défaut, le sol commence une heure avant le ciel. Un avertissement signale le chevauchement temporel des séries. Le temps total additionne les durées des séries sans les pauses. La simulation permet de parcourir les instants de la série. Le suivi équatorial est une consigne exportée, sans pilotage de monture.
6. Contrôler la [couverture](split-coverage.png). Le plan réserve une marge pour la courbure des bords des capteurs et utilise la grille choisie par série, limitée à 720 prises au total. Le nombre de prises reste une estimation prudente. Les rangées alternent de sens par défaut. Le CSV reprend les séries par heure de départ, avec la position, les angles, la focale, la pose, l’intervalle et le suivi.
7. L’[aperçu](split-preview.png) combine deux rendus WebGL aux heures de départ en pondérant le raccord autour de la ligne d’horizon. Il ne simule ni les variations de luminosité pendant chaque pose ni le mouvement de la monture. **Valider** conserve les réglages et reporte les cadres et les numéros dans la [vue 3D](split-3d.png). **Retour au plan** abandonne le brouillon.

Le banc de test utilise le terrain plat. Le sol noir des captures est propre à cette scène. Le test vérifie les angles au passage du nord et du sud, les rangées en serpentin, le contenu de la fiche CSV et la transparence du masque de raccord. Les tests de calcul couvrent aussi un profil de relief synthétique. Le relief du spot des captures initiales reste à vérifier.

## Validation

Lancer `node scripts/qa-pano-editor.mjs` à la racine avec Chromium Playwright installé. Le test utilise la vue immersive et le moteur WebGL sur terrain plat, sans ressources externes, au même point et à la même heure que le contrôle de référence. Sur 1 300 × 800, faire glisser la vue à 125 % en Mercator puis en stéréographique. Comparer les décalages, les angles et l’échelle au relâchement, vérifier le déplacement avec Espace et annuler. Vérifier le retour à Mercator. Centrer à +70°, optimiser, réduire le cadre par le coin supérieur gauche, prévisualiser et valider. Vérifier les dimensions du cadre à la réouverture. En [390 × 844](phone-editor.png), faire glisser successivement les six projections et quitter par Échap. Aucune erreur console observée.

Les tests de `panoStripCoverage`, `panoAnalysis` et `panoOblique` couvrent les cadres, les recouvrements, les recadrages décentrés, les pôles, les limites et la couture. La suite `npm test` passe avec 713 tests. La compilation `npm run build` réussit avec un avertissement de taille de bundle. Le relief réel et la fluidité sur appareil physique restent à contrôler.

## Comparer les trois grilles sans roulis

Dans la [carte Panorama](pano-strategies.png), choisir successivement chaque ligne. Scène de test à 45,9813° N, 6,8878° E, le 16 mai 2026 à 00 h 42 UTC, terrain plat, visée à 173° et +70°, stéréographique 3D, fenêtre de 1 300 × 800. Régler le plein format en portrait, 35 mm, 9 colonnes de base et 2 rangées, 40 % de recouvrement, pose de 20 s et intervalle de 30 s.

| Grille | Haut + bas | Prises | Durée | Gain |
| --- | --- | ---: | ---: | ---: |
| Régulière | 9 + 9 | 18 | 8 min 50 s | — |
| Adaptative | 4 + 9 | 13 | 6 min 20 s | 2 min 30 s |
| Optimisée | 4 + 6 | 10 | 4 min 50 s | 4 min |

Les rangées gardent leurs hauteurs et leurs azimuts extrêmes. L’adaptative limite le pas selon la latitude la plus proche de l’horizon dans chaque bande. L’optimisée essaie aussi des pas plus larges. Les deux vérifient la couverture de la bande et le recouvrement horizontal des capteurs pour les rangées réduites. Les contours extérieurs des tuiles peuvent changer. Le dessin vérifie le rectangle avec les positions retenues. Une grille optimisée peut conserver toutes les prises.

Dans l’éditeur, ouvrir Prises de vue puis [Vues par ligne](pano-shot-rows.png). Vérifier les quatre vues à +86,3° et les six vues à +53,7°. Vérifier les dix lignes de la liste de prises en grille optimisée et la durée de 4 min 50 s. Les durées additionnent les séquences ciel et sol sans inclure le temps d’attente entre elles. Elles supposent que la monture est prête à chaque déclenchement. Les tests de panoRows couvrent aussi la restauration des réglages, les cadences séparées, les rangées au nadir et le tour complet.
