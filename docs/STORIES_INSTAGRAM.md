# Sphere 0.9.0 · Stories de lancement

Textes à publier après la mise en ligne. Choisir une seule langue par série. Les deux premières stories reprennent les nouveautés du [Reel](VIDEOS_INSTAGRAM.md). Les trois suivantes montrent les corrections avec un geste simple dans Sphere.

## English

### 1 · What’s new in Sphere?

Preview eclipses, meteor showers and auroras from your shooting spot.

Check the NOAA aurora forecast on the globe, then see how the sky could look above your landscape.

### 2 · Plan the shot

Add a tent or a tree to your foreground.\
Preview a motorized timelapse on a 3D rail.\
Export your sequence as an MP4.

### 3 · Fixes for wide shots

The photo frame stays the right way round when you pan past a locked shot.

We also fixed gaps and spikes that could appear as the terrain loaded.

### 4 · Fixes for night planning

Toggle the Milky Way without changing the brightness of the whole sky.

The light pollution map now responds as you move the opacity slider.

### 5 · Fixes on mobile

The view sharpens again after you pinch to zoom.

The mini-map and timeline no longer cover the viewfinder settings.

**Try Sphere** · sphere.sadr3d.com

## Français

### 1 · Quoi de neuf dans Sphere ?

Prévisualise les éclipses, les pluies d’étoiles filantes et les aurores depuis ton spot.

Consulte la prévision NOAA sur le globe, puis simule une aurore au-dessus de ton paysage.

### 2 · Prépare ton cadrage

Place une tente ou un arbre au premier plan.\
Simule un timelapse motorisé sur un rail 3D.\
Exporte ta séquence en MP4.

### 3 · Correctifs au grand-angle

Quand tu tournes la caméra, le masque du cadrage verrouillé reste du bon côté.

Les trous et les pics qui pouvaient apparaître pendant le chargement du relief ont aussi été corrigés.

### 4 · Correctifs pour les scènes de nuit

Tu peux masquer la Voie lactée sans changer la luminosité de tout le ciel.

La carte de pollution lumineuse réagit dès que tu déplaces le curseur d’opacité.

### 5 · Correctifs sur mobile

L’image redevient nette après un zoom à deux doigts.

La mini-carte et la frise ne masquent plus les réglages du viseur.

**Essaie Sphere** · sphere.sadr3d.com

## Notes de montage

| Story | Visuel suggéré |
|---|---|
| 1 | Enchaîner la couronne solaire, le globe et Vestrahorn. Distinguer la prévision NOAA de la simulation locale. |
| 2 | Reprendre le passage de l’arbre à Deadvlei. Pour montrer le rail, filmer l’éditeur 3D séparément. |
| 3 | Verrouiller un cadre au 14 mm, puis tourner jusqu’à ce qu’il sorte du champ. |
| 4 | Garder le même lieu et la même heure. Désactiver puis réactiver la Voie lactée. |
| 5 | Sur téléphone, zoomer sur une crête et relâcher. Ajouter le sticker de lien vers Sphere. |

## Inventaire interne des corrections

Comparaison de `main` 0.7.3 (`55169eb`) et `develop` 0.9.0 (`e0c6f80`). Les références renvoient à l’historique Git. Les textes ci-dessus retiennent les changements les plus faciles à montrer.

| Domaine | Changement observé dans le code | Commits |
|---|---|---|
| Cadrage photo | Correction de la projection rectilinéaire et du masque qui pouvait s’inverser en passant derrière un cadre verrouillé. | `e74a372` |
| Cadrages enregistrés | Conservation des modifications lors d’un déplacement du trépied. Le filtre reste lié au spot de la prise active. | `e0578e2`, `a066142` |
| Spots | Une altitude inconnue reste inconnue après sauvegarde et rechargement. | `8544941` |
| Relief 3D | Correction de trous entre les portions de terrain, de pics artificiels et de surfaces traversant le ciel en projection stéréographique très large. | `d2f25ce`, `ea0d46c`, `50ff94e` |
| Trépied | Position plus stable sur le relief. Le repère reste au-dessus de la frise et disparaît quand il est hors champ. | `b8aa14d`, `ad20c79`, `ae8e042` |
| Ciel nocturne | Luminosité du ciel stabilisée lors de l’activation ou de la désactivation de la Voie lactée. | `417d274` |
| Crépuscule | Suppression du second arc rose parasite à la jonction de la ceinture de Vénus et de l’ombre de la Terre. | `7f000b3` |
| Pollution lumineuse | Mise à jour immédiate de l’opacité de la couche cartographique. | `00543d4` |
| Carte immersive | Fond de carte maintenu en plein jour pendant que les directions célestes suivent l’heure sélectionnée. | `c9d567a` |
| Mobile | Retour à une image nette après les gestes tactiles et meilleure conservation du cadrage portrait. | `5acac19` |
| Interface | Correction de problèmes de disposition des commandes de la carte, du calendrier et du viseur sur mobile et ordinateur. | `bb7b795` |
| Chargement | Corrections au démarrage de la carte, des données GeoTIFF et du ciel nocturne. Indicateurs de chargement visibles avec la carte ouverte. | `3573eed`, `41fdbfe` |

### Améliorations à distinguer des bugs

- **Performances** — météo chargée à la demande, moins de calculs pour le ciel et l’eau, chargement optimisé des cartes de pollution lumineuse.
- **Rendu** — halos d’étoiles plus doux, contraste de la Voie lactée en mode photo, lumière de la Lune sur les pentes et airglow synchronisé avec la frise.
- **Utilisation** — sauvegarde du cadrage avant la création de sa miniature, spots triés par distance et partage de l’heure à la seconde près.

### À vérifier avant publication

Les changements locaux sur la hauteur minimale de caméra à 10 cm, l’inspection de la Lune et l’ombre mobile de l’éclipse sont hors de la comparaison des branches. Vérifier leur présence dans la version déployée avant de les annoncer. Le redémarrage du timelapse signalé en cours de développement n’a pas été reproduit. Ne pas l’annoncer comme corrigé.
