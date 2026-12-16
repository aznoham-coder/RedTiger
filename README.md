<img width="1395" height="794" alt="image" src="https://github.com/user-attachments/assets/1594643c-0123-446f-a059-dc418b20c4fe" />


# RedTiger

## Installateur portable

Télécharge [**RedTigerInstaller.exe**](https://github.com/aznoham-coder/RedTiger/releases/latest).

L'interface Vencord a été remplacée par le petit popup demandé :
- choix de la branche Discord : `auto`, `stable`, `ptb`, `canary` ;
- champ d'emplacement personnalisé optionnel ;
- bouton **Installer** ;
- case **Mode sans échec** pour démarrer Discord sans aucun thème ni plugin ;
- boutons secondaires : Réparer, Désinstaller, OpenAsar, Retirer OpenAsar, Aide, Ouvrir Discord.

Ferme Discord avant une installation ou une réparation, puis relance Discord.

L'EXE est autonome : le CLI et les fichiers de build sont intégrés en ressources. Aucun chemin utilisateur n'est codé en dur.

## Boutique de thèmes

Une catégorie **Boutique** est disponible dans les paramètres RedTiger : elle rassemble le catalogue de [betterdiscord.app](https://betterdiscord.app/themes) et une sélection de thèmes Discord trouvés sur GitHub. Recherche, filtres par tags, tri, étoiles/forks GitHub, favoris, aperçus en grand et installation/suppression en un clic. Le rafraîchissement interroge betterdiscord.app et la recherche GitHub en direct pour faire apparaître les thèmes publiés depuis le dernier snapshot ; un dépôt GitHub peut aussi être ajouté à la main (`owner/repo`) s'il n'est pas encore indexé. Depuis la v1.15.27, les thèmes en ligne sont rechargés à chaque démarrage pour récupérer automatiquement leur dernière version (option **Mettre à jour automatiquement les thèmes en ligne** dans les paramètres RedTiger). Voir [`src/components/settings/tabs/shop/README.md`](src/components/settings/tabs/shop/README.md).

## Boutique de plugins

La page **Plugins** propose une bascule entre tes plugins RedTiger et une boutique calquée sur [betterdiscord.app/plugins](https://betterdiscord.app/plugins) : vignettes et aperçus en grand, recherche, tri, filtres par tags, favoris et installation en un clic. Le catalogue est récupéré en direct (avec un snapshot local de secours), et les plugins BetterDiscord téléchargés sont chargés via une couche de compatibilité `BdApi`. Depuis la v1.15.29, chaque plugin installé peut être mis à jour individuellement, comme dans BetterDiscord/Vencord, directement depuis **Mes plugins** ou depuis la Boutique : RedTiger mémorise l'URL source, compare la version du fichier avec la dernière version publiée, affiche `v1.2.3 → v1.3.0` et propose **Mettre à jour** ou **Tout mettre à jour** (le plugin est relancé automatiquement après la mise à jour). Depuis la v1.15.30, **Mes plugins** affiche les plugins installés avec les mêmes cartes que la boutique (vignette, badges, auteur, description, tags et actions), et la couche `BdApi` suit les signatures officielles de BetterDiscord (`Patcher` avec `caller`, `Data` synchrone, filtres `Webpack.Filters` complets, `waitForModule` en Promise, `Components.Button/Flex/Text`, `ContextMenu`, `ReactUtils`) pour charger un maximum de plugins existants. Depuis la v1.15.31, l'onglet **Mises à jour** contient aussi la vérification et les versions des plugins BetterDiscord, juste sous la mise à jour de RedTiger. Depuis la v1.15.32, les plugins RedTiger de **Mes plugins** utilisent les mêmes cartes que la boutique (vignette, badges « Activé/Désactivé » et « Nouveau », auteur, description, tags, bouton Réglages/Infos et interrupteur). Depuis la v1.15.33, les plugins installés reliés à un dépôt GitHub affichent automatiquement une **image d'aperçu GitHub** (repli sur l'avatar du propriétaire), même s'ils ne font pas partie du catalogue BetterDiscord. Un plugin qui lève une erreur est isolé (toast + journal) au lieu de casser tout Discord, et un bouton **Recharger** relance un plugin sans redémarrer Discord. En cas de plugin récalcitrant, active le mode sans échec puis désactive ou supprime le plugin fautif. Depuis la v1.15.37, la couche `BdApi` fournit `Net.fetch` via le processus principal (téléchargements sans blocage CORS), `Plugins.folder` et un `require("fs")`/`require("path")` minimal : la bibliothèque **BDFDB** et les plugins qui en dépendent (DevilBro / mwittrien) peuvent se télécharger et s'installer automatiquement.

## Mode sans échec

La case **Mode sans échec** de l'installateur (ou la bannière affichée en haut de Discord) laisse les thèmes et plugins installés mais empêche leur chargement au démarrage. C'est le moyen de récupérer un Discord qui plante à cause d'un thème, d'un QuickCSS ou d'un plugin : active le mode sans échec, relance Discord, puis désactive ou supprime le composant fautif. La bannière propose **Désactiver et redémarrer** pour revenir à la personnalisation normale.

## Client Phoenix

Discord peut démarrer soit le client classique Electron (`app-*`, compatible RedTiger), soit le nouveau client natif **Phoenix** (`phoenix-*`, écrit en Rust/C++, sans moteur JavaScript). L'installateur détecte Phoenix, permet de le sélectionner pour le prochain lancement (fichier `launcher_settings.toml`) ou de le lancer directement. **RedTiger et tes plugins ne se chargent pas dans Phoenix** : ce client n'exécute pas de JavaScript injectable, et RedTiger ne modifie pas ses binaires natifs. Depuis la v1.15.36, l'installateur contient **deux onglets**, comme deux installateurs dans un seul EXE : **Installateur RedTiger (client classique)** avec le choix de branche, Installer/Reparer/Desinstaller, le mode sans echec et le bouton **Lancer Discord (RedTiger)** ; et **Installateur Phoenix (sans RedTiger)** qui detecte la version et le chemin de Phoenix, permet de le lancer ou de le definir comme client de demarrage, et explique noir sur blanc pourquoi RedTiger ne peut pas s'y installer. Selectionner Phoenix ne desinstalle jamais RedTiger du client classique : les deux installations restent independantes. Nitro est lie a ton compte Discord : il fonctionne sur les deux clients et RedTiger n'y touche pas.

## Dépannage

- **« Aucune mise à jour trouvée »** dans l'onglet RedTiger : c'est normal si ta version est déjà la dernière publiée. Les plugins BetterDiscord ont leurs propres mises à jour : **Paramètres → Plugins → Mes plugins** (ou **Boutique BetterDiscord**) → **Vérifier les mises à jour**, puis **Mettre à jour** sur chaque plugin.
- Un plugin BetterDiscord plante : ouvre **Paramètres → Plugins → Boutique**, puis clique **Recharger** sur le plugin concerné. Un message d'erreur s'affiche sans faire tomber le reste de Discord. Si le problème persiste, active le mode sans échec et désactive le plugin.
- **Dépendance non trouvée (`BDFDB` ou une bibliothèque `0…plugin.js`)** : corrigé en v1.15.42. RedTiger reconnaît maintenant le nom du plugin (`@name BDFDB`) même quand le fichier s'appelle `0BDFDB.plugin.js`, charge les bibliothèques en premier et affiche le nom du plugin correctement dans le message d'erreur.
- Un thème en ligne ne se met pas à jour : vérifie que **Mettre à jour automatiquement les thèmes en ligne** est activé, puis relance Discord. Le thème est rechargé depuis sa source à chaque démarrage.
- `TypeError: ... .resolveLang is not a function` : corrigé en v1.15.26. Le plugin Shiki utilisait un module interne de Discord qui a changé de forme ; il retombe désormais proprement sur son propre surligneur au lieu de casser l'interface.

## Mises à jour

L'updater intégré télécharge les fichiers de la dernière release GitHub et les applique au redémarrage. Depuis la v1.15.23, il compare le hash de la release au hash réellement installé (et non plus seulement à celui compilé dans le processus en cours) : une mise à jour appliquée n'est donc plus proposée en boucle. Si une mise à jour vient d'être téléchargée, quitte complètement Discord (y compris l'icône dans la zone de notification) puis relance-le.

