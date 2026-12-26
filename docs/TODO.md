# À faire

## Vue immersive

- [ ] Sur Pixel 9 Pro, mesurer la puissance et les intervalles de présentation sur plusieurs séries après optimisation de l’eau. Vérifier la cadence au repos la nuit (22,6 → 20,4 dessins/s sur une paire) et étudier la suspension des reflets lorsque le masque d’eau est entièrement occulté. Refaire le contrôle visuel des photos et des nuages sur d’autres GPU mobiles. Voir `artifacts/pixel-water/rapport.html`.
- [ ] Éviter les collisions des noms de constellations avec la graduation de hauteur sur téléphone (Petit Cheval sur le Pixel 9 Pro, `artifacts/pixel-fix/after/B2-end.png`).

- [ ] Permettre de placer et de déplacer des objets 3D dans la scène (personnes, arbres, etc.) pour évaluer l’échelle du paysage et la parallaxe du premier plan lors d’un timelapse sur rail.
- [ ] Permettre l’import d’un modèle 3D personnel. Envisager un fichier GLB autonome, statique, avec textures intégrées et échelle en mètres. Définir les limites de poids, de triangles et de résolution des textures après des essais sur mobile et ordinateur. Vérifier le fichier à l’import et expliquer comment corriger les éventuels dépassements.
- [ ] Proposer un bouton « Copier le prompt » pour créer un objet avec une IA 3D. Inclure la description de l’objet, ses dimensions réelles, sa base au niveau du sol et les contraintes de l’importateur. Générer le prompt à partir des mêmes limites que celles utilisées pour valider le fichier.

- [ ] **Pluies d’étoiles filantes** — Inclure les traînées sans l’icône du radiant dans les exports photo et panorama. Affiner la cadence avec la Lune, la pollution lumineuse et les profils d’activité observés.

## Bâtiments 3D

- [ ] Reprendre la vue de la tour vitrée signalée dès que le lien Sphere sera disponible. Vérifier son appui et identifier le bloc beige qui dépasse de la façade. Contrôler aussi les socles répartis sur plusieurs tuiles.

## Benro Polaris

- [ ] Prévoir une application de pilotage du Benro Polaris à partir de la liste ordonnée des prises. Vérifier les temps réels de déplacement et de stabilisation entre prises.

## Volet Cadrages — accéder aux autres spots en vue immersive

Le filtre de la liste et du calendrier reste indépendant de celui de la carte. Il revient à « Ce spot » à chaque nouvelle session immersive.

### Mise en œuvre et vérification

- [x] Proposer « Ce spot », « Tous les spots » et les spots ayant des cadrages. Filtrer sans déplacer la caméra. Conserver le tri par nuit et afficher le nom sur chaque vignette dans « Tous les spots ».
- [x] Distinguer le spot actif du filtre de la bibliothèque. Enregistrer sur le spot actif même si le filtre vise ailleurs.
- [x] Ouvrir un cadrage distant à l’heure et avec la vue enregistrées. Après A → B → C, « Revenir à A » restaure le trépied, la date, l’heure et la vue de départ, même si A est vide. Effacer le retour après utilisation ou à la sortie.
- [x] Vérifier la liste vide, le calendrier, les noms longs, le filtre de la carte et le retour sur mobile et ordinateur.

### Bugs corrigés

- [x] Renommer un cadrage en conservant toutes ses autres données, quel que soit le spot sélectionné.
- [x] Conserver l’instant UTC exact de la prise, y compris pendant l’heure qui se répète au changement d’heure.
- [x] Garder les cadrages accessibles au même emplacement quand un point anonyme devient un spot enregistré ou qu’un spot est supprimé.
- [x] Conserver le filtre de la carte indépendamment du spot actif en immersion.
- [x] Afficher le nom actuel du spot dans le filtre et sur les vignettes. Utiliser le nom mémorisé si le spot a été supprimé.

### Évolutions réalisées

- [x] Proposer « Rattacher à un spot » depuis le crayon d’un cadrage sans spot associé. Afficher les coordonnées des deux lieux avant validation.
- [x] Toujours ouvrir le cadrage à ses propres coordonnées, sans dialogue. Le rattachement à un spot sert uniquement au classement.
- [x] Afficher les compteurs dans le filtre et proposer « Voir tous les spots » dans l’état vide.

### Contrôles

Le scénario Playwright `node scripts/qa-framings.mjs` lance Vite et Chromium avec des données isolées. Les captures sont dans `artifacts/framings/` (1536 × 940 et 390 × 844). Le scénario vérifie le retour à 150° d’azimut et 2° d’inclinaison, la date et l’heure, l’enregistrement sur B pendant la consultation de C, le rattachement et la réouverture au lieu de prise. Le test utilise un terrain plat. Les tuiles distantes indisponibles pendant les essais empêchent de valider le relief réel.

- [x] Recalculer l’heure, la date et la nuit à partir de l’instant UTC et du lieu de prise, sans migration. L’ancien exemple Mirador du 8 mai 2027 conserve 02:00 UTC et affiche 03:00 aux Canaries. Si le fuseau est indisponible, signaler les heures UTC.

- [x] Pour le cadrage actif en immersion, afficher son nom et signaler les modifications. « Rétablir » recharge la dernière version enregistrée. « Enregistrer » actualise la composition, l’heure et la vignette. « Enregistrer sous… » crée un cadrage distinct.
- [x] Agrandir les miniatures au format paysage, ajouter une horloge et adapter la disposition des actions à la largeur du volet.

- [x] En mode verrouillé, utiliser l’orientation du cadre pour détecter les modifications et enregistrer. Déplacer le regard seul laisse « Rétablir » grisé.
- [x] Verrouiller automatiquement le cadre sur le paysage à l’ouverture, après « Rétablir » et après un enregistrement réussi (création, mise à jour ou copie). Ouverture vérifiée en Photo, Pano et Timelapse. Le déverrouillage manuel reste disponible.

- [x] Désélectionner le cadrage actif sans fermer le volet ni modifier la vue, l’heure ou le verrouillage.
- [x] Autoriser la sauvegarde d’un cadrage géolocalisé sans créer de spot nommé.

### Organisation et modification des cadrages en immersion

- [x] Vérifier que le passage en mode Libre après modification conserve l’avertissement avant changement de cadrage ou sortie, sans alerte pour un simple changement de regard.
- [x] Générer la miniature depuis la composition enregistrée, notamment quand le regard est décalé par rapport au cadre verrouillé.
- [x] Vérifier que l’écriture locale a réussi avant de confirmer l’enregistrement ou de supprimer l’ancienne miniature. Tester le stockage plein ou indisponible.
- [x] Distinguer les prises de nuits différentes dans la liste d’un trépied en affichant la date lorsque nécessaire.

- [x] Conserver le cadrage sélectionné en marchant. Détecter le déplacement du trépied même si le cadre est verrouillé et enregistrer ses coordonnées sans déplacer le spot.
- [x] Distinguer dans le volet la position du trépied, le spot de classement du cadrage sélectionné et le filtre de la liste. Indiquer le déplacement depuis la prise enregistrée et ce que le verrouillage protège.
- [x] Pour « Enregistrer sous… », proposer par défaut le spot du cadrage copié. Afficher la destination avant validation et conserver le choix sans spot.
- [x] Permettre de reclasser ou détacher un cadrage déjà lié depuis le crayon sans déplacer sa prise. Vérifier la persistance après rechargement, y compris si un spot existe aux coordonnées exactes.
- [x] Demander confirmation avant de changer de cadrage, désélectionner, revenir au point de départ ou quitter l’immersion avec des modifications. Indiquer si le filtre masque le cadrage sélectionné.

- [x] Afficher les trépieds en 3D avec compteur et distance. Masquer les repères pendant les captures et à moins d’un mètre de la prise. Mémoriser la visibilité des trépieds avec un bouton dans l’en-tête du volet Cadrages. Regrouper les silhouettes superposées et présenter les miniatures par emplacement.
- [x] Regrouper les cadrages dont les repères se chevauchent sur la carte en immersion. Ouvrir les prises du groupe sans déplacer le trépied.

### Spots et carte

- [x] Ajouter « Sans spot enregistré » au filtre et proposer « Créer un spot ici » depuis un cadrage géolocalisé.
- [x] Dans « Mes spots » et la fiche du lieu, afficher le nombre de cadrages. Un clic ouvre les cadrages du spot sans déplacer la caméra.
- [x] Conserver le compteur de cadrages dans « Mes spots » et retirer le point vert des marqueurs. Réserver les nombres des groupes au décompte des spots.
- [x] Sur le globe, afficher le nom et le nombre de cadrages au survol ou au focus clavier. Garder le nom du spot actif visible après sélection, y compris sur mobile.
- [x] Depuis le bouton de repère près du crayon, prévisualiser la direction et le champ horizontal estimé sur la carte avant de l’ouvrir en immersion.

### Recherche et préparation des cadrages

- [x] Rechercher par nom de cadrage ou de spot.
- [x] Filtrer par type de prise (Photo, Pano ou Timelapse).
- [x] Afficher les prochaines prises par ordre chronologique à partir de l’heure réelle, hors prises réalisées.
- [x] Suivre la préparation avec les statuts « À repérer », « Planifié » et « Réalisé ».

Vérifié avec scripts/qa-framings.mjs sur ordinateur et mobile, y compris la création du spot et la conservation du statut après rechargement. Le test utilise un terrain plat et les tuiles distantes étaient indisponibles.

## Terrain

- [x] Corriger la découpe du sol proche sur pente forte. Cas synthétique à l’origine locale, œil à 1 m, azimut 0°, inclinaison −60°, champ vertical 60°. `node scripts/check-terrain-clipping.mjs` produit les captures avant/après dans `artifacts/terrain/`.
- [x] Corriger les trous intermittents après chargement du relief. [Spot de reproduction](http://localhost:5180/?at=26.72902,5.31497&h=1.7&az=201.3&pitch=-31.3&fov=123.7&t=2026-12-19T16:58Z&lens=200&map=large) à 26,72902° N, 5,31497° E, azimut 201,3°, inclinaison −31,3°, champ 123,7°, œil à 1,7 m. Vérifié en qualité élevée après le premier raffinement du maillage. Captures locales dans `artifacts/terrain/` (`signalement-201.png`, `spot-before.png`, `spot-after.png`). Test WebGL dans `scripts/check-terrain-clipping.mjs`.

## Référencement de Sadr3D

- [ ] Créer une landing page bilingue (FR/EN) sur `sadr3d.com` pour présenter Sadr3D et les fonctions de Sphere avec des captures, une FAQ et un bouton « Ouvrir Sphere ». Rendre le contenu indexable en HTML et conserver l’accès direct à `sphere.sadr3d.com`.
- [ ] Pour le référencement dans les réponses des IA, illustrer une question concrète (« Comment savoir si la Voie lactée sera visible au-dessus d’une crête ? ») avec un exemple dans Sphere, une capture légendée et les limites de la simulation. Vérifier l’accès de Googlebot et d’OAI-SearchBot à la page publiée.

### Eau en immersion

- [x] Tester le mode « baie abritée » à Stokksnes, la sélection manuelle et le reflet sur sable mouillé hors du masque d’eau. [Comparaison à Vestrahorn](ETUDE_EAU.md#vestrahorn).
- [ ] Vérifier la détection des baies sur des côtes découpées et des fjords, avec plusieurs points de mesure par bassin. Confronter la bande de sable réfléchissante à des photos prises à différentes marées.

- [ ] Segmenter les plans d’eau par composante, comparer les cotes à des stations datées et construire un indice de confiance par berge. Reproduire les rejets du lac Blanc et la coupure de la pointe du Raz avec les [mesures de l’étude](ETUDE_EAU.md).
- [ ] Tester des profils longitudinaux pour les rivières, les marées et les retenues variables. Vérifier les référentiels verticaux avant toute correction du terrain.
- [ ] Comparer les reflets à des photos géolocalisées et horodatées, y compris au téléobjectif, avec relief occultant, bâtiments, pollution lumineuse, exposition et aurores.
- [x] Intégrer le rendu avec détection hors champ et cadence adaptative. [Essais sur Pixel 9 Pro et assemblage panoramique](ETUDE_EAU.md#vérification-sur-appareils).
- [ ] Vérifier les fichiers exportés, la stabilité et la chauffe en changeant de spot sur une longue session, puis comparer avec d’autres téléphones.
