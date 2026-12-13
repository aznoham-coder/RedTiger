using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace RedTigerInstallerGui
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            if (args != null && args.Length > 0)
            {
                Environment.Exit(MainForm.RunHeadless(args));
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    internal class MainForm : Form
    {
        private readonly Label status = new Label();
        private readonly ComboBox branch = new ComboBox();
        private readonly TextBox customLocation = new TextBox();
        private readonly Button[] actionButtons = new Button[7];
        private readonly CheckBox safeModeToggle = new CheckBox();
        private readonly CheckBox phoenixToggle = new CheckBox();
        private readonly CheckBox classicToggle = new CheckBox();
        private bool syncingDistribution;

        private readonly string exeDir;
        private readonly string userDataDir;
        private readonly string cliPath;
        private bool running;

        public MainForm()
        {
            exeDir = GetExeDir();
            userDataDir = PrepareFiles(false);
            cliPath = ExtractCli();

            Text = "Installer RedTiger";
            Size = new Size(520, 470);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            Font = new Font("Segoe UI", 9F);

            BuildUi();
            SetStatus("Pret. Ferme Discord avant d'installer.", Color.FromArgb(120, 120, 120));
        }

        private static string GetExeDir()
        {
            return AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        }

        private static string GetUserDataDir()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "RedTiger");
        }

        private static string PrepareFiles(bool force)
        {
            string userDataDir = GetUserDataDir();
            string filesDir = Path.Combine(userDataDir, "dist");
            Directory.CreateDirectory(filesDir);

            WriteResource(filesDir, "patcher.js", "patcher.js", force);
            WriteResource(filesDir, "preload.js", "preload.js", force);
            WriteResource(filesDir, "renderer.js", "renderer.js", force);
            WriteResource(filesDir, "renderer.css", "renderer.css", force);
            string packageJson = Path.Combine(filesDir, "package.json");
            if (force || !File.Exists(packageJson))
                File.WriteAllText(packageJson, "{}");
            return userDataDir;
        }

        private static void WriteResource(string dir, string suffix, string fileName, bool force)
        {
            string target = Path.Combine(dir, fileName);
            if (!force && File.Exists(target)) return;

            Assembly asm = Assembly.GetExecutingAssembly();
            foreach (string name in asm.GetManifestResourceNames())
            {
                if (name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                {
                    using (Stream resource = asm.GetManifestResourceStream(name))
                    using (FileStream fs = File.Create(target))
                    {
                        resource.CopyTo(fs);
                    }
                    return;
                }
            }
        }

        private static void ApplyEnv(ProcessStartInfo psi, string userDataDir)
        {
            psi.EnvironmentVariables["REDTIGER_USER_DATA_DIR"] = userDataDir;
            psi.EnvironmentVariables["REDTIGER_DEV_INSTALL"] = "1";
            psi.EnvironmentVariables["VENCORD_USER_DATA_DIR"] = userDataDir;
            psi.EnvironmentVariables["VENCORD_DEV_INSTALL"] = "1";
        }

        private static string ExtractCli()
        {
            string tempCli = Path.Combine(Path.GetTempPath(), "RedTigerInstaller", "RedTigerInstallerCli.exe");
            Directory.CreateDirectory(Path.GetDirectoryName(tempCli));

            Assembly asm = Assembly.GetExecutingAssembly();
            Stream resource = null;
            foreach (string name in asm.GetManifestResourceNames())
            {
                if (name.EndsWith("RedTigerCli.exe", StringComparison.OrdinalIgnoreCase))
                {
                    resource = asm.GetManifestResourceStream(name);
                    break;
                }
            }
            if (resource == null) return null;

            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(tempCli));
                using (FileStream fs = File.Create(tempCli))
                {
                    resource.CopyTo(fs);
                }
                return tempCli;
            }
            catch
            {
                return null;
            }
            finally
            {
                resource.Dispose();
            }
        }

        public static int RunHeadless(string[] args)
        {
            string exeDir = GetExeDir();
            string userDataDir = PrepareFiles(true);
            string cli = ExtractCli();
            if (cli == null) return 2;

            StringBuilder line = new StringBuilder();
            foreach (string a in args)
            {
                if (line.Length > 0) line.Append(" ");
                if (a.IndexOf(' ') >= 0) line.Append("\"").Append(a).Append("\"");
                else line.Append(a);
            }

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = cli;
            psi.Arguments = line.ToString();
            psi.WorkingDirectory = exeDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            ApplyEnv(psi, userDataDir);

            try
            {
                Process p = new Process();
                p.StartInfo = psi;
                p.Start();
                string stdout = p.StandardOutput.ReadToEnd();
                string stderr = p.StandardError.ReadToEnd();
                p.WaitForExit();

                string log = "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + Brand(line.ToString()) + Environment.NewLine
                    + "--- stdout ---" + Environment.NewLine + Brand(stdout) + Environment.NewLine
                    + "--- stderr ---" + Environment.NewLine + Brand(stderr) + Environment.NewLine;
                File.AppendAllText(Path.Combine(exeDir, "RedTigerInstaller-cli.log"), StripAnsi(log));
                return p.ExitCode;
            }
            catch
            {
                return 3;
            }
        }

        private void BuildUi()
        {
            Label intro = new Label();
            intro.Text = "Choisis ta branche Discord puis clique sur Installer :";
            intro.AutoSize = true;
            intro.Location = new Point(20, 22);

            branch.Items.AddRange(new object[] { "auto", "stable", "ptb", "canary" });
            branch.SelectedIndex = 0;
            branch.DropDownStyle = ComboBoxStyle.DropDownList;
            branch.Location = new Point(20, 50);
            branch.Size = new Size(120, 26);

            customLocation.Location = new Point(150, 50);
            customLocation.Size = new Size(230, 26);
            customLocation.Font = new Font("Segoe UI", 9F);

            Button install = MakeButton("Installer");
            install.Location = new Point(395, 50);
            install.Size = new Size(95, 26);
            install.Click += delegate { OnAction("--install"); };

            status.Location = new Point(20, 98);
            status.Size = new Size(470, 60);

            string[] labels = { "Reparer", "Desinstaller", "OpenAsar", "Retirer OpenAsar", "Aide", "Ouvrir Discord" };
            string[] args = { "--repair", "--uninstall", "--install-openasar", "--uninstall-openasar", "--help", "" };
            int x = 20;
            for (int i = 0; i < labels.Length; i++)
            {
                Button b = MakeButton(labels[i]);
                b.Location = new Point(x, 170);
                b.Size = new Size(75, 26);
                b.Font = new Font("Segoe UI", 8F);
                string actionArgs = args[i];
                b.Click += delegate { OnAction(actionArgs); };
                actionButtons[i + 1] = b;
                x += 78;
                Controls.Add(b);
            }
            actionButtons[0] = install;

            safeModeToggle.Text = "Mode sans echec (aucun theme, QuickCSS ni plugin)";
            safeModeToggle.Location = new Point(20, 204);
            safeModeToggle.Size = new Size(470, 24);
            safeModeToggle.Checked = IsSafeModeEnabled();
            safeModeToggle.CheckedChanged += delegate { SetSafeMode(safeModeToggle.Checked); };

            bool phoenixInstalled = IsPhoenixInstalled();
            phoenixToggle.Text = phoenixInstalled
                ? "Demarrer Phoenix au prochain lancement"
                : "Client Phoenix non installe sur ce PC";
            phoenixToggle.Location = new Point(10, 20);
            phoenixToggle.Size = new Size(450, 24);
            phoenixToggle.Enabled = phoenixInstalled;
            phoenixToggle.Checked = phoenixInstalled && IsPhoenixSelected();
            phoenixToggle.CheckedChanged += delegate
            {
                if (syncingDistribution) return;

                if (phoenixToggle.Checked)
                {
                    syncingDistribution = true;
                    classicToggle.Checked = false;
                    syncingDistribution = false;
                }
                else if (!classicToggle.Checked)
                {
                    syncingDistribution = true;
                    classicToggle.Checked = true;
                    syncingDistribution = false;
                }

                SetPhoenixDistribution(phoenixToggle.Checked);
            };

            Button launchPhoenix = MakeButton("Lancer Phoenix");
            launchPhoenix.Location = new Point(10, 48);
            launchPhoenix.Size = new Size(140, 26);
            launchPhoenix.Font = new Font("Segoe UI", 8F);
            launchPhoenix.Enabled = phoenixInstalled;
            launchPhoenix.Click += delegate { LaunchPhoenix(); };

            Label phoenixNote = new Label();
            phoenixNote.Text = "Client natif sans JavaScript : RedTiger ne s'y charge pas.\nTon installation RedTiger du client classique reste intacte.";
            phoenixNote.AutoSize = false;
            phoenixNote.Size = new Size(310, 32);
            phoenixNote.Location = new Point(160, 46);
            phoenixNote.ForeColor = Color.DarkOrange;

            GroupBox phoenixBox = new GroupBox();
            phoenixBox.Text = "Discord Phoenix (natif) - sans RedTiger";
            phoenixBox.Location = new Point(12, 334);
            phoenixBox.Size = new Size(480, 84);
            phoenixBox.Controls.Add(phoenixToggle);
            phoenixBox.Controls.Add(launchPhoenix);
            phoenixBox.Controls.Add(phoenixNote);

            classicToggle.Text = "Demarrer le client classique (RedTiger) au prochain lancement";
            classicToggle.Location = new Point(10, 20);
            classicToggle.Size = new Size(450, 24);
            classicToggle.Checked = !phoenixInstalled || !IsPhoenixSelected();
            classicToggle.CheckedChanged += delegate
            {
                if (syncingDistribution) return;

                if (classicToggle.Checked)
                {
                    syncingDistribution = true;
                    phoenixToggle.Checked = false;
                    syncingDistribution = false;
                    SetPhoenixDistribution(false);
                }
                else if (!phoenixToggle.Checked)
                {
                    syncingDistribution = true;
                    classicToggle.Checked = true;
                    syncingDistribution = false;
                }
            };

            Button launchClassic = MakeButton("Lancer Discord (RedTiger)");
            launchClassic.Location = new Point(10, 48);
            launchClassic.Size = new Size(180, 26);
            launchClassic.Font = new Font("Segoe UI", 8F);
            launchClassic.Click += delegate
            {
                syncingDistribution = true;
                phoenixToggle.Checked = false;
                classicToggle.Checked = true;
                syncingDistribution = false;
                SetPhoenixDistribution(false);
                OpenDiscord();
            };

            Label classicNote = new Label();
            classicNote.Text = "RedTiger fonctionne ici. Ferme Phoenix avant de lancer ce client.";
            classicNote.AutoSize = false;
            classicNote.Size = new Size(270, 20);
            classicNote.Location = new Point(200, 52);

            GroupBox classicBox = new GroupBox();
            classicBox.Text = "Discord classique (Electron) - RedTiger";
            classicBox.Location = new Point(12, 240);
            classicBox.Size = new Size(480, 84);
            classicBox.Controls.Add(classicToggle);
            classicBox.Controls.Add(launchClassic);
            classicBox.Controls.Add(classicNote);

            Controls.Add(intro);
            Controls.Add(branch);
            Controls.Add(customLocation);
            Controls.Add(install);
            Controls.Add(status);
            Controls.Add(safeModeToggle);
            Controls.Add(classicBox);
            Controls.Add(phoenixBox);
            AcceptButton = install;
        }

        private static string DiscordRoot()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Discord");
        }

        private static string LauncherSettingsPath()
        {
            return Path.Combine(DiscordRoot(), "launcher_settings.toml");
        }

        private static string ReadTextSafe(string path)
        {
            try { return File.Exists(path) ? File.ReadAllText(path) : null; }
            catch { return null; }
        }

        private static string PhoenixVersion()
        {
            string state = ReadTextSafe(Path.Combine(DiscordRoot(), "install-state", "phoenix.toml"));
            if (state == null) return null;
            Match m = Regex.Match(state, "(?m)^\\s*next\\s*=\\s*\"([^\"]+)\"");
            return m.Success ? m.Groups[1].Value : null;
        }

        private static string PhoenixExecutable()
        {
            string version = PhoenixVersion();
            if (string.IsNullOrEmpty(version)) return null;
            string dir = Path.Combine(DiscordRoot(), "phoenix-" + version);
            string exe = Path.Combine(dir, "Discord.exe");
            return File.Exists(exe) ? exe : null;
        }

        private static bool IsPhoenixInstalled()
        {
            return PhoenixExecutable() != null;
        }

        private static bool IsPhoenixSelected()
        {
            string text = ReadTextSafe(LauncherSettingsPath());
            if (text == null) return false;
            return Regex.IsMatch(text, "(?m)^\\s*distribution\\s*=\\s*\"phoenix\"");
        }

        private void SetPhoenixDistribution(bool phoenix)
        {
            try
            {
                string path = LauncherSettingsPath();
                string line = "distribution = \"" + (phoenix ? "phoenix" : "app") + "\"";
                string text = ReadTextSafe(path);
                string updated;

                if (text == null || text.Trim().Length == 0)
                    updated = line + Environment.NewLine;
                else if (Regex.IsMatch(text, "(?m)^\\s*distribution\\s*="))
                    updated = Regex.Replace(text, "(?m)^\\s*distribution\\s*=.*$", line);
                else
                    updated = line + Environment.NewLine + text;

                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, updated, new UTF8Encoding(false));

                if (phoenix)
                    SetStatus("Phoenix est un client natif sans moteur JavaScript : RedTiger et tes plugins ne peuvent pas s'y charger. Utilise « Lancer Discord (RedTiger) » dans la section Discord classique.", Color.DarkOrange);
                else
                    SetStatus("Client classique (Electron + RedTiger) selectionne pour le prochain lancement.", Color.SeaGreen);
            }
            catch (Exception ex)
            {
                SetStatus("Impossible de changer de distribution : " + ex.Message, Color.OrangeRed);
            }
        }

        private void LaunchPhoenix()
        {
            string exe = PhoenixExecutable();
            if (exe == null)
            {
                MessageBox.Show(this, "Client Phoenix introuvable sur ce PC.", "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            try
            {
                Process.Start(exe);
                SetStatus("Phoenix lance. Attention : RedTiger et tes plugins ne s'y chargent pas.", Color.DarkOrange);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static string[] SafeModeFiles()
        {
            // RedTiger runs with Discord, whose userData lives in %APPDATA%\discord, so its
            // data directory is %APPDATA%\RedTiger. We still cover LocalAppData and the
            // historical RedTigerData folder so upgrades from older installs keep working.
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            return new string[]
            {
                Path.Combine(roaming, "RedTiger", "SAFE_MODE"),
                Path.Combine(local, "RedTiger", "SAFE_MODE"),
                Path.Combine(roaming, "RedTigerData", "SAFE_MODE"),
                Path.Combine(local, "RedTigerData", "SAFE_MODE")
            };
        }

        private static bool IsSafeModeEnabled()
        {
            foreach (string marker in SafeModeFiles())
                if (File.Exists(marker)) return true;

            return false;
        }

        private void SetSafeMode(bool enabled)
        {
            try
            {
                if (enabled)
                {
                    string content = "enabled " + DateTime.Now.ToString("o") + Environment.NewLine;
                    foreach (string marker in SafeModeFiles())
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(marker));
                        File.WriteAllText(marker, content, Encoding.UTF8);
                    }
                    SetStatus("Mode sans echec active : Discord demarrera sans theme ni plugin.", Color.DarkOrange);
                }
                else
                {
                    foreach (string marker in SafeModeFiles())
                        if (File.Exists(marker)) File.Delete(marker);
                    SetStatus("Mode sans echec desactive : tes themes et plugins seront recharges.", Color.SeaGreen);
                }
            }
            catch (Exception ex)
            {
                SetStatus("Impossible de modifier le mode sans echec : " + ex.Message, Color.OrangeRed);
            }
        }

        private Button MakeButton(string text)
        {
            Button b = new Button();
            b.Text = text;
            b.Font = new Font("Segoe UI", 9F);
            return b;
        }

        private void OnAction(string actionArgs)
        {
            if (running) return;

            if (actionArgs.Length == 0)
            {
                OpenDiscord();
                return;
            }

            if (string.IsNullOrEmpty(cliPath) || !File.Exists(cliPath))
            {
                MessageBox.Show(this, "CLI integre indisponible.", "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            if (actionArgs == "--install" || actionArgs == "--repair")
                PrepareFiles(true);

            if ((actionArgs == "--install" || actionArgs == "--repair") && IsPhoenixSelected())
            {
                DialogResult switchToClassic = MessageBox.Show(
                    this,
                    "Phoenix est selectionne comme client Discord.\n\n"
                    + "RedTiger ne peut pas fonctionner dans Phoenix : c'est un client natif (Rust/C++) sans moteur JavaScript, donc aucun plugin ni patch RedTiger ne peut s'y charger.\n\n"
                    + "Ton installation RedTiger sera prete, mais il faudra lancer le client classique (Electron) pour la voir. Revenir au client classique maintenant ?",
                    "RedTiger et Phoenix",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning);

                if (switchToClassic == DialogResult.Yes)
                {
                    syncingDistribution = true;
                    phoenixToggle.Checked = false;
                    classicToggle.Checked = true;
                    syncingDistribution = false;
                    SetPhoenixDistribution(false);
                }
            }

            string targetArgs = "";
            string loc = customLocation.Text.Trim();
            if (loc.Length > 0)
                targetArgs = "--location \"" + loc + "\"";
            else
                targetArgs = "--branch " + branch.Text;

            RunCli(actionArgs + " " + targetArgs);
        }

        private void RunCli(string args)
        {
            running = true;
            foreach (Button b in actionButtons) b.Enabled = false;
            SetStatus("Execution en cours...", Color.DodgerBlue);

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = cliPath;
            psi.Arguments = args;
            psi.WorkingDirectory = exeDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            ApplyEnv(psi, userDataDir);

            Process p = new Process();
            p.StartInfo = psi;
            p.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) SetStatus(Brand(StripAnsi(e.Data)), Color.FromArgb(120, 120, 120));
            };
            p.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) SetStatus(Brand(StripAnsi(e.Data)), Color.FromArgb(120, 120, 120));
            };

            try
            {
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                SetStatus("Erreur de lancement : " + ex.Message, Color.OrangeRed);
                Finish(-1);
                return;
            }

            ThreadPool.QueueUserWorkItem(delegate
            {
                int code = -1;
                try
                {
                    p.WaitForExit();
                    code = p.ExitCode;
                }
                catch { }
                BeginInvoke(new Action(delegate { Finish(code); }));
            });
        }

        private void Finish(int exitCode)
        {
            running = false;
            foreach (Button b in actionButtons) b.Enabled = true;
            Color colour = exitCode == 0 ? Color.SeaGreen : Color.OrangeRed;
            SetStatus("Termine avec le code " + exitCode + ".", colour);
        }

        private void OpenDiscord()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string discordRoot = Path.Combine(local, "Discord");
            if (!Directory.Exists(discordRoot))
            {
                MessageBox.Show(this, "Discord introuvable dans %LOCALAPPDATA%.", "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string best = null;
            DateTime bestTime = DateTime.MinValue;
            try
            {
                foreach (string dir in Directory.GetDirectories(discordRoot, "app-*"))
                {
                    foreach (string file in Directory.GetFiles(dir, "Discord.exe", SearchOption.AllDirectories))
                    {
                        DateTime t = File.GetLastWriteTime(file);
                        if (best == null || t > bestTime)
                        {
                            best = file;
                            bestTime = t;
                        }
                    }
                }
            }
            catch { }

            if (best == null)
            {
                MessageBox.Show(this, "Executable Discord.exe introuvable.", "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            try { Process.Start(best); }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "RedTiger", MessageBoxButtons.OK, MessageBoxIcon.Error); }
        }

        private static string StripAnsi(string text)
        {
            return Regex.Replace(text, "\u001B\\[[0-9;]*[A-Za-z]", "");
        }

        private static string Brand(string text)
        {
            return text
                .Replace("Vencord", "RedTiger")
                .Replace("VENCORD", "REDTIGER")
                .Replace("vencord", "redtiger");
        }

        private void SetStatus(string text, Color colour)
        {
            if (status.InvokeRequired)
            {
                BeginInvoke(new Action<string, Color>(SetStatus), text, colour);
                return;
            }
            status.Text = text;
            status.ForeColor = colour;
        }
    }
}
