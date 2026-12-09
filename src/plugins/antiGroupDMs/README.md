# AntiGroupDMs

Quitte automatiquement les groupes (group DMs) dans lesquels quelqu'un t'ajoute, **sans envoyer le message système « X a quitté le groupe »**.

## Comportement

- Dès que tu es ajouté à un groupe, le plugin quitte le groupe immédiatement.
- Le départ est silencieux grâce au paramètre `silent=true` de l'API Discord (`DELETE /channels/{id}`), donc les autres membres ne reçoivent ni message système ni notification.
- Les groupes dans lesquels tu étais déjà avant l'activation du plugin ne sont **jamais** quittés.
- Les groupes que tu crées toi-même ne sont pas quittés (désactivable dans les paramètres du plugin).

## Paramètres

| Paramètre | Par défaut | Description |
| --- | --- | --- |
| Leave without sending the "left the group" message | Activé | Utilise `silent=true` pour ne pas notifier les autres membres. |
| Never leave group DMs that you created yourself | Activé | Ignore les groupes dont tu es le propriétaire. |

## Installation

Copie le dossier `antiGroupDMs` dans `src/plugins/` de ton dépôt RedTiger, puis rebuild :

```sh
pnpm build --dev
pnpm inject
```

Redémarre Discord, puis active **AntiGroupDMs** dans Paramètres → Plugins.
