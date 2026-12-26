# Vérifier Sphere

À la racine du dépôt, après installation des dépendances avec `npm ci`, installer le Chromium de Playwright avec `npx playwright install chromium`. Renouveler cette installation après une mise à jour de Playwright si le navigateur demandé est introuvable.

```sh
npm run test:all
```

La commande enchaîne les quatre étapes et affiche un bilan avec leurs durées. Une erreur laisse les étapes indépendantes s’exécuter et donne un code de sortie non nul à la fin. Les avertissements de lint restent consultables sans bloquer la suite. Compter quelques minutes sur un poste Windows avec rendu logiciel.

| Étape | Relance ciblée | Journal |
| --- | --- | --- |
| Analyse statique | `npm run lint` | `artifacts/tests/lint.log` |
| Tests unitaires et d’intégration | `npm test` | `artifacts/tests/vitest.log` |
| TypeScript et compilation Vite | `npm run build` | `artifacts/tests/build.log` |
| Parcours sur serveur de développement | `npm run test:e2e` | `artifacts/tests/playwright.log` |

Le lancement global écrit aussi `artifacts/tests/summary.json` avec l’heure de démarrage, les codes de sortie et les chemins des journaux. Si la compilation réussit, il ajoute un projet Playwright **production** qui sert le nouveau dossier `dist`. Si elle échoue, il conserve les parcours de développement et signale que la vérification de production n’a pas eu lieu.

## Retrouver la cause d’un échec

1. Repérer l’étape en échec dans le bilan. Pour Vitest, chercher `FAIL` dans le journal et relancer par exemple `npm test -- weatherForecast`.
2. Pour Playwright, lancer `npm run test:report`. Ouvrir le scénario en échec et sa trace pour voir les actions, le DOM, les requêtes et la capture. Les traces et captures d’échec sont sous `artifacts/tests/browser/`. Le rapport HTML est sous `artifacts/tests/html/`.
3. Rejouer un seul scénario avec `npm run test:e2e -- --project=mobile -g "navigation depuis"`. Ajouter `--headed` pour voir le navigateur. Pour le projet de production, relancer `npm run test:all` afin de reconstruire les fichiers.
4. Copier les preuves utiles avant de relancer. Playwright remplace son rapport et ses traces à la prochaine exécution. Les relances ciblées ne réécrivent pas les journaux du lanceur global.

## Parcours vérifiés

Chaque test utilise un contexte Chromium neuf. Les scénarios de développement passent en format bureau 1440 × 900 et en émulation tactile 390 × 844.

- Première visite, navigation entre les diapositives puis rechargement.
- Changement de mois et de jour sur la timeline.
- Recherche d’un lieu après une panne simulée, sélection au clavier et historique.
- Filtrage, visibilité et renommage d’un spot avec contrôle après rechargement.
- Création d’un dossier, annulation puis confirmation de suppression.
- Création d’un spot à partir d’un cadrage orphelin et vérification du statut planifié.
- Ouverture d’un cadrage depuis la carte, contrôle du volet selon l’écran, heure, verrouillage et retour à la carte.
- Placement d’un bivouac en 3D, éclairage, température, réouverture et suppression. Le rapport contient une capture du viseur et le test vérifie la diversité des niveaux de luminosité.
- Export d’un PNG depuis un canevas de référence, relecture des pixels et des métadonnées, conservation de l’original.

Sur la version compilée, un parcours bureau vérifie l’absence des interfaces QA de l’application et de la scène, le changement de langue et sa persistance.

## Conditions et limites

- Les serveurs locaux utilisent `127.0.0.1:5196` et, pour la production, `127.0.0.1:4196`. Laisser ces ports libres. Le serveur habituel de développement peut rester ouvert.
- Les tuiles satellite et d’altitude sont synthétiques. Les services tiers sont interceptés. La météo et l’encodage vidéo sont testés avec des réponses ou des composants simulés. Le test PNG utilise les API réelles du navigateur.
- Les tests échouent sur les exceptions JavaScript non interceptées, les erreurs locales de chargement surveillées et les erreurs WebGL graves reconnues. Les autres erreurs de console sont jointes au rapport. Le rendu WebGL peut varier entre machines, le contrôle de luminosité détecte surtout les images vides ou uniformes.
- L’émulation tactile ne mesure ni les performances GPU d’un téléphone physique ni les différences entre moteurs de navigateur. Les scripts ponctuels dans `scripts/qa-*`, les mesures de performance, les téléchargements de données et les vérifications nécessitant des services réels restent séparés de cette suite reproductible.
