# Eau en immersion — étude du 20 décembre 2026

## Intégration dans Sphere

En immersion 3D, ouvrir **Réglages scène → Paysage → Eau**. Le mode automatique est actif par défaut. Les lacs et baies abritées utilisent le miroir D à 25 % de résolution, avec une intensité de 85 %. En mer ouverte et sur les rivières, le ciel est diffus. La classification reste approximative et le menu permet de la corriger. Le vent est manuel et le sable mouillé est à zéro par défaut. Le réglage du sable simule une surface humide sans prédire les marées.

Les choix sont mémorisés et les liens partagés incluent `waterView=1.auto.3.110.35.85.0.25` (activation, type, vent, direction, rugosité, intensité, sable et résolution). Sur mobile le miroir est plafonné à 25 % et 480 px. Lors de petits mouvements, la vue précédente est reprojetée pour espacer les rendus du miroir.

### Vérification sur appareils

Mesures à Annecy sur 100 images en rotation de ±6°, terrain en qualité basse. Le deuxième passage avec eau force le mode baie et le sable à 65 %. Les clés JSON correspondantes sont `on` pour la détection automatique et `auto` pour la baie forcée.

| Appareil et tampon de rendu | Sans eau | Automatique | Baie forcée |
| --- | ---: | ---: | ---: |
| [Pixel 9 Pro, Mali-G715](eau/pixel/results.json), 639 × 1242 | 60 i/s | 57 i/s | 56,7 i/s |
| [RTX 5070](eau/desktop/results.json), 1440 × 900 | 60 i/s | 60 i/s | 60 i/s |

Sur le Pixel, les 1 % d’images les plus lentes correspondent à 56,5, 33,2 et 39,2 i/s respectivement. Ce bref essai ne mesure pas la chauffe. Le temps GPU, indisponible sur le téléphone, passe de 3,49 à 4,48 ms sur ordinateur en automatique.

- Sur Pixel, comparer [sans eau](eau/pixel/off.png) et [avec eau](eau/pixel/on.png), puis voir les [réglages tactiles](eau/pixel/advanced.png).
- De nuit à Annecy, comparer [sans pollution lumineuse](eau/pixel/night0.png) et [avec pollution lumineuse](eau/pixel/night1.png). Le halo local est désactivé pour isoler la contribution du ciel.
- À Vestrahorn, comparer [sable sec](eau/pixel/dry.png) et [sable à 90 %](eau/pixel/sand.png). La détection indique « Baie abritée ».
- Sur ordinateur, le [panorama rouvert par lien](eau/desktop/pano.png) conserve le type forcé et le sable à 65 %. Les fichiers exportés restent à contrôler.

Les [tests de scènes](eau/pixel/scenes.json) ont relevé des réponses HTTP 400 d’Open-Meteo et 404 de Mapterhorn en Islande. Les captures permettent de juger les reflets sans garantir la couverture du relief. Les essais utilisent le build instrumenté et le script scripts/water-native.mjs. Le build normal exclut le panneau de diagnostic.

Les sections suivantes documentent le prototype historique. Les liens du laboratoire nécessitent le serveur de développement.

## Vestrahorn

[Lagune en Auto](http://127.0.0.1:5180/?water=1&lab=1&spot=vestrahorn) · [Plage à 90 %](http://127.0.0.1:5180/?water=1&lab=1&spot=stokksnes&wet=90). Les cadrages visent le nord depuis deux points distincts. Dans chaque comparaison le trépied reste fixe. La variante règle le rendu et **Type d’eau** force le comportement des surfaces déjà cartographiées sans en modifier l’altitude. Garder la variante Auto ou D pour voir le miroir.

| Plage sèche | Humidité 50 % | Humidité 90 % |
|---|---|---|
| ![Sec](eau/bay-stokksnes.png) | ![Humide](eau/bay-damp.png) | ![Mouillé](eau/bay-wet.png) |

| Lagune automatique, calme | Mer ouverte forcée | Baie à 10 m/s |
|---|---|---|
| ![Baie](eau/bay-vestrahorn.png) | ![Mer](eau/bay-sea.png) | ![Vent](eau/bay-wind.png) |

La détection utilise les quatre tuiles existantes. Depuis le point marin échantillonné le plus proche, 48 rayons sondent le masque tous les 20 m jusqu’à 1,1 km. Une direction sans données reste ouverte. Au moins 55 % de directions interrompues et une ouverture continue de 160° au maximum déclenchent le mode baie. Ce sont des seuils exploratoires. À Stokksnes les deux vues donnent 75 % et 69 % de directions abritées contre 23 % à la pointe du Raz. Ce pourcentage décrit la géométrie des côtes et ne mesure pas la force du vent. La classification reste commune à la zone chargée.

Le [masque ocre](eau/bay-mask.png) provient des polygones de plage de VersaTiles. Les surfaces en eau ont priorité. Le curseur assombrit les zones basses et ajoute une réflexion irrégulière dépendant de l’angle, atténuée entre 2,5 et 4 m d’altitude. Le même miroir plan sert à la baie et à la pellicule d’eau. Il ne reproduit pas les pentes locales du sable. L’humidité est une hypothèse visuelle, sans prévision de marée ni observation satellite instantanée. Elle est nulle par défaut hors lien de démonstration.

[Banc de test](../scripts/water-bay.mjs) · [Mesures](eau/bay.json) · [Panneau](eau/bay-panel.png). Lancer `node scripts/water-bay.mjs` avec le serveur local sur le port 5180.

## Mise à jour du prototype · mode Auto

Le laboratoire démarre maintenant sur **Auto**. Le reste du rapport conserve les mesures du premier prototype. Elles ne chiffrent pas le coût des nouvelles passes de pollution lumineuse.

| Site de test | Détection | Rendu |
|---|---|---|
| [Annecy](http://127.0.0.1:5180/?water=1&lab=1&spot=annecy) | Lac, 447 m | [D à 25 %](eau/auto-annecy.png), [sans vent](eau/auto-wind0.png) et [à 10 m/s](eau/auto-wind10.png) |
| [Loire à Tours](http://127.0.0.1:5180/?water=1&lab=1&spot=loire) | Rivière | [Ciel diffus et courant](eau/auto-loire.png) |
| [Pointe du Raz](http://127.0.0.1:5180/?water=1&lab=1&spot=raz) | Mer, zéro moyen | [Ciel diffus et houle](eau/auto-raz.png) |

Le masque distingue désormais mer (bleu), rivière ou canal (vert) et autres plans d’eau (cyan). Le type dominant est celui du premier échantillon valide le plus proche de l’origine. Une eau générique est assimilée à un lac. Une ligne seule ne crée aucune surface. Le sens du courant suit l’ordre des points de la ligne la plus proche, avec un axe est par défaut. Ce sens et le débit ne sont pas vérifiés. Les rivières suivent le relief. En mer, le disque de secours de Sphere est volontairement abaissé de 2,5 m. Le filtre accepte maintenant ce disque et les fonds négatifs dans le polygone océanique. Les marées restent inconnues.

Le miroir de paysage est réservé aux lacs. Auto passe au ciel seul si le premier point d’eau est à 1,6 km ou plus de l’origine. Ce seuil est une approximation lors des déplacements. D permet de garder le miroir au-delà. Les vagues et la dispersion verticale augmentent avec le vent. À caméra fixe, le miroir animé est recalculé au plus toutes les 65 ms, les ondulations continuent entre deux captures. Le réglage 25 % agit sur les dimensions et le curseur Reflet sur l’intensité.

La capture inclut désormais la superposition de pollution lumineuse et, si activé et chargé, un second rendu du volume VIIRS depuis la caméra symétrique. Le relief masque la lueur derrière les sommets. La carte de diagnostic au sol et les nuages volumétriques sont exclus du reflet. [PL minimale](eau/auto-lp0.png) · [PL maximale](eau/auto-lp1.png) · [Halo local](eau/auto-halo.png). Le chargement du champ local peut prendre plusieurs dizaines de secondes. Le premier essai après 4,5 s était prématuré, le [contrôle après calcul](eau/auto-detail.json) confirme 2 124 sources et un volume actif.

À Annecy, la même zone d’eau à vent nul passe de 28,1 à 83,2 sur 255 en activant la PL du ciel. À PL maximale, elle passe de 83,2 [sans halo local](eau/auto-no-halo.png) à 108,1 [avec halo](eau/auto-halo.png). Ce sont des valeurs d’image, pas des mesures photométriques. [Journal des trois sites](eau/auto-raz-loire-annecy.json) · [Dernier contrôle du rayon de vue en mer](eau/auto-raz.json). Les erreurs Open-Meteo 400 persistent, sans erreur JavaScript ou GLSL observée.

Pour refaire le test, lancer `node scripts/water-auto.mjs` pendant que le serveur de développement tourne sur le port 5180.

## Étude initiale

**Décision proposée — garder C en option expérimentale pour les grands lacs plats.** D apporte le gain visuel le plus net à Annecy. Le miroir des montagnes donne une lecture immédiate de la composition. Sa fiabilité sur le littoral et les petits lacs est insuffisante. Aucun mode ne justifie une activation par défaut ou une promesse de prédiction photographique.

[Ouvrir Annecy en local](http://127.0.0.1:5180/?water=1&lab=1&spot=annecy) · [Choisir son spot dans Sphere](http://127.0.0.1:5180/?water=1&lab=1)

Lancer si nécessaire `npm run dev -- --host 127.0.0.1`. À la première visite, terminer ou passer l’introduction et choisir la qualité terrain si demandée. Dans la vue immersive attendre le niveau en mètres, puis utiliser le sélecteur ou **Avant / après**. A désactive le rendu. Le bouton revient au dernier mode sans toucher au cadrage. Le vent est un réglage manuel, cap de propagation depuis le nord, sens horaire. Un vent nul fige les vagues. Le masque brut montre en cyan les polygones intérieurs et en bleu la mer, y compris les zones rejetées. Les contours orange suivent le masque. Décocher les diagnostics pour comparer. Retirer les paramètres et recharger pour sortir de l’expérience.

## Comparaison à cadrage fixé

Annecy, 45,893° N, 6,158° E, au-dessus du lac, œil à 1,70 m, azimut 157°, inclinaison −6°, terrain bas, 1080 × 640. Les vagues évoluent entre les captures. Cliquer pour examiner à pleine taille.

| A · Sphere | B · Fresnel |
|---|---|
| ![Original](eau/A.png) | ![Eau simple](eau/B.png) |
| C · Ciel et astres | D · Miroir à 50 % |
| ![Ciel](eau/C.png) | ![Relief](eau/D50.png) |

| D à 25 % | D à 50 % | D à 100 % |
|---|---|---|
| ![Quart](eau/D25.png) | ![Demi](eau/D50.png) | ![Plein](eau/D100.png) |

Les pourcentages portent sur chaque dimension. À 25 %, les crêtes réfléchies perdent du détail. À cette taille, le gain de 100 % sur 50 % est faible. [Retour à A](eau/A2.png) · [Vue à 85 m](eau/high.png) · [Masque](eau/mask.png) · [Panneau étroit](eau/mobile.png).

## Peut-on placer l’eau automatiquement ?

**Les contours sont souvent disponibles. Le niveau du jour ne l’est pas.** Le test mesure la cohérence interne de deux sources, sans vérité terrain indépendante. La répétition d’une cote dans un modèle numérique de terrain (MNT) peut résulter de son traitement hydrographique. Elle ne démontre ni sa précision absolue ni une cote actuelle.

[Résultats et coordonnées](eau/sites.json) · [Sonde reproductible](../scripts/water-data.mjs). Une tuile Web Mercator z14 par site. Rasterisation paire-impaire des couches ocean et water_polygons à 512², lecture RGB Terrarium. Pixels intérieurs si les quatre voisins axiaux à trois pixels sont dans le masque, bande interne de rive sinon, bord de tuile exclu. À Annecy trois pixels font environ 10 m. Tous les polygones de la tuile sont agrégés. Les percentiles ne mesurent donc ni la pente d’un seul cours d’eau ni une erreur horizontale. Les octets sont ceux des corps décodés, pas du trafic compressé.

| Tuile | Intérieur, P5 / médiane / P95 en m | Rive P95 en m | OSM octets | Diagnostic |
|---|---|---:|---:|---|
| Annecy | 447 / 447 / 447 | 447,75 | 29 256 | Intérieur homogène, transition partielle en bordure |
| Léman | 372,125 / 372,125 / 372,125 | — | 87 | Pleine eau, aucune berge validée |
| Lac Blanc | 2172,75 / 2352,625 / 2352,625 | 2352,625 | 8 668 | 90 pixels intérieurs, plusieurs niveaux |
| Mont-Saint-Michel | 4,125 / 5,5 / 7 | — | 9 797 | Masque marin sur estran, zéro inadapté |
| Pointe du Raz | −2,625 / −2,125 / 0 | 3,75 | 8 378 | Forte discontinuité de part et d’autre de zéro |
| Geiranger | 0 / 0 / 0 | 0,75 | 6 705 | Fjord cohérent au centre |
| Loire à Tours | 42,75 / 43,875 / 44,25 | 44,875 | 656 613 | Pente possible, îles et autres plans d’eau |
| Secteur des Ibis | 16,75 / 20,75 / 22,5 | 31,875 | 126 385 | Rivière et étang mélangés, pas de validation individuelle |
| Sahara | aucun polygone | — | 330 | Aucun faux positif sur cette tuile, MNT z14 HTTP 404 |
| Serre-Ponçon | 778,75 / 778,75 / 778,75 | 780 | 8 716 | Retenue plate dans le MNT, remplissage inconnu |

Les dix tests géographiques ont précédé le rendu. Trois sites ont ensuite été chargés dans Sphere. [Au lac Blanc](eau/spot45.981.png), la médiane locale obtenue à la résolution de l’application est 2354,50 m, soit 1,875 m au-dessus de celle du lot z14. Le lac apparaît morcelé. [À la pointe du Raz](eau/spot48.04.png), une coupure rectiligne reste visible malgré le fondu radial ajouté au large. Le filtrage altimétrique et les tuiles manquantes sont des causes possibles. Le littoral est un **échec visuel**. [Retour à Annecy](eau/spot45.893.png).

## Sources et droits

| Source | Couverture, précision et hauteur | Accès, charge, droits et risques |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) via [VersaTiles](https://versatiles.org/terms/) | Mondiale hétérogène. Trous des îles conservés quand cartographiés. Généralisation au zoom, petites mares et chenaux absents possibles. Aucun niveau garanti. | MVT public, 30 à 154 ms par tuile dans la sonde, ville nettement plus lourde. ODbL, usage commercial avec attribution, obligations sur les bases dérivées. Service gratuit sans disponibilité garantie, respecter 429, pas de collecte massive ni proxy sans accord. Auto-hébergement à chiffrer à grande échelle. |
| [Mapterhorn](https://mapterhorn.com/) | 30 m global annoncé, 5 m en France et localement plus fin, 1 m en Norvège. Résolution effective selon zoom et disponibilité. Bon candidat pour une cote statique. | [WebP et extraits](https://mapterhorn.com/data-access/), réemploi du cache Sphere, aucun MNT supplémentaire pour le shader. [Licences et crédits par source](https://mapterhorn.com/attribution/), vérifier chaque territoire avant redistribution. |
| [JRC Global Surface Water](https://global-surface-water.appspot.com/download) | Historique mondial Landsat, [30 m pour la v1.4](https://developers.google.com/earth-engine/datasets/catalog/JRC_GSW1_4_GlobalSurfaceWater), occurrence et saisonnalité. Petites îles, berges fines et niveau instantané hors de portée. | Rasters téléchargeables à découper et héberger. Gratuit, usage commercial avec crédits EC JRC/Google et citations requises. Intéressant pour exclure les zones intermittentes. Non testé sur les sites. |
| [HydroLAKES](https://www.hydrosheds.org/products/hydrolakes) | Environ 1,4 million de lacs et réservoirs dès 10 ha. Inventaire par entité, sans marée ni niveau du jour. | Shapefile compressé 820 Mo, indexation et tuilage nécessaires. CC BY 4.0, attribution et indication des adaptations, usage commercial possible. Non testé localement. |
| Imagerie Esri et relief seuls | Présents dans Sphere. Ombre, neige, reflets, eau turbide et sols plats rendent la classification ambiguë. Une couleur ne fournit aucune altitude. | Aucun nouveau flux si simple affichage. Pas de classification ou redistribution des images dans l’essai. Droits d’extraction et d’usage commercial à établir avant cette piste. |

Les bibliothèques déjà installées sont Three.js (MIT), @mapbox/vector-tile et pbf (BSD-3-Clause). Pas de nouvelle dépendance. Pour les captures locales, fonds Esri World Imagery, relief Mapterhorn et ses contributeurs, hydrographie © OpenStreetMap contributors via VersaTiles. Les conditions de republication des fonds doivent être vérifiées avant diffusion externe.

## Architecture et limites du prototype

- Dans `localTerrainMesh.ts`, les anneaux de relief jusqu’à 300 km, le raffinement autour de l’œil, les atlas Esri et la courbure terrestre sont déjà gérés. Les pixels océaniques sombres sont éclaircis et un disque polaire au niveau moyen complète le relief. Ces mécanismes ne constituent pas un masque hydrographique. La carte hybride utilise déjà VersaTiles.
- [waterLab.ts](../src/waterLab.ts) charge quatre tuiles z13, les dessine sur un atlas de 2048² et échantillonne le relief en cache tous les 30 m dans un carré de 4,8 km. La médiane des 81 points en eau les plus proches fixe un seul niveau par origine, avec zéro pour les échantillons marins. Différences avec la sonde attendues. Sans échantillon valide le rendu reste original. Les erreurs de téléchargement sont affichées.
- Le shader modifie les fragments du terrain existant, courbure compensée. Il conserve les tests de profondeur, évite un second plan flottant et laisse le relief inchangé. Le poids décroît entre 0,35 et 1,30 m d’écart. Ces seuils expérimentaux laissent des trous et ne corrigent pas une berge mal placée. La conversion Mercator est linéarisée localement. Un maillage plat par bassin avec découpe des rives serait plus juste sur les lacs vérifiés.
- B utilise une couleur analytique, une normale ondulée et un Fresnel de Schlick à 2 % en incidence normale. C reprend le ciel de Sphere et son champ stellaire à demi-résolution, avec lobes spéculaires calculés depuis les directions du Soleil et de la Lune. D reflète la scène depuis la caméra symétrique, retire les lignes et le marqueur, écarte les fragments du terrain sous la cote et utilise le tampon de profondeur. Il inclut les bâtiments chargés, sans validation spécifique de façade. C ignore les obstacles dans la direction des astres. D dépend du rendu réel des disques et ne rajoute pas de lobe.
- Le miroir conserve la projection stéréographique de Sphere et inverse la coordonnée verticale. L’ondulation de la texture reste une approximation en coordonnées écran, sensible au zoom. Les passes cubemap reviennent au modèle analytique. Les bandes panoramiques, exports, roulis extrême et transitions de focales ne sont pas certifiés. Les effets volumétriques appliqués après la scène ne sont pas rejoués dans le miroir.
- La branche `feature/aurora` contient un prototype autonome dans `aurores.html`, `src/aurores.ts` et `aurores.frag`. Il projette le champ OVATION ou un ovale manuel et module le ciel sous l’horizon avec du bruit. Pour le partager, évaluer cette radiance par direction dans le dôme avant la passe miroir. Aucune fusion de branche effectuée.

## Performances

[Journal chiffré](eau/perf.json) · [Changements de site](eau/extra.json). Chromium Playwright, Windows, ANGLE D3D11, **NVIDIA GeForce RTX 5070 matérielle**, DPR 1. Build Vite avec hooks QA, vue directe, qualité terrain basse. Un passage par mode, même balayage sinusoïdal de ±6° après 15 images de chauffe, 150 images demandées. Le 1 % bas est l’inverse de la moyenne des deux plus grands intervalles de rendu. Le CPU mesure la soumission par le moteur, le GPU le temps des passes par requêtes WebGL. Les deux temps se recouvrent. Les mesures précèdent le dernier fondu côtier, sans incidence visuelle attendue sur le lac.

| Mode | i/s | 1 % bas | CPU ms | GPU ms | Écart GPU sur A | Appels | Triangles | Tas JS Mio |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 60 | 59,35 | 0,65 | 3,194 | — | 24 | 4 844 386 | 898 |
| B | 60 | 59,17 | 0,74 | 3,056 | −4,3 % | 24 | 4 844 386 | 393 |
| C | 60 | 59,00 | 0,81 | 3,287 | +2,9 % | 26 | 6 414 178 | 405 |
| D 25 % | 60 | 59,35 | 0,94 | 3,850 | +20,5 % | 45 | 9 688 770 | 392 |
| D 50 % | 60 | 59,35 | 0,89 | 3,843 | +20,3 % | 45 | 9 688 770 | 405 |
| D 100 % | 60 | 59,52 | 1,06 | 3,877 | +21,4 % | 45 | 9 688 770 | 417 |
| Retour A | 60 | 58,82 | 0,75 | 3,103 | −2,9 % | 24 | 4 844 386 | 400 |

Les trois objectifs de temps **GPU** sont respectés dans ce passage. Le gain apparent de B est du même ordre que la dérive du témoin. Il serait imprudent de conclure à une accélération ou à une garantie sur le CPU. Le plafond de synchronisation à 60 i/s masque les écarts. Réduire la résolution de D ne change guère le coût ici, la géométrie est toujours soumise deux fois. Un test de marche prolongée et un téléphone physique restent nécessaires.

- Depuis la disponibilité du hook, 10,43 s jusqu’au terrain et au masque prêts, dont 1,77 s en parallèle pour les quatre tuiles, 149 Kio décompressés à Annecy. Autre passage à 15,82 s sous charge. Le module QA représente environ 4,4 ko gzip. Le temps de préparation du masque ne s’ajoute pas intégralement au démarrage.
- L’atlas RGBA occupe théoriquement 16 Mio avant mipmaps par copie. La cible miroir 1080 × 640 demande environ 5,3 Mio en couleur et profondeur à 100 %, 1,3 Mio à 50 %. Le tas JS fluctue avec le ramasse-miettes et ne mesure pas la VRAM. A dans le panneau conserve les ressources déjà créées pour comparer rapidement.
- Lac Blanc → pointe du Raz → Annecy, respectivement 24, 29 et 24 géométries, 10 textures et 30 programmes à chaque étape. Pas de croissance monotone sur ces trois étapes. Le premier cycle A → D → A conserve 33 programmes contre 23 au départ. Ce test court ne prouve pas l’absence de fuite.
- Sans eau échantillonnée le moteur ne lance aucune passe miroir. Le coût de chargement initial subsiste. Si de l’eau existe derrière la caméra, le miroir et l’animation peuvent rester actifs. Il faudrait éliminer les surfaces hors champ, réduire la cadence à l’arrêt, adapter la qualité au GPU et borner le cache par tuile. Le cache HTTP seul est utilisé pour les contours.

## Fidélité photographique

| [Soleil, calme](eau/sun.png) | [Même vue, 12 m/s](eau/wind.png) |
|---|---|
| ![Calme](eau/sun.png) | ![Vent](eau/wind.png) |

Pour un plan horizontal, l’azimut est conservé et l’altitude du rayon visé change de signe. La distance horizontale idéale vaut hauteur de l’œil / tangente de la hauteur angulaire. Le 15 juin à 05 h 10 UTC, Soleil vers 69°, à environ 12°, soit environ 7,8 m devant l’œil. Au cap 69°, le barycentre des pixels rouges au-dessus de 240 dans la fenêtre x 350–729, y 300–489 est à x 539,7 pour un axe à 540. À vent nul l’emprise vaut 16 × 17 pixels, contre 12 × 52 à 12 m/s sur une image. Le reflet se fragmente et s’allonge. Ces chiffres dépendent du seuil et de la phase. Les stries périodiques et la largeur du chemin lumineux ne constituent pas une prévision du vent.

[Lever](eau/sunrise.png) · [Coucher](eau/sunset.png) · [Heure bleue](eau/blue.png) · [Nuit sans Lune](eau/new.png) · [Pleine Lune C](eau/full.png) · [Pleine Lune D](eau/moonD.png) · [Champ vertical 6°](eau/tele.png).

Le 29 juin à 22 h UTC, la Lune est vers 158,15° pour une visée à 157°. Le point lumineux C est bien à droite du centre (x 556 au seuil rouge 145). D donne un disque beaucoup moins diffus. Les deux images nocturnes ont des champs verticaux de 45° et 48°. Le téléobjectif à inclinaison fixe perd le reflet lunaire, situé sous le champ. En eau calme C reprend des étoiles et la Voie lactée. Le ciel nocturne peut être excessivement clair près de la crête. Les deux modes peuvent diverger sur les occultations, et une belle tache lumineuse dans C ne prouve pas la visibilité de l’astre depuis la surface.

Les vagues sont ancrées au terrain, mais leur traitement écran et le filtrage aux angles rasants peuvent scintiller. La caméra en mouvement a été testée pour la fluidité. Aucune mesure de dérive subpixel ni comparaison avec une pose longue réelle. Les réglages de ciel à l’œil nu et photographiques modifient la scène source. Le shader ne simule ni intégration pendant la pose, ni saturation du capteur, ni réponse de l’œil. Le reflet ne doit pas servir de repère de cadrage garanti.

[Pollution lumineuse minimale](eau/lp0.png) · [Maximale](eau/lp1.png) · [Vue vers la rive](eau/shore.png) · [Sans laboratoire](eau/original.png) · [Journal](eau/light.json). À caméra fixe et vent nul, la luminance moyenne codée de la zone réfléchie x 200–879, y 330–469 passe de 51,3 à 72,8 sur 255 (pondération RVB 0,2126 / 0,7152 / 0,0722). La Voie lactée perd du contraste. Cette mesure sur capture n’est pas photométrique. Sur ce passage, 8,96 s avec le laboratoire puis 7,16 s sans, cache déjà chaud. Cet ordre empêche d’attribuer l’écart à l’eau.

## Vérification et reproduction

- 744 tests Vitest réussis dans 104 fichiers. TypeScript et builds standard et QA réussis. Le build normal ne contient ni le fichier waterLab ni le panneau. Le lien sans paramètre a été contrôlé. Aucun déploiement.
- La méthode de la skill threejs-qa-release a été appliquée avec un banc Playwright dédié. Les captures non figées servent à l’examen visuel, sans seuil de régression image par image. L’inspecteur générique ciblait la carte MapLibre masquée. Dans sa copie locale sous artifacts, le sélecteur vise `.immersive__canvas canvas`, le délai de préparation est porté à 45 s, attente 17 s, introduction déjà vue dans le profil QA. Les pixels sont non vides et variés en 1280 × 720 et en émulation iPhone 13 (entropies 4,95 et 4,79). **Statut global FAIL** dans les deux cas, une réponse HTTP 400 en console. Les journaux Playwright relèvent des 400 Open-Meteo et, sur le parcours multisite, 48 réponses Mapterhorn 404. Aucune erreur de page ou de compilation GLSL observée. Le mode mobile utilise le GPU du PC.
- Pour répéter les mesures, utiliser PowerShell à la racine avec Chromium Playwright installé. Les scripts réécrivent les captures et journaux. Le test de hauteur rend temporairement visible le champ de déplacement masqué.

```powershell
npm test
npm run build -- --outDir artifacts/water-default
node scripts/water-data.mjs
$env:VITE_QA_HOOKS='1'
npm run build -- --outDir artifacts/dist-water
Remove-Item Env:VITE_QA_HOOKS
node scripts/water-qa.mjs
node scripts/water-qa.mjs --extra
node scripts/water-qa.mjs --light
```

## Investissement et décision

Ordres de grandeur pour une personne connaissant le moteur, hors achat de données et sans garantie de couverture mondiale.

| Étape | Estimation | Critère de sortie proposé |
|---|---:|---|
| C sur lacs sélectionnés | 2 à 4 semaines | Bassins séparés, rives vérifiées, désactivation si niveau incertain, référence photo et tests mobiles |
| D en qualité supérieure | 2 à 4 semaines supplémentaires | Occultations et disques vérifiés, cadence adaptative, traitement des bâtiments et des projections |
| Littoral, cours d’eau et retenues | 1 à 3 mois pour une région pilote | Référentiels de niveau raccordés, profils de pente et observations datées. Extrapolation mondiale à réévaluer |
| Maintenance | 1 à 3 jours par mois au départ | Régressions sur sites témoins, évolution des schémas de tuiles, attribution, GPU et navigateurs |

La détection automatique est viable pour présélectionner des bassins. L’altitude est une estimation locale et la surface reste celle du maillage. Le bénéfice visuel est convaincant sur les lacs homogènes, surtout en D. Les performances GPU sont encourageantes sur un seul ordinateur. La fidélité des reflets, les niveaux instantanés et la couverture mondiale ne sont pas établis. **Garder A par défaut, poursuivre C sur une liste de lacs vérifiés et conserver D comme référence visuelle.** Le premier investissement utile est de confronter les berges et les niveaux à des observations datées.
