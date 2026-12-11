# Boutique de thèmes

La **Boutique** est une catégorie native des paramètres RedTiger (ce n'est pas un plugin). Elle rassemble deux catalogues :

- **BetterDiscord** : les thèmes de [betterdiscord.app](https://betterdiscord.app/themes) ;
- **GitHub** : des thèmes Discord trouvés via GitHub (`discord-theme`, `betterdiscord-theme`, `vencord-theme`, etc.).

Chaque thème peut être installé ou supprimé en un clic.

## Fonctionnalités

- **Deux sources** : filtre **Tout / BetterDiscord / GitHub** avec compteurs.
- **Catalogue BetterDiscord** : 112 thèmes, triés par défaut par téléchargements.
- **Catalogue GitHub** : 74 dépôts de thèmes triés par étoiles, dont 69 installables.
- **Métriques GitHub** : étoiles, forks, abonnés (`watchers`) et issues ouvertes sont stockés dans le catalogue. Les **vues ne sont pas exposées publiquement par GitHub** : elles ne sont donc pas affichées.
- **Recherche instantanée** par nom, auteur, description ou tag/topic.
- **Filtres par tags** cumulables, adaptés à la source sélectionnée.
- **Tri** : populaires (téléchargements ou étoiles), likes/forks, nom (A → Z), récents/mis à jour.
- **Aperçus visuels** : miniature sur chaque carte, galerie plein écran au clic avec navigation clavier (← →), miniatures et fermeture par `Échap` ou clic extérieur.
- **Installer / Supprimer** en un clic, avec badge « Installé » et compteur global.
- **Favoris** : clique sur l'étoile d'une carte (ou dans l'aperçu) pour enregistrer un thème, puis active le filtre **Favoris** pour le retrouver et l'installer plus tard. Les favoris sont conservés dans `Settings.shopFavorites`.
- **Filtre « Installés uniquement »** pour retrouver rapidement ce qui est actif.
- **Rafraîchir** : recharge les deux catalogues depuis le dépôt GitHub (les catalogues embarqués restent disponibles hors ligne).
- **Ajout manuel** d'un lien direct vers un fichier `.css`.
- **Lien Détails / GitHub** vers la page d'origine du thème.

## Fonctionnement technique

Les thèmes sont installés en ajoutant leur URL CSS dans `Settings.themeLinks`. C'est exactement le mécanisme des « Online Themes » de RedTiger : `Themes.ts` écoute `themeLinks` et applique immédiatement la feuille de style. La suppression retire l'URL de cette même liste.

Aucun fichier n'est écrit localement : `RedTigerNative.themes.uploadTheme` et `deleteTheme` sont réservés au web et ne fonctionnent pas sur le client desktop.

### Catalogues

Les catalogues sont stockés dans `themes/` à la racine du dépôt :

- `themes/store.json` (BetterDiscord) : les URLs CSS sont **épinglées à un commit** (`latestRelease.rawPath`). Les miniatures utilisent `https://betterdiscord.app/image/{thumbnailId}`.
- `themes/github-store.json` (GitHub) : généré par `scripts/gen-github-store.mjs`. Les URLs d'installation passent par **jsDelivr** :

  ```text
  https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/{cssPath}
  ```

  jsDelivr résout mieux les `@import` relatifs que `raw.githubusercontent.com`. Quand aucun fichier CSS n'est trouvé dans l'arbre du dépôt, le générateur tente un asset `.css` de la dernière release ; sinon la carte reste consultable mais n'est pas installable.

Les deux fichiers sont importés dans le bundle au moment du build : la boutique s'affiche instantanément et fonctionne hors ligne. Le bouton **Rafraîchir** tente de récupérer des versions plus récentes depuis :

1. `https://raw.githubusercontent.com/aznoham-coder/RedTiger/main/themes/store.json` et `.../github-store.json`
2. `https://cdn.jsdelivr.net/gh/aznoham-coder/RedTiger@main/themes/...` (repli)

### Images

Les aperçus GitHub proviennent :

1. des images du README et des fichiers de preview du dépôt (`raw.githubusercontent.com`) ;
2. de `https://opengraph.githubassets.com/1/{owner}/{repo}` en repli ;
3. des pièces jointes GitHub (`github.com/user-attachments/...`), qui redirigent vers `github-production-user-asset-6210df.s3.amazonaws.com`.

Seuls les hôtes d'images nécessaires sont autorisés dans le CSP (voir plus bas). Les images cassées sont masquées et remplacées par un repli visuel.

## Régénérer les catalogues

```bash
node scripts/gen-theme-store.mjs
GITHUB_TOKEN=$(gh auth token) node scripts/gen-github-store.mjs
```

Le générateur GitHub interroge l'API de recherche (`discord theme`, topics associés), filtre les clients/mods/bots/collections/plugins/outils, puis conserve les 60 à 90 dépôts les plus étoilés. Il nécessite un token (`GITHUB_TOKEN` ou `GH_TOKEN`) et consomme environ 300 requêtes API.

## CSP

Dans `src/main/csp/index.ts` :

- `betterdiscord.app` est autorisé en `img-src` pour les miniatures ;
- `*.githubusercontent.com` couvre `raw.`, `user-images.`, `objects.`, `private-user-images.` et `avatars.githubusercontent.com` ;
- `opengraph.githubassets.com` et `github-production-user-asset-6210df.s3.amazonaws.com` sont autorisés en `img-src` ;
- `github.com`, `*.github.io`, `raw.githubusercontent.com` et `cdn.jsdelivr.net` étaient déjà autorisés.

## Dépannage

- **Les miniatures ne s'affichent pas** : vérifie la connexion et que les domaines ci-dessus sont autorisés dans le CSP. Un repli avec l'icône pinceau est affiché à la place.
- **Un thème ne s'applique pas** : ouvre l'onglet **Themes → Online Themes** et vérifie que l'URL est bien présente. Certains thèmes dépendent de `@import` externes bloqués par le CSP ou d'une version de Discord incompatible.
- **Une carte GitHub affiche « Indisponible »** : le dépôt ne contient aucun fichier CSS détectable et sa dernière release n'expose pas d'asset `.css`. Le bouton **GitHub** reste disponible.
- **Le rafraîchissement échoue** : les catalogues embarqués restent utilisables ; réessaie plus tard ou vérifie que le dépôt est accessible.
