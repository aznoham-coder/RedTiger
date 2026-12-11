<img width="1395" height="846" alt="Capture d&#39;écran 2026-11-28 180700" src="https://github.com/user-attachments/assets/f84ee6ea-c0ae-449e-b919-e65aa840ff75" />

# RedTiger

## Installateur portable

Télécharge [**RedTigerInstaller.exe**](https://github.com/aznoham-coder/RedTiger/releases/latest).

L'interface Vencord a été remplacée par le petit popup demandé :
- choix de la branche Discord : `auto`, `stable`, `ptb`, `canary` ;
- champ d'emplacement personnalisé optionnel ;
- bouton **Installer** ;
- boutons secondaires : Réparer, Désinstaller, OpenAsar, Retirer OpenAsar, Aide, Ouvrir Discord.

Ferme Discord avant une installation ou une réparation, puis relance Discord.

L'EXE est autonome : le CLI et les fichiers de build sont intégrés en ressources. Aucun chemin utilisateur n'est codé en dur.

## Boutique de thèmes

Une catégorie **Boutique** est disponible dans les paramètres RedTiger : elle rassemble le catalogue de [betterdiscord.app](https://betterdiscord.app/themes) et une sélection de thèmes Discord trouvés sur GitHub. Recherche, filtres par tags, tri, étoiles/forks GitHub, favoris, aperçus en grand et installation/suppression en un clic. Le rafraîchissement interroge betterdiscord.app et la recherche GitHub en direct pour faire apparaître les thèmes publiés depuis le dernier snapshot ; un dépôt GitHub peut aussi être ajouté à la main (`owner/repo`) s'il n'est pas encore indexé. Voir [`src/components/settings/tabs/shop/README.md`](src/components/settings/tabs/shop/README.md).

## Mises à jour

L'updater intégré télécharge les fichiers de la dernière release GitHub et les applique au redémarrage. Depuis la v1.15.23, il compare le hash de la release au hash réellement installé (et non plus seulement à celui compilé dans le processus en cours) : une mise à jour appliquée n'est donc plus proposée en boucle. Si une mise à jour vient d'être téléchargée, quitte complètement Discord (y compris l'icône dans la zone de notification) puis relance-le.

