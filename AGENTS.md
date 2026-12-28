# Suivi des idées

Quand une idée émerge pendant le travail et qu’on manque de temps pour la traiter, l’ajouter à [docs/TODO.md](docs/TODO.md) sous forme de case à cocher. Si elle y figure déjà, compléter l’entrée existante au besoin.

À chaque fonctionnalité terminée, vérifier [docs/TODO.md](docs/TODO.md) et supprimer les entrées correspondantes. Si une entrée regroupe plusieurs tâches, conserver celles qui restent à faire.

# Reels Instagram de Sphere

Pour chaque Reel de démonstration, lire le [processus de production](docs/VIDEOS_INSTAGRAM.md#production-des-reels) et la fiche du sujet avant de commencer. Utiliser le Reel Atacama comme référence. Faire valider le montage sans texte ajouté avant de passer à After Effects. Travailler sur une copie, ranger les livrables dans `photo-sightline/reseaux/reels` hors du dépôt et mettre à jour le suivi.

# Notes de version et validation avant push

- À chaque merge vers `develop`, relire les changements et mettre à jour la fiche en cours dans [src/releases/notes.json](src/releases/notes.json) en français et en anglais. Regrouper les changements visibles par nouveauté, amélioration ou correctif. Signaler les changements purement internes pendant la revue.
- Pour chaque nouvelle mise en production sur `main`, augmenter la version de `package.json` et du verrou npm par rapport à la production précédente. Ajouter la nouvelle fiche en tête sans réécrire les versions publiées. Utiliser `announce: false` pour une version purement technique, consultable dans l’historique.
- Dans chaque clone, installer le contrôle local avec `npm run release:install`. Avant tout push vers `develop` ou `main`, exécuter `npm run release:check -- <SHA>`, présenter la branche, le commit, les changements et les textes FR/EN à l’utilisateur et attendre sa validation explicite.
- Après accord seulement, enregistrer la validation avec `npm run release:approve -- <branche> <SHA>`. Tout changement de commit ou de branche exige une nouvelle validation. Ne jamais contourner le contrôle. Obtenir aussi l’autorisation de pousser si elle n’a pas déjà été donnée.
