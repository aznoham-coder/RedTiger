<img width="1395" height="794" alt="image" src="https://github.com/user-attachments/assets/1594643c-0123-446f-a059-dc418b20c4fe" />


# RedTiger

## Installateur portable

TÃƒÂ©lÃƒÂ©charge [**RedTigerInstaller.exe**](https://github.com/aznoham-coder/RedTiger/releases/latest).

L'interface Vencord a ÃƒÂ©tÃƒÂ© remplacÃƒÂ©e par le petit popup demandÃƒÂ© :
- choix de la branche Discord : `auto`, `stable`, `ptb`, `canary` ;
- champ d'emplacement personnalisÃƒÂ© optionnel ;
- bouton **Installer** ;
- case **Mode sans ÃƒÂ©chec** pour dÃƒÂ©marrer Discord sans aucun thÃƒÂ¨me ni plugin ;
- boutons secondaires : RÃƒÂ©parer, DÃƒÂ©sinstaller, OpenAsar, Retirer OpenAsar, Aide, Ouvrir Discord.

Ferme Discord avant une installation ou une rÃƒÂ©paration, puis relance Discord.

L'EXE est autonome : le CLI et les fichiers de build sont intÃƒÂ©grÃƒÂ©s en ressources. Aucun chemin utilisateur n'est codÃƒÂ© en dur.

## Boutique de thÃƒÂ¨mes

Une catÃƒÂ©gorie **Boutique** est disponible dans les paramÃƒÂ¨tres RedTiger : elle rassemble le catalogue de [betterdiscord.app](https://betterdiscord.app/themes) et une sÃƒÂ©lection de thÃƒÂ¨mes Discord trouvÃƒÂ©s sur GitHub. Recherche, filtres par tags, tri, ÃƒÂ©toiles/forks GitHub, favoris, aperÃƒÂ§us en grand et installation/suppression en un clic. Le rafraÃƒÂ®chissement interroge betterdiscord.app et la recherche GitHub en direct pour faire apparaÃƒÂ®tre les thÃƒÂ¨mes publiÃƒÂ©s depuis le dernier snapshot ; un dÃƒÂ©pÃƒÂ´t GitHub peut aussi ÃƒÂªtre ajoutÃƒÂ© ÃƒÂ  la main (`owner/repo`) s'il n'est pas encore indexÃƒÂ©. Depuis la v1.15.27, les thÃƒÂ¨mes en ligne sont rechargÃƒÂ©s ÃƒÂ  chaque dÃƒÂ©marrage pour rÃƒÂ©cupÃƒÂ©rer automatiquement leur derniÃƒÂ¨re version (option **Mettre ÃƒÂ  jour automatiquement les thÃƒÂ¨mes en ligne** dans les paramÃƒÂ¨tres RedTiger). Voir [`src/components/settings/tabs/shop/README.md`](src/components/settings/tabs/shop/README.md).

## Boutique de plugins

La page **Plugins** propose une bascule entre tes plugins RedTiger et une boutique calquÃƒÂ©e sur [betterdiscord.app/plugins](https://betterdiscord.app/plugins) : vignettes et aperÃƒÂ§us en grand, recherche, tri, filtres par tags, favoris et installation en un clic. Le catalogue est rÃƒÂ©cupÃƒÂ©rÃƒÂ© en direct (avec un snapshot local de secours), et les plugins BetterDiscord tÃƒÂ©lÃƒÂ©chargÃƒÂ©s sont chargÃƒÂ©s via une couche de compatibilitÃƒÂ© `BdApi`. Depuis la v1.15.29, chaque plugin installÃƒÂ© peut ÃƒÂªtre mis ÃƒÂ  jour individuellement, comme dans BetterDiscord/Vencord, directement depuis **Mes plugins** ou depuis la Boutique : RedTiger mÃƒÂ©morise l'URL source, compare la version du fichier avec la derniÃƒÂ¨re version publiÃƒÂ©e, affiche `v1.2.3 Ã¢â€ â€™ v1.3.0` et propose **Mettre ÃƒÂ  jour** ou **Tout mettre ÃƒÂ  jour** (le plugin est relancÃƒÂ© automatiquement aprÃƒÂ¨s la mise ÃƒÂ  jour). Depuis la v1.15.30, **Mes plugins** affiche les plugins installÃƒÂ©s avec les mÃƒÂªmes cartes que la boutique (vignette, badges, auteur, description, tags et actions), et la couche `BdApi` suit les signatures officielles de BetterDiscord (`Patcher` avec `caller`, `Data` synchrone, filtres `Webpack.Filters` complets, `waitForModule` en Promise, `Components.Button/Flex/Text`, `ContextMenu`, `ReactUtils`) pour charger un maximum de plugins existants. Depuis la v1.15.31, l'onglet **Mises ÃƒÂ  jour** contient aussi la vÃƒÂ©rification et les versions des plugins BetterDiscord, juste sous la mise ÃƒÂ  jour de RedTiger. Depuis la v1.15.32, les plugins RedTiger de **Mes plugins** utilisent les mÃƒÂªmes cartes que la boutique (vignette, badges Ã‚Â« ActivÃƒÂ©/DÃƒÂ©sactivÃƒÂ© Ã‚Â» et Ã‚Â« Nouveau Ã‚Â», auteur, description, tags, bouton RÃƒÂ©glages/Infos et interrupteur). Depuis la v1.15.33, les plugins installÃƒÂ©s reliÃƒÂ©s ÃƒÂ  un dÃƒÂ©pÃƒÂ´t GitHub affichent automatiquement une **image d'aperÃƒÂ§u GitHub** (repli sur l'avatar du propriÃƒÂ©taire), mÃƒÂªme s'ils ne font pas partie du catalogue BetterDiscord. Un plugin qui lÃƒÂ¨ve une erreur est isolÃƒÂ© (toast + journal) au lieu de casser tout Discord, et un bouton **Recharger** relance un plugin sans redÃƒÂ©marrer Discord. En cas de plugin rÃƒÂ©calcitrant, active le mode sans ÃƒÂ©chec puis dÃƒÂ©sactive ou supprime le plugin fautif. Depuis la v1.15.37, la couche `BdApi` fournit `Net.fetch` via le processus principal (tÃƒÂ©lÃƒÂ©chargements sans blocage CORS), `Plugins.folder` et un `require("fs")`/`require("path")` minimal : la bibliothÃƒÂ¨que **BDFDB** et les plugins qui en dÃƒÂ©pendent (DevilBro / mwittrien) peuvent se tÃƒÂ©lÃƒÂ©charger et s'installer automatiquement.

## Mode sans ÃƒÂ©chec

La case **Mode sans ÃƒÂ©chec** de l'installateur (ou la banniÃƒÂ¨re affichÃƒÂ©e en haut de Discord) laisse les thÃƒÂ¨mes et plugins installÃƒÂ©s mais empÃƒÂªche leur chargement au dÃƒÂ©marrage. C'est le moyen de rÃƒÂ©cupÃƒÂ©rer un Discord qui plante ÃƒÂ  cause d'un thÃƒÂ¨me, d'un QuickCSS ou d'un plugin : active le mode sans ÃƒÂ©chec, relance Discord, puis dÃƒÂ©sactive ou supprime le composant fautif. La banniÃƒÂ¨re propose **DÃƒÂ©sactiver et redÃƒÂ©marrer** pour revenir ÃƒÂ  la personnalisation normale.

## Client Phoenix

Discord peut dÃƒÂ©marrer soit le client classique Electron (`app-*`, compatible RedTiger), soit le nouveau client natif **Phoenix** (`phoenix-*`, ÃƒÂ©crit en Rust/C++, sans moteur JavaScript). L'installateur dÃƒÂ©tecte Phoenix, permet de le sÃƒÂ©lectionner pour le prochain lancement (fichier `launcher_settings.toml`) ou de le lancer directement. **RedTiger et tes plugins ne se chargent pas dans Phoenix** : ce client n'exÃƒÂ©cute pas de JavaScript injectable, et RedTiger ne modifie pas ses binaires natifs. Depuis la v1.15.36, l'installateur contient **deux onglets**, comme deux installateurs dans un seul EXE : **Installateur RedTiger (client classique)** avec le choix de branche, Installer/Reparer/Desinstaller, le mode sans echec et le bouton **Lancer Discord (RedTiger)** ; et **Installateur Phoenix (sans RedTiger)** qui detecte la version et le chemin de Phoenix, permet de le lancer ou de le definir comme client de demarrage, et explique noir sur blanc pourquoi RedTiger ne peut pas s'y installer. Selectionner Phoenix ne desinstalle jamais RedTiger du client classique : les deux installations restent independantes. Nitro est lie a ton compte Discord : il fonctionne sur les deux clients et RedTiger n'y touche pas.

## DÃƒÂ©pannage

- **Ã‚Â« Aucune mise ÃƒÂ  jour trouvÃƒÂ©e Ã‚Â»** dans l'onglet RedTiger : c'est normal si ta version est dÃƒÂ©jÃƒÂ  la derniÃƒÂ¨re publiÃƒÂ©e. Les plugins BetterDiscord ont leurs propres mises ÃƒÂ  jour : **ParamÃƒÂ¨tres Ã¢â€ â€™ Plugins Ã¢â€ â€™ Mes plugins** (ou **Boutique BetterDiscord**) Ã¢â€ â€™ **VÃƒÂ©rifier les mises ÃƒÂ  jour**, puis **Mettre ÃƒÂ  jour** sur chaque plugin.
- Un plugin BetterDiscord plante : ouvre **ParamÃƒÂ¨tres Ã¢â€ â€™ Plugins Ã¢â€ â€™ Boutique**, puis clique **Recharger** sur le plugin concernÃƒÂ©. Un message d'erreur s'affiche sans faire tomber le reste de Discord. Si le problÃƒÂ¨me persiste, active le mode sans ÃƒÂ©chec et dÃƒÂ©sactive le plugin.
- Un thÃƒÂ¨me en ligne ne se met pas ÃƒÂ  jour : vÃƒÂ©rifie que **Mettre ÃƒÂ  jour automatiquement les thÃƒÂ¨mes en ligne** est activÃƒÂ©, puis relance Discord. Le thÃƒÂ¨me est rechargÃƒÂ© depuis sa source ÃƒÂ  chaque dÃƒÂ©marrage.
- `TypeError: ... .resolveLang is not a function` : corrigÃƒÂ© en v1.15.26. Le plugin Shiki utilisait un module interne de Discord qui a changÃƒÂ© de forme ; il retombe dÃƒÂ©sormais proprement sur son propre surligneur au lieu de casser l'interface.

## Mises ÃƒÂ  jour

L'updater intÃƒÂ©grÃƒÂ© tÃƒÂ©lÃƒÂ©charge les fichiers de la derniÃƒÂ¨re release GitHub et les applique au redÃƒÂ©marrage. Depuis la v1.15.23, il compare le hash de la release au hash rÃƒÂ©ellement installÃƒÂ© (et non plus seulement ÃƒÂ  celui compilÃƒÂ© dans le processus en cours) : une mise ÃƒÂ  jour appliquÃƒÂ©e n'est donc plus proposÃƒÂ©e en boucle. Si une mise ÃƒÂ  jour vient d'ÃƒÂªtre tÃƒÂ©lÃƒÂ©chargÃƒÂ©e, quitte complÃƒÂ¨tement Discord (y compris l'icÃƒÂ´ne dans la zone de notification) puis relance-le.

