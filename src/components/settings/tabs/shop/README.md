# Boutique de thèmes

La **Boutique** est une catégorie native des paramètres RedTiger (ce n'est pas un plugin). Elle reprend le catalogue de thèmes de [betterdiscord.app](https://betterdiscord.app/themes) et permet de les installer ou de les supprimer en un clic.

## Fonctionnalités

- **Catalogue complet** : 112 thèmes BetterDiscord, triés par défaut par nombre de téléchargements.
- **Recherche instantanée** par nom, auteur, description ou tag.
- **Filtres par tags** (transparent, dark, anime, customizable, etc.), cumulables.
- **Tri** : téléchargements, mentions J'aime, nom (A → Z), date d'ajout.
- **Miniatures** issues du catalogue BetterDiscord, avec repli visuel si l'image est indisponible.
- **Installer / Supprimer** en un clic, avec badge « Installé » et compteur global.
- **Filtre « Installés uniquement »** pour retrouver rapidement ce qui est actif.
- **Rafraîchir** : recharge le catalogue depuis le dépôt GitHub (le catalogue embarqué reste disponible hors ligne).
- **Ajout manuel** d'un lien direct vers un fichier `.css`.
- **Lien Détails** vers la page du thème sur betterdiscord.app.

## Fonctionnement technique

Les thèmes sont installés en ajoutant leur URL CSS dans `Settings.themeLinks`. C'est exactement le mécanisme des « Online Themes » de RedTiger : `Themes.ts` écoute `themeLinks` et applique immédiatement la feuille de style. La suppression retire l'URL de cette même liste.

Aucun fichier n'est écrit localement : `RedTigerNative.themes.uploadTheme` et `deleteTheme` sont réservés au web et ne fonctionnent pas sur le client desktop.

Le catalogue est stocké dans `themes/store.json` à la racine du dépôt. Les URLs CSS sont **épinglées à un commit** (`latestRelease.rawPath`) pour garantir que le thème installé ne change pas silencieusement. Les miniatures utilisent `https://betterdiscord.app/image/{thumbnailId}`.

Le fichier est importé dans le bundle au moment du build : la boutique s'affiche donc instantanément et fonctionne hors ligne. Le bouton **Rafraîchir** tente de récupérer une version plus récente depuis :

1. `https://raw.githubusercontent.com/aznoham-coder/RedTiger/main/themes/store.json`
2. `https://cdn.jsdelivr.net/gh/aznoham-coder/RedTiger@main/themes/store.json` (repli)

## Régénérer le catalogue

```bash
node scripts/gen-theme-store.mjs
```

Le script lit `https://betterdiscord.app/themes/__data.json` (format SvelteKit aplati, devalue), reconstruit les objets, ne garde que les entrées dont la dernière release pointe vers un `.css` en HTTPS, puis trie par téléchargements.

## CSP

`betterdiscord.app` est autorisé en `img-src` dans `src/main/csp/index.ts` pour les miniatures. Les URLs raw GitHub des thèmes utilisent déjà `raw.githubusercontent.com` (autorisé en `connect-src`, `img-src`, `style-src` et `font-src`).

## Dépannage

- **Les miniatures ne s'affichent pas** : vérifie la connexion et que `betterdiscord.app` est autorisé dans le CSP. Un repli avec l'icône pinceau est affiché à la place.
- **Un thème ne s'applique pas** : ouvre l'onglet **Themes → Online Themes** et vérifie que l'URL est bien présente. Certains thèmes dépendent de `@import` externes bloqués par le CSP ou d'une version de Discord incompatible.
- **Le rafraîchissement échoue** : le catalogue embarqué reste utilisable ; réessaie plus tard ou vérifie que le dépôt est accessible.
