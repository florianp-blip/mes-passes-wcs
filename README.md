# Mes passes WCS

Répertoire personnel de passes de West Coast Swing : fiches, vidéos (points A–B, repères, recadrage, export d’un passage A–B avec sa fiche), sélection pour une soirée et statistiques.

L’appli fonctionne entièrement sur le téléphone, sans connexion. Les passes sont stockées dans le navigateur (IndexedDB) et les vidéos dans son cache. Rien n’est envoyé sur un serveur. Ce dépôt ne contient que le code de l’appli, aucune donnée.

## Installation sur iPhone

1. Ouvre l’adresse de l’appli dans Safari.
2. Touche Partager, puis « Sur l’écran d’accueil ».
3. Ouvre l’appli depuis son icône. C’est dans cette version installée que les données sont gardées durablement.

## Sauvegardes

Le bouton en forme de boîte, en haut à droite, ouvre « Sauvegarde et stockage ». Il permet de :

- créer une sauvegarde `.zip` (passes et vidéos), à ranger dans Fichiers ou iCloud Drive ; sur téléphone, en fichiers numérotés préparés un par un, où seules les nouvelles vidéos s’ajoutent ensuite ;
- importer une sauvegarde, y compris celle exportée depuis la version Claude de l’appli.

## Fichiers

L’appli est écrite directement dans ces fichiers, sans étape de construction.

- `index.html` : l’appli (interface et logique).
- `store.js` : stockage sur l’appareil.
- `zip.js` : lecture et écriture des sauvegardes.
- `backup.js` : écran de sauvegarde.
- `maj.js` : détection et affichage des nouvelles versions.
- `sync.js` : synchronisation entre appareils (Supabase) : fiches et vidéos partent toutes seules ; une vidéo lourde attend d’être allégée.
- `alleger.js` : réenregistre les vidéos en plus petit dès leur importation et les remplace sur place, après comparaison avec l’original.
- `convert.js` : conversion directe des vidéos, généré à partir de `outils/convert-src.js`. Contient [Mediabunny](https://github.com/Vanilagy/mediabunny) (licence MPL-2.0).
- `sw.js` : démarrage hors connexion. Augmenter `VERSION` à chaque modification, sinon les téléphones ne reçoivent pas la mise à jour.
