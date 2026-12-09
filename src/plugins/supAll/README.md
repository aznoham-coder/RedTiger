# SupAll

Ajoute la commande slash **`/supall`** qui supprime **tes propres messages** dans les serveurs, les MP (amis) et les groupes que tu choisis.

## Utilisation

1. Tape `/supall` dans la barre de message.
2. Le panneau affiche **trois catégories** :
   - **Serveurs** : la liste de tes serveurs (icône + nom) ;
   - **Amis** : tes conversations privées (avatar, nom d'affichage et pseudo `@`) ;
   - **Groupes** : tes groupes MP (icône, nom du groupe et liste des membres).
3. Coche les conversations à nettoyer :
   - boutons **Tout** / **Rien** dans chaque catégorie ;
   - boutons **Tout sélectionner** / **Tout désélectionner** pour tout d'un coup ;
   - champ de **filtre** pour retrouver un serveur, un ami ou un groupe.
4. Clique sur **Continuer**, puis **Supprimer définitivement**.
5. Une barre de progression affiche l'avancement et le nombre de messages supprimés. Le bouton **Arrêter** interrompt proprement le nettoyage.

## Ce que le plugin fait

- Supprime uniquement les messages dont **tu es l'auteur**.
- Dans les serveurs, utilise la recherche Discord (`author_id`) puis supprime chaque message.
- Dans les MP et groupes, parcourt l'historique du salon et supprime tes messages.
- Ne supprime **jamais** les salons, les serveurs, les MP ni les groupes : seuls les messages partent.

## Limites

- Discord limite fortement la vitesse de suppression. Un gros historique peut donc prendre du temps ; l'opération peut être arrêtée à tout moment.
- Si l'index de recherche d'un serveur n'est pas disponible, ce serveur est ignoré (réessaie plus tard).
- Les messages supprimés ne peuvent pas être récupérés.

## Sécurité

- Aucune suppression n'est lancée sans passer par l'écran de confirmation.
- Les messages des autres utilisateurs ne sont jamais touchés.
- Fermer la fenêtre pendant l'opération équivaut à cliquer sur **Arrêter**.
