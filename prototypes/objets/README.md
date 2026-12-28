# Sphere · Étude de premiers plans

Ouvrir [le prototype autonome](../../artifacts/objets/index.html) dans un navigateur WebGL 2. Il fonctionne hors ligne. Les quinze GLB sont intégrés au HTML pour permettre cette consultation.

## Dans Sphere

Le van et le 4×4 suivent la pente moyenne mesurée sous les quatre pneus. Leur décalage vertical reste réglable. Sur un sol très irrégulier, la suspension rigide peut laisser une roue légèrement au-dessus ou sous le terrain.

Utiliser le cube après Recherche ou, en vue compacte, « ⋯ » puis « Objets 3D ». Sélectionner une miniature, puis toucher le terrain. Faire glisser le modèle pour le déplacer. La liste en tête de bibliothèque permet de retrouver les objets hors champ. Dupliquer attend un nouveau point au sol. Valider ferme les réglages. Enregistrer un cadrage conserve les positions géographiques, les transformations et l’éclairage. Le mode Auto augmente progressivement la lumière entre le coucher du Soleil et −6° de hauteur solaire.

Les GLB de ce dossier sont chargés à la demande dans Sphere. Pour renouveler les miniatures après modification des modèles, reconstruire le prototype puis exécuter `node prototypes/objets/thumbnails.mjs`. Vérifier l’intégration avec `node scripts/qa-foreground.mjs` ou ajouter `--terrain` pour le relief réel.

## Dans le prototype autonome

Sélectionner A, B ou C, puis une miniature pour tourner autour du modèle. Choisir Placer et toucher un point au sol. Toucher un objet pour le déplacer et régler sa rotation, son échelle et son décalage vertical. Les dimensions X, Y, Z sont mesurées dans ses axes avant rotation. Le bouton 360° ouvre une inspection par glissement. Les flèches changent de modèle. Aperçu masque les outils d’objet et laisse le rail accessible (± 1 m). Le décor est un terrain de test, la lumière du soir une approximation. La scène est réinitialisée au rechargement.

## Éclairage

Le symbole ☼ indique une tente, un véhicule, une chapelle, un refuge ou une éolienne. Après placement, sélectionner l’objet pour choisir Éteint, Allumé ou Auto. Chaque exemplaire conserve ses réglages d’intensité (0 à 200 %) et de température (1 800 à 9 000 K). Dupliquer copie les valeurs et Réinitialiser rétablit les valeurs par défaut, y compris les transformations.

Modifier l’heure dans la barre du bas ou utiliser Jour et Soir. Auto s’active à 19 h et s’éteint à 7 h. Cet horaire fixe est propre à la démonstration. Dans Sphere, utiliser l’altitude du Soleil de la simulation pour le crépuscule. La température est approximative et les feux rouges conservent une teinte de signalisation.

Toutes les surfaces émissives restent visibles. Les trois sources actives les plus proches éclairent également le décor. Les réglages sont pilotés par le prototype et ne sont pas inclus dans les GLB autonomes. La caméra recule automatiquement pour les grands objets.

## Modèles d’étude

| GLB | Dimensions en mètres X × Y × Z | Triangles | Octets |
| --- | --- | ---: | ---: |
| [arbre-mort](models/arbre-mort.glb) | 4,95 × 6,81 × 3,88 | 14468 | 556576 |
| [banc](models/banc.glb) | 1,84 × 0,93 × 0,65 | 936 | 163296 |
| [bivouac](models/bivouac.glb) | 3,02 × 1,22 × 2,23 | 20192 | 561996 |
| [cactus](models/cactus.glb) | 2,02 × 5,62 × 1,56 | 11200 | 345212 |
| [cairn](models/cairn.glb) | 1,14 × 1,36 × 0,87 | 14700 | 554952 |
| [chapelle](models/chapelle.glb) | 6,19 × 9,53 × 9,48 | 3628 | 784012 |
| [croix](models/croix.glb) | 1,97 × 3,30 × 1,31 | 544 | 148720 |
| [eolienne](models/eolienne.glb) | 66,69 × 113,00 × 11,77 | 5256 | 144508 |
| [expedition](models/expedition.glb) | 4,85 × 2,46 × 2,24 | 19280 | 711668 |
| [granite](models/granite.glb) | 1,95 × 0,77 × 1,39 | 12998 | 747588 |
| [observateur](models/observateur.glb) | 1,14 × 2,01 × 0,60 | 25704 | 903656 |
| [panneau](models/panneau.glb) | 1,77 × 2,47 × 0,19 | 614 | 157624 |
| [refuge](models/refuge.glb) | 11,96 × 7,71 × 9,13 | 6532 | 434876 |
| [sapin](models/sapin.glb) | 3,20 × 6,71 × 3,10 | 13152 | 762244 |
| [van](models/van.glb) | 4,61 × 2,28 × 2,24 | 17668 | 684404 |

## Sources et rendu


Les modèles sont en mètres, avec Y vers le haut et la base à zéro. Les dimensions sont celles des adaptations Sphere. Les GLB contiennent les textures mais le reflet photographique et les réglages d’éclairage par instance dépendent du moteur de Sphere.

- [Poly Haven, licence CC0](https://polyhaven.com/license). Les trois modèles de roche sont adaptés et simplifiés pour le rocher et les sept pierres du cairn. Les cinq jeux de textures servent au bois, aux écorces, à la maçonnerie, aux ardoises et aux tissus. Le panorama fournit un reflet fixe, modulé par la lumière ambiante. Les ressources utilisées sont [boulder_01](https://polyhaven.com/a/boulder_01), [rock_07](https://polyhaven.com/a/rock_07), [stone_01](https://polyhaven.com/a/stone_01), [rough_wood](https://polyhaven.com/a/rough_wood), [pine_bark](https://polyhaven.com/a/pine_bark), [old_stone_wall_02](https://polyhaven.com/a/old_stone_wall_02), [roof_slates_02](https://polyhaven.com/a/roof_slates_02), [denim_fabric_03](https://polyhaven.com/a/denim_fabric_03), [kloppenheim_06](https://polyhaven.com/a/kloppenheim_06).
- [MakeHuman, ressources de base CC0](https://static.makehumancommunity.org/about/license.html). Le visage utilise la partie supérieure de [base.obj](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/3dobjs/base.obj) et la déformation caucasian-male-young du même dépôt. Les mains, les vêtements, le matériel et la pose sont modélisés dans Sphere. La hauteur du randonneur inclut le bras levé.

Les ombres dans les creux sont calculées hors ligne par lancer de rayons. Sur le relief réel, une carte de profondeur locale de 512 ou 1 024 pixels de côté projette les ombres solaires. Au-delà de 160 m de rayon pour le groupe, le rendu conserve seulement les ombres de contact approximatives.

## Proposition d’intégration après validation

1. **Catalogue.** Identifiant stable et version, libellés i18n, miniature prérendue, source, dimensions, ancrage, licence, budget et points lumineux facultatifs. Séparer la résolution d’une source de la création d’instance. Prévoir une source locale future, sans import ici. Un même profil de limites alimentera validation et prompt IA.
2. **Chargement.** Une promesse GLTFLoader par identifiant et version, des clones statiques partageant géométries, matériaux et textures. Compter les références, invalider les chargements tardifs, libérer les ressources uniques à la dernière référence et fermer les ImageBitmap éventuels. Précharger les dépendances avant chaque export et signaler les erreurs. Tester sur mobile un premier plafond de 8 instances, 150 000 triangles visibles, 6 matériaux et 2 Mo par fichier, textures de 1 024 px maximum. Ajuster après mesures de mémoire décodée, appels de dessin et transparence.
3. **Placement.** Monter un groupe persistant dans la scène de ImmersiveView.tsx, indépendant de la caméra et du rail. Intersecter récursivement le maillage actif de localTerrainMesh.ts, avec le rayon de la caméra de la portion affichée en panorama. Filtrer les surfaces masquées. Utiliser groundYAt pour rééchantillonner après raffinement. Stocker dans FramingViewSnapshot de personalFramings.ts une liste optionnelle versionnée avec identifiant d’instance, modèle, latitude, longitude, décalage vertical, azimut et échelle uniforme. Normaliser les anciens cadrages avec une liste vide. Reprojeter depuis les coordonnées géographiques à chaque changement d’origine (X est, Y haut, Z sud). Tester l’assise sur plusieurs points pour les tentes en pente et garder les personnes verticales.
4. **Édition.** Réutiliser la capture des pointeurs de RailEditor.tsx, ses gestes tactiles, les icônes de psIcons et les capsules de railEditor.css. Priorité au glissement de la sélection, navigation libre hors édition. Séparer les poignées des objets pour les retirer des rendus, reflets et exports. A facilite les placements répétés, B libère les côtés et C privilégie le choix du modèle. Je recommande B avec repli immédiat dès la sélection.
5. **Rendu.** Partager les directions du Soleil et de la Lune et l’exposition du paysage. Calibrer lumière diffuse et directe en plein jour, crépuscule et nuit. Le terrain utilise notamment MeshBasicMaterial. Utiliser la passe d’ombre locale projetée sur le terrain, car receiveShadow seul ne suffit pas. Respecter le filtre paysage de waterSurface.ts et exclure les outils du miroir. Vérifier la profondeur dans les passes de mise au point lorsqu’elles sont utilisées.
6. **Parallaxe et sorties.** Laisser la caméra parcourir le rail en mètres sans déplacer les instances. Vérifier les appels renderer.render avec camera, sliceCamera et shot, ainsi que les éventuelles passes intermédiaires. Comparer à heure et focale fixes vue immersive, photo, raccords panorama, prévisualisation, PNG et images du MP4 produit par encodeSequence.ts. Tester à deux distances, avec occultation, puis après sauvegarde, réouverture et changement d’origine.

## Reproduction depuis la racine

- Pour une régénération, récupérer les sources avec `python prototypes/objets/sources.py` (Pillow et connexion Internet). Les originaux restent dans artifacts/objets/sources. Aucune requête vers ces fournisseurs pendant l’utilisation de Sphere.
- Régénération facultative des GLB avec Python, NumPy, SciPy, Pillow, Open3D (CPU) et trimesh via `python prototypes/objets/generate.py`, puis avec SciPy, scikit-image et le module Node meshoptimizer via `python prototypes/objets/collection.py`.
- Assemblage avec esbuild et les variables de src/App.css via `node prototypes/objets/build.mjs`.
- Vérification locale avec Edge et Playwright via `node prototypes/objets/qa.mjs`. Captures dans artifacts/objets aux formats 1120 × 670 et 390 × 844. Le contrôle automatisé couvre les trois dispositions, le placement, les réglages, la visionneuse, la duplication, la suppression, la langue, le rail et l’aperçu. Ces captures exploratoires ne constituent pas une référence de régression ni une mesure sur téléphone physique.

- Vérification de la main levée sous trois angles avec `node prototypes/objets/qa-hiker.mjs` dans [main.png](../../artifacts/objets/main.png).
