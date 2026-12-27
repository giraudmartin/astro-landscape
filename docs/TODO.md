# Suivi des tâches

[Voir les tâches terminées](DONE.md)

## À faire

### Mini-carte

- [ ] Étendre l’affichage des GLB importés sur la mini-carte aux objets du catalogue et aux personnages.

### Paysage

- [ ] Mesurer sur téléphone physique l’impact de la correction automatique du paysage sur la fluidité.

### Personnages

- [ ] Vérifier les droits de diffusion du mannequin Fab et les mentions d’auteur avant publication.
- [ ] Mesurer sur téléphones physiques le coût des frontales et vérifier les ombres sur un relief réel. Contrôler aussi les cadrages au téléobjectif, les panoramas et les exports photo.
- [ ] Prévoir les accessoires optionnels (sac à dos, torche et bâtons de randonnée).
- [ ] Étudier le pointage de l’index vers un objet céleste sélectionné.

### Viseur de nuit

- [ ] Sur téléphone physique, mesurer le pic mémoire au décodage de la calotte polaire et la fluidité pendant le premier zoom à 21° puis 5°, cache froid sur réseau mobile.

- [ ] Identifier la cause du rechargement signalé pendant la sauvegarde d’un timelapse motorisé. Vérifier sur le navigateur concerné si la page entière se recharge ou si seul le contexte WebGL est perdu.

- [ ] Pour atteindre 16,67 ms en 5K sur M1, mesurer la présentation sur écran 5K physique et les temps GPU du fond atmosphérique. Comparer aux rotations par couche de `artifacts/passes/rapport.html`. Vérifier sur Mac la première transition du shader nocturne au crépuscule, les poses longues et les ondulations rouges et vertes en mouvement.
- [ ] Sur Pixel 9 Pro, mesurer la puissance et les intervalles de présentation sur plusieurs séries après optimisation de l’eau. Vérifier la cadence au repos la nuit (22,6 → 20,4 dessins/s sur une paire) et étudier la suspension des reflets lorsque le masque d’eau est entièrement occulté. Refaire le contrôle visuel des photos et des nuages sur d’autres GPU mobiles. Voir `artifacts/pixel-water/rapport.html`.
- [ ] Éviter les collisions des noms de constellations avec la graduation de hauteur sur téléphone (Petit Cheval sur le Pixel 9 Pro, `artifacts/pixel-fix/after/B2-end.png`).

- [ ] Refaire les rotations et le pincement sur Mac Retina, iPhone et iPad physiques. Pour la timeline, lancer `node scripts/perf-safari.mjs` et enregistrer les quatre rotations dans Safari. Pour la géométrie du ciel, décompresser `artifacts/pipeline/Sphere-Mac.zip`, lancer `node mesurer.mjs` et enregistrer les huit rotations sur `http://127.0.0.1:4307/` pour chaque écran. Vérifier le tampon réel en 5K, profiler la composition avec et sans interface et comparer à l’app Mac après chargement des EXR. Vérifier la lisibilité des étoiles faibles et du halo à luminosité réelle.
- [ ] Mesurer sur Mac la présentation du canvas et le coût de l’interface avec `artifacts/composition/Sphere-Mac.zip` (même commande, huit rotations et neuf contrôles). Comparer les résultats aux traces natives du compositeur et du GPU, vérifier le recul Retina observé sous WebKit Windows et les pics de compilation lors du premier balayage.
- [ ] Vérifier manuellement la poignée de timeline de 16 px. Le glissement automatisé fonctionne dans les deux sens.

### Pluies d’étoiles filantes

- [ ] Inclure les traînées des météores dans les exports photo et panorama sans afficher l’icône du radiant. En priorité, cumuler sur une seule photo les traînées apparues pendant la période choisie. Exclure ce cumul du mode timelapse.
- [ ] Ajuster la cadence des météores en fonction de la Lune, de la pollution lumineuse et des profils d’activité observés.

### Carte et globe

- [ ] Mesurer le temps de chargement de la carte de pollution lumineuse sur téléphone physique en réseau mobile, puis évaluer l’extension du précalcul au-delà de la France métropolitaine et des niveaux 7 à 9.
- [ ] Vérifier le raccord circulaire au pôle Sud avec et sans OVATION et corriger la jonction des tuiles au-delà de 85°.

### Benro Polaris

- [ ] Prévoir une application de pilotage du Benro Polaris à partir de la liste ordonnée des prises. Vérifier les temps réels de déplacement et de stabilisation entre prises.

### Référencement de Sadr3D

- [ ] Créer une landing page bilingue (FR/EN) sur `sadr3d.com` pour présenter Sadr3D et les fonctions de Sphere avec des captures, une FAQ et un bouton « Ouvrir Sphere ». Rendre le contenu indexable en HTML et conserver l’accès direct à `sphere.sadr3d.com`.
- [ ] Pour le référencement dans les réponses des IA, illustrer une question concrète (« Comment savoir si la Voie lactée sera visible au-dessus d’une crête ? ») avec un exemple dans Sphere, une capture légendée et les limites de la simulation. Vérifier l’accès de Googlebot et d’OAI-SearchBot à la page publiée.

## En attente

### Bâtiments 3D

- [ ] Reprendre la vue de la tour vitrée signalée dès que le lien Sphere sera disponible. Vérifier son appui et identifier le bloc beige qui dépasse de la façade. Contrôler aussi les socles répartis sur plusieurs tuiles.

### Eau en immersion

- [ ] Quand l’eau simulée est désactivée, empêcher le disque océanique de traverser le terrain des lagunes basses sans charger de tuiles hydrographiques supplémentaires. Reproduire les stries à Hutt Lagoon (−28.15881, 114.24017, hauteur 1,70 m, azimut 75°).

- [ ] Sur téléphone physique, mesurer le temps GPU par image à cadrage fixe avec et sans reflets des nuages, puis avec les aurores activées. [Corrections déjà vérifiées dans Chromium](DONE.md#nuages-aurores-et-reflets).
- [ ] Vérifier la détection des baies sur des côtes découpées et des fjords, avec plusieurs points de mesure par bassin. Confronter la bande de sable réfléchissante à des photos prises à différentes marées.
- [ ] Segmenter les plans d’eau par composante, comparer les cotes à des stations datées et construire un indice de confiance par berge. Reproduire les rejets du lac Blanc et la coupure de la pointe du Raz avec les [mesures de l’étude](ETUDE_EAU.md).
- [ ] Tester des profils longitudinaux pour les rivières, les marées et les retenues variables. Vérifier les référentiels verticaux avant toute correction du terrain.
- [ ] Comparer les reflets à des photos géolocalisées et horodatées, y compris au téléobjectif, avec relief occultant, bâtiments, pollution lumineuse, exposition et aurores.
- [ ] Vérifier les fichiers exportés, la stabilité et la chauffe en changeant de spot sur une longue session, puis comparer avec d’autres téléphones.
