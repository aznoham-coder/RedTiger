<img width="1395" height="794" alt="image" src="https://github.com/user-attachments/assets/1594643c-0123-446f-a059-dc418b20c4fe" />


# RedTiger

## Installateur portable

TÃ©lÃ©charge [**RedTigerInstaller.exe**](https://github.com/aznoham-coder/RedTiger/releases/latest).

L'interface Vencord a Ã©tÃ© remplacÃ©e par le petit popup demandÃ© :
- choix de la branche Discord : `auto`, `stable`, `ptb`, `canary` ;
- champ d'emplacement personnalisÃ© optionnel ;
- bouton **Installer** ;
- case **Mode sans Ã©chec** pour dÃ©marrer Discord sans aucun thÃ¨me ni plugin ;
- boutons secondaires : RÃ©parer, DÃ©sinstaller, OpenAsar, Retirer OpenAsar, Aide, Ouvrir Discord.

Ferme Discord avant une installation ou une rÃ©paration, puis relance Discord.

L'EXE est autonome : le CLI et les fichiers de build sont intÃ©grÃ©s en ressources. Aucun chemin utilisateur n'est codÃ© en dur.

## Boutique de thÃ¨mes

Une catÃ©gorie **Boutique** est disponible dans les paramÃ¨tres RedTiger : elle rassemble le catalogue de [betterdiscord.app](https://betterdiscord.app/themes) et une sÃ©lection de thÃ¨mes Discord trouvÃ©s sur GitHub. Recherche, filtres par tags, tri, Ã©toiles/forks GitHub, favoris, aperÃ§us en grand et installation/suppression en un clic. Le rafraÃ®chissement interroge betterdiscord.app et la recherche GitHub en direct pour faire apparaÃ®tre les thÃ¨mes publiÃ©s depuis le dernier snapshot ; un dÃ©pÃ´t GitHub peut aussi Ãªtre ajoutÃ© Ã  la main (`owner/repo`) s'il n'est pas encore indexÃ©. Depuis la v1.15.27, les thÃ¨mes en ligne sont rechargÃ©s Ã  chaque dÃ©marrage pour rÃ©cupÃ©rer automatiquement leur derniÃ¨re version (option **Mettre Ã  jour automatiquement les thÃ¨mes en ligne** dans les paramÃ¨tres RedTiger). Voir [`src/components/settings/tabs/shop/README.md`](src/components/settings/tabs/shop/README.md).

## Boutique de plugins

La page **Plugins** propose une bascule entre tes plugins RedTiger et une boutique calquÃ©e sur [betterdiscord.app/plugins](https://betterdiscord.app/plugins) : vignettes et aperÃ§us en grand, recherche, tri, filtres par tags, favoris et installation en un clic. Le catalogue est rÃ©cupÃ©rÃ© en direct (avec un snapshot local de secours), et les plugins BetterDiscord tÃ©lÃ©chargÃ©s sont chargÃ©s via une couche de compatibilitÃ© `BdApi`. Depuis la v1.15.29, chaque plugin installÃ© peut Ãªtre mis Ã  jour individuellement, comme dans BetterDiscord/Vencord, directement depuis **Mes plugins** ou depuis la Boutique : RedTiger mÃ©morise l'URL source, compare la version du fichier avec la derniÃ¨re version publiÃ©e, affiche `v1.2.3 â†’ v1.3.0` et propose **Mettre Ã  jour** ou **Tout mettre Ã  jour** (le plugin est relancÃ© automatiquement aprÃ¨s la mise Ã  jour). Depuis la v1.15.30, **Mes plugins** affiche les plugins installÃ©s avec les mÃªmes cartes que la boutique (vignette, badges, auteur, description, tags et actions), et la couche `BdApi` suit les signatures officielles de BetterDiscord (`Patcher` avec `caller`, `Data` synchrone, filtres `Webpack.Filters` complets, `waitForModule` en Promise, `Components.Button/Flex/Text`, `ContextMenu`, `ReactUtils`) pour charger un maximum de plugins existants. Depuis la v1.15.31, l'onglet **Mises Ã  jour** contient aussi la vÃ©rification et les versions des plugins BetterDiscord, juste sous la mise Ã  jour de RedTiger. Depuis la v1.15.32, les plugins RedTiger de **Mes plugins** utilisent les mÃªmes cartes que la boutique (vignette, badges Â« ActivÃ©/DÃ©sactivÃ© Â» et Â« Nouveau Â», auteur, description, tags, bouton RÃ©glages/Infos et interrupteur). Depuis la v1.15.33, les plugins installÃ©s reliÃ©s Ã  un dÃ©pÃ´t GitHub affichent automatiquement une **image d'aperÃ§u GitHub** (repli sur l'avatar du propriÃ©taire), mÃªme s'ils ne font pas partie du catalogue BetterDiscord. Un plugin qui lÃ¨ve une erreur est isolÃ© (toast + journal) au lieu de casser tout Discord, et un bouton **Recharger** relance un plugin sans redÃ©marrer Discord. En cas de plugin rÃ©calcitrant, active le mode sans Ã©chec puis dÃ©sactive ou supprime le plugin fautif. Depuis la v1.15.37, la couche `BdApi` fournit `Net.fetch` via le processus principal (tÃ©lÃ©chargements sans blocage CORS), `Plugins.folder` et un `require("fs")`/`require("path")` minimal : la bibliothÃ¨que **BDFDB** et les plugins qui en dÃ©pendent (DevilBro / mwittrien) peuvent se tÃ©lÃ©charger et s'installer automatiquement.

## Mode sans Ã©chec

La case **Mode sans Ã©chec** de l'installateur (ou la banniÃ¨re affichÃ©e en haut de Discord) laisse les thÃ¨mes et plugins installÃ©s mais empÃªche leur chargement au dÃ©marrage. C'est le moyen de rÃ©cupÃ©rer un Discord qui plante Ã  cause d'un thÃ¨me, d'un QuickCSS ou d'un plugin : active le mode sans Ã©chec, relance Discord, puis dÃ©sactive ou supprime le composant fautif. La banniÃ¨re propose **DÃ©sactiver et redÃ©marrer** pour revenir Ã  la personnalisation normale.

## Client Phoenix

Discord peut dÃ©marrer soit le client classique Electron (`app-*`, compatible RedTiger), soit le nouveau client natif **Phoenix** (`phoenix-*`, Ã©crit en Rust/C++, sans moteur JavaScript). L'installateur dÃ©tecte Phoenix, permet de le sÃ©lectionner pour le prochain lancement (fichier `launcher_settings.toml`) ou de le lancer directement. **RedTiger et tes plugins ne se chargent pas dans Phoenix** : ce client n'exÃ©cute pas de JavaScript injectable, et RedTiger ne modifie pas ses binaires natifs. Depuis la v1.15.36, l'installateur contient **deux onglets**, comme deux installateurs dans un seul EXE : **Installateur RedTiger (client classique)** avec le choix de branche, Installer/Reparer/Desinstaller, le mode sans echec et le bouton **Lancer Discord (RedTiger)** ; et **Installateur Phoenix (sans RedTiger)** qui detecte la version et le chemin de Phoenix, permet de le lancer ou de le definir comme client de demarrage, et explique noir sur blanc pourquoi RedTiger ne peut pas s'y installer. Selectionner Phoenix ne desinstalle jamais RedTiger du client classique : les deux installations restent independantes. Nitro est lie a ton compte Discord : il fonctionne sur les deux clients et RedTiger n'y touche pas.

## DÃ©pannage

- **Â« Aucune mise Ã  jour trouvÃ©e Â»** dans l'onglet RedTiger : c'est normal si ta version est dÃ©jÃ  la derniÃ¨re publiÃ©e. Les plugins BetterDiscord ont leurs propres mises Ã  jour : **ParamÃ¨tres â†’ Plugins â†’ Mes plugins** (ou **Boutique BetterDiscord**) â†’ **VÃ©rifier les mises Ã  jour**, puis **Mettre Ã  jour** sur chaque plugin.
- Un plugin BetterDiscord plante : ouvre **ParamÃ¨tres â†’ Plugins â†’ Boutique**, puis clique **Recharger** sur le plugin concernÃ©. Un message d'erreur s'affiche sans faire tomber le reste de Discord. Si le problÃ¨me persiste, active le mode sans Ã©chec et dÃ©sactive le plugin.
- Un thÃ¨me en ligne ne se met pas Ã  jour : vÃ©rifie que **Mettre Ã  jour automatiquement les thÃ¨mes en ligne** est activÃ©, puis relance Discord. Le thÃ¨me est rechargÃ© depuis sa source Ã  chaque dÃ©marrage.
- `TypeError: ... .resolveLang is not a function` : corrigÃ© en v1.15.26. Le plugin Shiki utilisait un module interne de Discord qui a changÃ© de forme ; il retombe dÃ©sormais proprement sur son propre surligneur au lieu de casser l'interface.

## Mises Ã  jour

L'updater intÃ©grÃ© tÃ©lÃ©charge les fichiers de la derniÃ¨re release GitHub et les applique au redÃ©marrage. Depuis la v1.15.23, il compare le hash de la release au hash rÃ©ellement installÃ© (et non plus seulement Ã  celui compilÃ© dans le processus en cours) : une mise Ã  jour appliquÃ©e n'est donc plus proposÃ©e en boucle. Si une mise Ã  jour vient d'Ãªtre tÃ©lÃ©chargÃ©e, quitte complÃ¨tement Discord (y compris l'icÃ´ne dans la zone de notification) puis relance-le.

