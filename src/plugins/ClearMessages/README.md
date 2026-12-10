# ClearMessages

Supprime **tes propres messages** dans le salon courant via des commandes texte.

## Commandes

- `%clear <nombre>` : supprime tes `nombre` derniers messages (maximum **70**).
- `%clearall` : supprime **tous tes messages** du salon, par lots de 10 toutes les 3 secondes.

## Notes

- Les commandes sont interceptées avant l'envoi : elles ne sont pas postées dans le salon.
- Seuls tes messages sont concernés ; les messages des autres ne sont jamais touchés.
- Pour un nettoyage complet multi-serveurs/MP, préfère `/supall` (analyse, estimation, rapport).
- Discord limite la vitesse de suppression : en cas de `429`, attends un peu avant de relancer.
