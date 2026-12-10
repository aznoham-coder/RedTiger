# fakeProfile

Débloque localement les **effets de profil**, **thèmes**, **décorations d'avatar**, **nameplates** et **badges personnalisés** sans Nitro.

## Utilisation

- Active le plugin dans **Paramètres → Plugins**.
- Ouvre **Paramètres → Profil** : une section `fakeProfile` permet de choisir effets, thème, décoration, bannière et badges.
- Configure les options du plugin :
  - **Enable Profile Effects** ;
  - **Enable Nameplate** ;
  - **Enable Profile Themes** ;
  - **Enable Custom Badges** ;
  - **Enable Avatar Decorations** ;
  - **Nitro First** (priorité entre ton vrai Nitro et le profil fake) ;
  - **Voice Background** (utilise la bannière fake comme fond de vocal).

## Notes importantes

- Le plugin interroge l'API tierce **`fakeprofile.sampath.me`** (projet open source `fakeProfile` de Sampath) pour récupérer la liste des effets/décorations et les profils partagés. Des **identifiants utilisateur Discord** peuvent être transmis à ce service pour afficher un profil. Si tu ne veux pas de cet échange, désactive le plugin.
- Tout est **côté client** : les autres utilisateurs ne voient pas nécessairement ces éléments, et Discord peut considérer le déblocage de cosmétiques comme contraire à ses conditions d'utilisation.
- Aucune modification n'est faite sur ton compte côté serveur.
