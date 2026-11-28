RED TIGER INSTALLER GUI - mode d'emploi
========================================

Fichier cree :
  RedTiger\dist\RedTigerInstallerGUI.exe   (14 Ko)
Source :
  RedTigerGUI.cs

Le GUI n'a PAS ete lance lors de sa creation. Seul le compilateur a tourne.

Pourquoi ?
----------
RedTigerInstaller.exe et RedTigerInstallerCli.exe sont le MEME fichier
(hash SHA256 identique) : c'est le build CLI du Vencord Installer, donc
pas de fenetre graphique. Le GUI fourni ici sert de devanture graphique.

Ce que fait le GUI
------------------
- Lance dist\Installer\RedTigerInstallerCli.exe avec les memes variables
  que scripts\runInstaller.mjs :
    REDTIGER_USER_DATA_DIR = dossier RedTiger
    REDTIGER_DEV_INSTALL   = 1
    VENCORD_USER_DATA_DIR  = dossier RedTiger
    VENCORD_DEV_INSTALL    = 1
- Affiche la sortie du CLI dans la fenetre (codes ANSI retires).
- Boutons : Installer/Mettre a jour, Reparer, Desinstaller,
  Installer/Retirer OpenAsar, Aide CLI, Ouvrir Discord, Fermer.
- Branche Discord : auto / stable / ptb / canary.
- Champ "Emplacement personnalise" : passe --location au CLI
  (exclusif avec --branch, le GUI gere le choix).

Important
---------
- Ferme Discord avant d'installer, reparer ou desinstaller.
- Le CLI télécharge/verifie les builds depuis GitHub sauf en dev install.
- Aucun mot de passe, token ou compte n'est demande par ce GUI.

Recompilation
-------------
  "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /out:"RedTiger\dist\RedTigerInstallerGUI.exe" /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll RedTigerGUI.cs
