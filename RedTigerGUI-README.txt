RED TIGER INSTALLER - EXE UNIQUE ET PORTABLE
=============================================

Fichier a donner :
  dist\RedTigerInstaller.exe   (environ 8,7 Mo)
Source :
  RedTigerGUI.cs

Le GUI n'a PAS ete lance lors de sa creation. Seul le compilateur a tourne.

Portabilite (important)
-----------------------
Il n'y a PLUS aucun chemin code en dur vers "C:\Users\chefn\...".
L'EXE contient en ressources :
  - RedTigerCli.exe  (le CLI d'installation)
  - patcher.js
  - preload.js
  - renderer.js
  - renderer.css

Au premier lancement, l'EXE cree automatiquement :
  %LOCALAPPDATA%\RedTiger\dist\
et y ecrit patcher.js, preload.js, renderer.js, renderer.css et package.json.
Les fichiers deja presents ne sont pas ecrases a chaque ouverture : les mises
a jour telechargees par l'updater restent en place. Seuls les boutons
"Installer / Mettre a jour" et "Reparer" (et le mode sans fenetre) reecrivent
les fichiers integres.

Le CLI recoit ensuite :
  VENCORD_USER_DATA_DIR = %LOCALAPPDATA%\RedTiger
  REDTIGER_USER_DATA_DIR = %LOCALAPPDATA%\RedTiger
  VENCORD_DEV_INSTALL   = 1
  REDTIGER_DEV_INSTALL  = 1

Ainsi Discord est patche avec un chemin ABSOLU CORRECT POUR CHAQUE PC,
sans telechargement de builds (tout est integre). Ca marche hors ligne.

Utilisation sur un autre PC
---------------------------
1. Copier uniquement RedTigerInstaller.exe sur le PC.
2. Fermer Discord.
3. Double-cliquer sur RedTigerInstaller.exe.
4. Cliquer sur "Installer".
5. Relancer Discord.

Interface
---------
L'interface Vencord a ete remplacee par le petit popup demande :
branche Discord, emplacement optionnel, bouton "Installer" et ligne de statut.
Les boutons secondaires restent : Reparer, Desinstaller, OpenAsar,
Retirer OpenAsar, Aide, Ouvrir Discord.

Si le PC etait deja patché avec un ancien chemin (ex: celui de chefn),
l'installation remplace le patch automatiquement.

Comportement de l'EXE
---------------------
- Sans argument : fenetre graphique.
- Avec arguments : mode CLI silencieux, sortie dans
  %LOCALAPPDATA%\RedTiger\dist\RedTigerInstaller-cli.log.
  Exemple : RedTigerInstaller.exe --install --branch auto

scripts\runInstaller.mjs appelle directement dist\RedTigerInstaller.exe
sans surcharger les variables d'environnement : l'EXE gere tout lui-meme.

Categorie Updater dans Discord
------------------------------
L'updater est maintenant relie a :
  https://github.com/aznoham-coder/RedTiger
Il utilise l'API GitHub (mode standalone), plus l'ancien updater "git local"
qui renvoyait "An unknown error occurred." sans depot git a cote de l'EXE.

Une release est deja publiee :
  https://github.com/aznoham-coder/RedTiger/releases/tag/v1.0.0
Son titre se termine par "redtiger" : l'updater la considere comme la version
installee et affiche "a jour" sans erreur.

Pour publier une mise a jour plus tard :
1. Recompiler avec :
   REDTIGER_REMOTE=aznoham-coder/RedTiger REDTIGER_HASH=redtiger pnpm build --standalone --dev
2. Recompiler RedTigerInstaller.exe avec les nouveaux fichiers dist.
3. Creer une release GitHub dont le titre se termine par un hash different,
   avec les assets patcher.js, preload.js, renderer.js et renderer.css.
L'updater detectera alors la nouvelle version et proposera le telechargement.

Boutons du GUI
--------------
Installer, Reparer, Desinstaller,
Installer/Retirer OpenAsar, Aide CLI, Ouvrir Discord.
Branche : auto / stable / ptb / canary.
Champ "Emplacement personnalise" : passe --location au CLI.

Important
---------
- Fermer Discord avant installer, reparer ou desinstaller.
- Aucun mot de passe, token ou compte n'est demande.
- Le dossier de travail de l'utilisateur reste dans %LOCALAPPDATA%.

Recompilation
-------------
D'abord regenerer les builds avec pnpm (jamais npm) :
  node <chemin>\pnpm\bin\pnpm.mjs build --standalone --dev
avec REDTIGER_REMOTE=aznoham-coder/RedTiger et REDTIGER_HASH=redtiger.

Il n'y a plus qu'UN seul EXE dans le projet : dist\RedTigerInstaller.exe.
Le CLI n'est plus laisse a cote (il ne faut pas le lancer : il ouvre un
terminal avec le menu "Install Vencord"). Il est integre dans l'EXE GUI.

Avant de recompiler le GUI, extraire le CLI de l'EXE precedent vers le temp :
  resource RedTigerCli.exe -> %TEMP%\opencode\RedTigerCli.exe
Puis garder les 4 builds dans dist :
  dist\patcher.js
  dist\preload.js
  dist\renderer.js
  dist\renderer.css

Commande (CLI temporaire) :
  "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize+ /out:"dist\RedTigerInstaller.exe" /resource:"%TEMP%\opencode\RedTigerCli.exe",RedTigerCli.exe /resource:"dist\patcher.js",patcher.js /resource:"dist\preload.js",preload.js /resource:"dist\renderer.js",renderer.js /resource:"dist\renderer.css",renderer.css /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll RedTigerGUI.cs

Les messages du CLI sont reformes a l'affichage : "Vencord" devient
"RedTiger" dans la fenetre et dans le log, meme si le binaire CLI interne
garde ses anciens textes.
