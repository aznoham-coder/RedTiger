# SupAll

Ajoute la commande slash **`/supall`** qui supprime **tes propres messages** (et les images/fichiers qui y sont attachés) dans les serveurs, les MP, les groupes et les conversations avec des personnes **bloquées ou ignorées**.

## Utilisation

1. Tape `/supall` dans la barre de message.
2. Le panneau affiche **quatre onglets** :
   - **Serveurs** : la liste de tes serveurs (icône + nom) ;
   - **Amis (MP)** : tes conversations privées (avatar, nom d'affichage et pseudo `@`) ;
   - **Groupes** : tes groupes MP (icône, nom du groupe et liste des membres) ;
   - **Bloqués / ignorés** : les conversations avec les personnes que tu as bloquées ou ignorées (elles sont masquées de la liste normale de Discord).
3. Coche les conversations à nettoyer :
   - le **nombre de messages que tu as envoyés** s'affiche à côté de chaque nom (le comptage se fait en arrière-plan, avec un badge `comptage…` puis le total) ;
   - boutons **Tout** / **Rien** dans chaque onglet ;
   - boutons **Tout sélectionner** / **Tout désélectionner** pour tous les onglets d'un coup ;
   - champ de **filtre** pour retrouver une entrée par nom, pseudo ou identifiant.
4. Protège les conversations à ne **jamais** toucher (facultatif) :
   - clique sur **Protéger** à droite d'une conversation ;
   - elle reçoit un badge **Protégé**, sa case est désactivée et elle est exclue de « Tout », de « Tout sélectionner » et de la suppression, même si elle est cochée par erreur ;
   - le choix est mémorisé (DataStore) et survit aux redémarrages de Discord ; **Déprotéger** le retire.
5. Clique sur **Continuer**, puis **Supprimer définitivement**.
6. Le plugin **analyse d'abord tes messages** (nombre de messages à supprimer par serveur / MP / groupe) sans rien supprimer, puis affiche une **estimation du temps restant** avant et pendant toute la suppression. L'estimation se met à jour en continu à partir de la vitesse réelle de suppression.
7. Une barre de progression affiche l'avancement, le nombre de messages supprimés, les fichiers concernés et la vitesse. Le bouton **Arrêter** interrompt proprement le nettoyage.
8. Le bouton **Mettre en arrière-plan** ferme le panneau : l'analyse et la suppression continuent pendant que tu utilises Discord. Tape à nouveau `/supall` pour revoir la progression, arrêter ou consulter le rapport.

## Ce que le plugin fait

- Supprime uniquement les messages dont **tu es l'auteur**.
- Supprime aussi les **images, vidéos et fichiers** attachés à ces messages : Discord les retire avec le message.
- Dans les serveurs, utilise la recherche Discord (`author_id`) puis supprime chaque message.
- Dans les MP, groupes et conversations bloquées/ignorées, parcourt l'historique du salon et supprime tes messages.
- Gère les limites Discord : nouvelles tentatives automatiques en cas de `429` (avec le délai demandé), de `5xx` ou de problème réseau. Les messages non autorisés (`403`) sont comptés séparément des erreurs, et les serveurs dont l'index de recherche n'est pas prêt sont signalés sans faire échouer tout le nettoyage.
- Ne supprime **jamais** les salons, les serveurs, les MP ni les groupes : seuls les messages (et leurs pièces jointes) partent.

## Estimation du temps

Avant de supprimer quoi que ce soit, le plugin compte les messages concernés :

- pour un serveur, via la recherche Discord (nombre total de messages trouvés) ;
- pour un MP ou un groupe, en parcourant l'historique de la conversation.

Le panneau affiche alors le **temps restant estimé** pour tout supprimer. Pendant la suppression, cette estimation est recalculée en continu à partir de la vitesse réelle (messages traités par seconde) et du nombre de messages restants, y compris les messages déjà absents ou non autorisés. L'estimation reste approximative : Discord limite la vitesse de suppression et peut imposer des pauses.

## Rapport (diagnostic)

À la fin, le panneau propose :

- **Enregistrer le rapport** : télécharge un fichier texte `supall-rapport-<date>.txt` ;
- **Copier le rapport** : copie le même contenu dans le presse-papiers.

Le rapport contient :

- le compte utilisé, la date, la durée et les cibles sélectionnées ;
- le résumé (messages supprimés, images/fichiers, messages déjà absents, non autorisés, erreurs, index indisponibles) ;
- le détail par serveur / MP / groupe ;
- la liste de **chaque message supprimé** avec sa date, son salon, son identifiant, un extrait du texte et les fichiers associés ;
- les problèmes rencontrés (permissions, erreurs réseau, etc.).

## Limites

- Discord limite fortement la vitesse de suppression. Un gros historique peut donc prendre du temps ; l'estimation affichée reste approximative et l'opération peut être arrêtée ou mise en arrière-plan à tout moment.
- Si l'index de recherche d'un serveur n'est pas disponible, ce serveur est ignoré et signalé dans le rapport (relance `/supall` plus tard).
- Les messages supprimés ne peuvent pas être récupérés.

## Sécurité

- Aucune suppression n'est lancée sans passer par l'écran de confirmation, qui rappelle la liste des conversations visées et le nombre de messages connus.
- Les conversations marquées **Protégé** ne sont jamais supprimées : elles sont exclues de la sélection globale et filtrées une dernière fois au démarrage du job.
- Les messages des autres utilisateurs ne sont jamais touchés, même dans les conversations bloquées/ignorées.
- Fermer le panneau ne stoppe pas la suppression : elle continue en arrière-plan (utilise **Arrêter** pour l'interrompre).

## Mise à jour

Lance la mise à jour depuis les paramètres de RedTiger (Paramètres → Updater → Update), puis redémarre Discord. L'installeur publié avec la release contient déjà cette version si tu préfères réinstaller.
