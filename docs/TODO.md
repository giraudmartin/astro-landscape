# À faire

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
- [x] Quand les lieux diffèrent, choisir entre la position de prise et la position actuelle du spot. Préserver les coordonnées de prise.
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
