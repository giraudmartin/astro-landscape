# Suivi des tâches

[Voir les tâches terminées](DONE.md)

## À faire

### Rendu lunaire

- [ ] Calibrer les croissants à 15°, 20° et 30° du Soleil (hauteurs de 1° et 8°) et les éclipses annulaires à 14 et 35 mm sur des photos de référence à exposition connue. Vérifier la lumière cendrée et le contraste des mers sur les gibbeuses au téléobjectif.

### Mini-carte

- [ ] Étendre l’affichage des GLB importés sur la mini-carte aux objets du catalogue et aux personnages.

### Personnages

- [ ] Vérifier les droits de diffusion du mannequin Fab et les mentions d’auteur avant publication.
- [ ] Vérifier les ombres sur un relief réel. Contrôler aussi les cadrages au téléobjectif, les panoramas et les exports photo.
- [ ] Prévoir les accessoires optionnels (sac à dos, torche et bâtons de randonnée).
- [ ] Étudier le pointage de l’index vers un objet céleste sélectionné.

### Viseur de nuit

- [ ] Vérifier sur Mac la première transition du shader nocturne au crépuscule, les poses longues et les ondulations rouges et vertes en mouvement.
- [ ] Refaire le contrôle visuel des photos et des nuages sur d’autres GPU mobiles.

- [ ] Tester les rotations et le pincement sur Mac Retina, iPhone et iPad. Vérifier la lisibilité des étoiles faibles et du halo à luminosité réelle.
- [ ] Vérifier manuellement la poignée de timeline de 16 px. Le glissement automatisé fonctionne dans les deux sens.

### Pluies d’étoiles filantes

- [ ] Inclure les traînées des météores dans les exports photo et panorama sans afficher l’icône du radiant. En priorité, cumuler sur une seule photo les traînées apparues pendant la période choisie. Exclure ce cumul du mode timelapse.
- [ ] Ajuster la cadence des météores en fonction de la Lune, de la pollution lumineuse et des profils d’activité observés.

### Benro Polaris

- [ ] Prévoir une application de pilotage du Benro Polaris à partir de la liste ordonnée des prises. Vérifier les temps réels de déplacement et de stabilisation entre prises.

### Lancement de Sphere

- [ ] Finaliser l’intro et l’outro du [Reel V15](VIDEOS_INSTAGRAM.md) dans After Effects et publier après vérification de la mise en production.
- [ ] Choisir la musique et publier le Reel photo Atacama (montage validé et exporté). Poursuivre les [démonstrations](VIDEOS_INSTAGRAM.md#les-15-reels-de-démonstration) avec le panorama aux Tre Cime puis le timelapse fixe et motorisé à Deadvlei.

### Référencement de Sadr3D

- [ ] Créer une landing page bilingue (FR/EN) sur `sadr3d.com` pour présenter Sadr3D et les fonctions de Sphere avec des captures, une FAQ et un bouton « Ouvrir Sphere ». Rendre le contenu indexable en HTML et conserver l’accès direct à `sphere.sadr3d.com`.
- [ ] Pour le référencement dans les réponses des IA, illustrer une question concrète (« Comment savoir si la Voie lactée sera visible au-dessus d’une crête ? ») avec un exemple dans Sphere, une capture légendée et les limites de la simulation. Vérifier l’accès de Googlebot et d’OAI-SearchBot à la page publiée.

## En attente

### Performances

Reprendre ces mesures uniquement si un ralentissement ou une régression est signalé.

- [ ] Mesurer sur téléphone physique l’impact de la correction automatique du paysage sur la fluidité.
- [ ] Mesurer le coût des frontales sur téléphone physique.
- [ ] Sur téléphone physique, mesurer le pic mémoire au décodage de la calotte polaire et la fluidité pendant le premier zoom à 21° puis 5°, cache froid sur réseau mobile.
- [ ] Pour atteindre 16,67 ms en 5K sur M1, mesurer la présentation sur écran 5K physique et les temps GPU du fond atmosphérique. Comparer aux rotations par couche de `artifacts/passes/rapport.html`.
- [ ] Refaire les rotations et le pincement sur Mac Retina, iPhone et iPad physiques. Pour la timeline, lancer `node scripts/perf-safari.mjs` et enregistrer les quatre rotations dans Safari. Pour la géométrie du ciel, décompresser `artifacts/pipeline/Sphere-Mac.zip`, lancer `node mesurer.mjs` et enregistrer les huit rotations sur `http://127.0.0.1:4307/` pour chaque écran. Vérifier le tampon réel en 5K, profiler la composition avec et sans interface et comparer à l’app Mac après chargement des EXR.
- [ ] Mesurer sur Mac la présentation du canvas et le coût de l’interface avec `artifacts/composition/Sphere-Mac.zip` (même commande, huit rotations et neuf contrôles). Comparer les résultats aux traces natives du compositeur et du GPU, vérifier le recul Retina observé sous WebKit Windows et les pics de compilation lors du premier balayage.
- [ ] Mesurer le temps de chargement de la carte de pollution lumineuse sur téléphone physique en réseau mobile, puis évaluer l’extension du précalcul au-delà de la France métropolitaine et des niveaux 7 à 9.

### Viseur de nuit

- [ ] Si la vue redémarre à nouveau pendant la sauvegarde d’un timelapse motorisé sans modification du code en parallèle, relever le navigateur et distinguer un rechargement de page d’une perte du contexte WebGL. Incident non reproduit.

### Carte et globe

- [ ] Revoir le raccord circulaire au pôle Sud uniquement s’il gêne la lecture de la carte. Comparer avec et sans OVATION pour en identifier la cause.

## Sujets écartés

- Noms de constellations sur les graduations mobiles (Petit Cheval, Pixel 9 Pro, `artifacts/pixel-fix/after/B2-end.png`).
- Façade de la tour vitrée et appui des bâtiments sur plusieurs tuiles.
- Eau en immersion, y compris les stries à Hutt Lagoon, les niveaux, les reflets et les performances mobiles. Voir [l’étude sur l’eau](ETUDE_EAU.md) et `artifacts/pixel-water/rapport.html`.
