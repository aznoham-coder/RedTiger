# Boutique de thèmes

La **Boutique** est une catégorie native des paramètres RedTiger (ce n'est pas un plugin). Elle rassemble deux catalogues :

- **BetterDiscord** : les thèmes de [betterdiscord.app](https://betterdiscord.app/themes) ;
- **GitHub** : des thèmes Discord trouvés via GitHub (`discord-theme`, `betterdiscord-theme`, `vencord-theme`, etc.).

Chaque thème peut être installé ou supprimé en un clic.

## Fonctionnalités

- **Deux sources** : filtre **Tout / BetterDiscord / GitHub** avec compteurs.
- **Catalogue BetterDiscord** : snapshot de 112 thèmes, triés par défaut par téléchargements.
- **Catalogue GitHub** : snapshot de 74 dépôts de thèmes triés par étoiles, dont 69 installables. Les **nouveaux dépôts** sont ajoutés à chaque rafraîchissement (recherche GitHub en direct).
- **Métriques GitHub** : étoiles, forks, abonnés (`watchers`) et issues ouvertes sont stockés dans le catalogue. Les **vues ne sont pas exposées publiquement par GitHub** : elles ne sont donc pas affichées.
- **Recherche instantanée** par nom, auteur, description ou tag/topic.
- **Filtres par tags** cumulables, adaptés à la source sélectionnée.
- **Tri** : populaires (téléchargements ou étoiles), likes/forks, nom (A → Z), récents/mis à jour.
- **Aperçus visuels** : miniature sur chaque carte, galerie plein écran au clic avec navigation clavier (← →), miniatures et fermeture par `Échap` ou clic extérieur.
- **Installer / Supprimer** en un clic, avec badge « Installé » et compteur global.
- **Favoris** : clique sur l'étoile d'une carte (ou dans l'aperçu) pour enregistrer un thème, puis active le filtre **Favoris** pour le retrouver et l'installer plus tard. Les favoris sont conservés dans `Settings.shopFavorites`.
- **Filtre « Installés uniquement »** pour retrouver rapidement ce qui est actif.
- **Rafraîchir** : interroge **betterdiscord.app** et la **recherche GitHub** pour récupérer les thèmes publiés depuis le dernier snapshot, puis fusionne le résultat avec le catalogue local. Les catalogues embarqués restent disponibles hors ligne.
- **Ajout manuel** d'un lien direct vers un fichier `.css`, ou d'un **dépôt GitHub** (`owner/repo` / URL) pour le faire apparaître immédiatement dans la boutique. Les dépôts ajoutés sont conservés dans `Settings.shopRepos`.
- **Recherche du CSS à l'installation** : si un dépôt GitHub n'expose pas encore d'URL directe, RedTiger parcourt son arborescence (et sa dernière release) au moment du clic sur **Installer**.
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

Les deux fichiers sont importés dans le bundle au moment du build : la boutique s'affiche instantanément et fonctionne hors ligne.

Au premier affichage de l'onglet (puis au clic sur **Rafraîchir**), le processus principal (`src/main/shop/index.ts`) interroge directement :

1. `https://betterdiscord.app/themes/__data.json` pour le catalogue BetterDiscord complet et à jour ;
2. `https://api.github.com/search/repositories` (topics `discord-theme`, `betterdiscord-theme`, `vencord-theme`, etc. et recherche texte) trié par mise à jour, pour capter les nouveaux dépôts.

Le résultat est fusionné avec le snapshot : les dépôts connus conservent leur URL CSS et leurs aperçus, les nouveaux arrivent avec leur aperçu OpenGraph. Les fichiers `themes/*.json` du dépôt servent de repli si le réseau ou l'API GitHub est indisponible (limite de 10 recherches/minute sans token). Les requêtes passent par le processus principal afin d'éviter les restrictions CORS du renderer.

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
- **Une carte GitHub affiche « Installer » mais l'installation échoue** : RedTiger n'a trouvé aucun fichier `.css` dans l'arborescence du dépôt ni dans sa dernière release. Le bouton **GitHub** reste disponible. Si le dépôt vient d'être créé, vérifie qu'il contient bien un fichier `.css` et réessaie.
- **Le rafraîchissement GitHub échoue ou les nouveaux dépôts n'apparaissent pas** : l'API de recherche GitHub est limitée à 10 requêtes par minute sans authentification. Attends une minute, puis reclique sur **Rafraîchir** ; en attendant, les catalogues embarqués et les dépôts ajoutés manuellement restent utilisables. La recherche GitHub peut aussi mettre quelques minutes à indexer un dépôt tout juste créé : ajoute-le via **Ajouter un dépôt GitHub** pour l'afficher immédiatement.
