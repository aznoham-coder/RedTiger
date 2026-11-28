RED TIGER INSTALLER - EXE UNIQUE
================================

Fichier cree :
  dist\RedTigerInstaller.exe   (environ 8,2 Mo)
Source :
  RedTigerGUI.cs

Le GUI n'a PAS ete lance lors de sa creation. Seul le compilateur a tourne.

Pourquoi un seul EXE ?
----------------------
Avant il y avait :
  - dist\RedTigerInstaller.exe
  - dist\Installer\RedTigerInstallerCli.exe
  - dist\RedTigerInstallerGUI.exe
Les deux premiers etaient le MEME binaire CLI (hash identique).
Ils ont ete remplaces par un seul EXE : le GUI avec le CLI integre
en ressource ("RedTigerCli.exe" dans l'assembly).

Ce que fait l'EXE unique
------------------------
- Sans argument : ouvre la fenetre graphique (GUI).
- Avec arguments : mode CLI silencieux, sortie ecrite dans
  dist\RedTigerInstaller-cli.log et code de retour transmis.
  Exemple : RedTigerInstaller.exe --install --branch auto
- scripts\runInstaller.mjs appelle maintenant directement
  dist\RedTigerInstaller.exe (plus besoin de dist\Installer).
- Le CLI est extrait dans %TEMP%\RedTigerInstaller\ si besoin.
- Variables posees automatiquement :
    REDTIGER_USER_DATA_DIR = dossier RedTiger
    REDTIGER_DEV_INSTALL   = 1
    VENCORD_USER_DATA_DIR  = dossier RedTiger
    VENCORD_DEV_INSTALL    = 1

Boutons du GUI
--------------
Installer / Mettre a jour, Reparer, Desinstaller,
Installer/Retirer OpenAsar, Aide CLI, Ouvrir Discord, Fermer.
Branche : auto / stable / ptb / canary.
Champ "Emplacement personnalise" : passe --location au CLI.

Important
---------
- Ferme Discord avant d'installer, reparer ou desinstaller.
- Le CLI verifie/telecharge les builds depuis GitHub sauf en dev install.
- Aucun mot de passe, token ou compte n'est demande par cet EXE.

Recompilation
-------------
  "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize+ /out:"dist\RedTigerInstaller.exe" /resource:"dist\Installer\RedTigerInstallerCli.exe",RedTigerCli.exe /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll RedTigerGUI.cs

Note : pour recompiler, il faut remettre le fichier CLI source dans
dist\Installer\RedTigerInstallerCli.exe (ou adapter le chemin /resource).
