# AntiGroupDMs

Quitte automatiquement les groupes (group DMs) dans lesquels quelqu'un t'ajoute, **sans envoyer le message système « X a quitté le groupe »**.

## Comportement

- Dès que tu es ajouté à un groupe (création avec toi dedans, ajout à un groupe existant, ou invitation acceptée), le plugin quitte le groupe.
- La détection ne dépend pas uniquement des événements Discord : le plugin vérifie aussi la liste des conversations privées toutes les 3 secondes. Si un groupe apparaît sans événement (`CHANNEL_CREATE` manqué, invitation, reconnexion...), il est quand même quitté.
- Le départ est silencieux grâce au paramètre `silent=true` de l'API Discord (`DELETE /channels/{id}`), donc les autres membres ne reçoivent ni message système ni notification.
- Les groupes dans lesquels tu étais déjà avant l'activation du plugin ne sont **jamais** quittés.
- Les groupes que tu crées toi-même ne sont pas quittés (désactivable dans les paramètres du plugin).
- Le plugin est activé par défaut.

## Paramètres

| Paramètre | Par défaut | Description |
| --- | --- | --- |
| Leave without sending the "left the group" message | Activé | Utilise `silent=true` pour ne pas notifier les autres membres. |
| Never leave group DMs that you created yourself | Activé | Ignore les groupes dont tu es le propriétaire. |

## Mise à jour

Lance la mise à jour depuis les paramètres de RedTiger (Paramètres → Updater → Update), puis redémarre Discord. L'installeur publié avec la release contient déjà cette version si tu préfères réinstaller.

## Installation manuelle (développement)

Copie le dossier `antiGroupDMs` dans `src/plugins/` de ton dépôt RedTiger, puis rebuild :

```sh
pnpm build --dev
pnpm inject
```

Redémarre Discord, puis active **AntiGroupDMs** dans Paramètres → Plugins.
