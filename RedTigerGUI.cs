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
        private readonly RichTextBox output = new RichTextBox();
        private readonly Label status = new Label();
        private readonly ProgressBar progress = new ProgressBar();
        private readonly ComboBox branch = new ComboBox();
        private readonly TextBox customLocation = new TextBox();
        private readonly Button[] actionButtons = new Button[7];

        private static readonly Color Bg = Color.FromArgb(30, 31, 34);
        private static readonly Color PanelBg = Color.FromArgb(37, 39, 44);
        private static readonly Color Accent = Color.FromArgb(255, 70, 85);
        private static readonly Color Fg = Color.FromArgb(242, 243, 245);

        private readonly string exeDir;
        private readonly string userDataDir;
        private readonly string cliPath;
        private bool running;

        public MainForm()
        {
            exeDir = GetExeDir();
            userDataDir = PrepareFiles(false);
            cliPath = ExtractCli();

            Text = "RedTiger Installer";
            Size = new Size(850, 640);
            MinimumSize = new Size(700, 500);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Bg;
            ForeColor = Fg;
            Font = new Font("Segoe UI", 9F);

            BuildUi();
            AppendOutput("RedTiger Installer - portable, aucun chemin code en dur." + Environment.NewLine);
            AppendOutput("Dossier utilisateur : " + userDataDir + Environment.NewLine);
            AppendOutput("CLI : " + (cliPath ?? "indisponible") + Environment.NewLine);
            AppendOutput("Ferme Discord avant une installation ou une reparation." + Environment.NewLine + Environment.NewLine);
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
            TableLayoutPanel root = new TableLayoutPanel();
            root.Dock = DockStyle.Fill;
            root.ColumnCount = 2;
            root.RowCount = 4;
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 240F));
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 92F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 72F));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 36F));
            root.Padding = new Padding(0);
            Controls.Add(root);

            Panel header = new Panel();
            header.Dock = DockStyle.Fill;
            header.BackColor = PanelBg;
            Label title = new Label();
            title.Text = "RedTiger";
            title.Font = new Font("Segoe UI", 26F, FontStyle.Bold);
            title.ForeColor = Accent;
            title.Location = new Point(20, 12);
            title.Size = new Size(300, 42);
            Label subtitle = new Label();
            subtitle.Text = "Installateur graphique  -  portable";
            subtitle.ForeColor = Color.FromArgb(170, 175, 185);
            subtitle.Location = new Point(22, 56);
            subtitle.Size = new Size(600, 24);
            header.Controls.Add(title);
            header.Controls.Add(subtitle);
            root.Controls.Add(header, 0, 0);
            root.SetColumnSpan(header, 2);

            Panel options = new Panel();
            options.Dock = DockStyle.Fill;
            options.BackColor = Bg;
            Label lBranch = new Label();
            lBranch.Text = "Branche Discord";
            lBranch.Location = new Point(20, 22);
            lBranch.Size = new Size(110, 22);
            branch.Items.AddRange(new object[] { "auto", "stable", "ptb", "canary" });
            branch.SelectedIndex = 0;
            branch.DropDownStyle = ComboBoxStyle.DropDownList;
            branch.Location = new Point(135, 18);
            branch.Size = new Size(110, 28);
            Label lLoc = new Label();
            lLoc.Text = "Emplacement personnalise (optionnel)";
            lLoc.Location = new Point(270, 22);
            lLoc.Size = new Size(230, 22);
            customLocation.Location = new Point(270, 18);
            customLocation.Size = new Size(540, 28);
            customLocation.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            options.Controls.Add(lBranch);
            options.Controls.Add(branch);
            options.Controls.Add(lLoc);
            options.Controls.Add(customLocation);
            root.Controls.Add(options, 0, 1);
            root.SetColumnSpan(options, 2);

            Panel buttons = new Panel();
            buttons.Dock = DockStyle.Fill;
            buttons.BackColor = PanelBg;
            buttons.Padding = new Padding(12);
            string[] labels = {
                "Installer / Mettre a jour",
                "Reparer",
                "Desinstaller",
                "Installer OpenAsar",
                "Retirer OpenAsar",
                "Aide CLI",
                "Ouvrir Discord"
            };
            string[] args = {
                "--install",
                "--repair",
                "--uninstall",
                "--install-openasar",
                "--uninstall-openasar",
                "--help",
                ""
            };
            int y = 12;
            for (int i = 0; i < labels.Length; i++)
            {
                Button b = MakeButton(labels[i]);
                b.Location = new Point(12, y);
                b.Size = new Size(216, 46);
                string actionArgs = args[i];
                int index = i;
                b.Click += delegate { OnAction(index, actionArgs); };
                buttons.Controls.Add(b);
                actionButtons[i] = b;
                y += 52;
            }
            Button close = MakeButton("Fermer");
            close.BackColor = Color.FromArgb(70, 72, 78);
            close.Location = new Point(12, y);
            close.Size = new Size(216, 40);
            close.Click += delegate { Close(); };
            buttons.Controls.Add(close);
            root.Controls.Add(buttons, 0, 2);

            Panel outputPanel = new Panel();
            outputPanel.Dock = DockStyle.Fill;
            outputPanel.BackColor = Bg;
            outputPanel.Padding = new Padding(10);
            output.Dock = DockStyle.Fill;
            output.ReadOnly = true;
            output.BackColor = Color.FromArgb(18, 19, 22);
            output.ForeColor = Color.FromArgb(205, 230, 215);
            output.Font = new Font("Consolas", 10F);
            output.BorderStyle = BorderStyle.FixedSingle;
            outputPanel.Controls.Add(output);
            root.Controls.Add(outputPanel, 1, 2);

            Panel statusPanel = new Panel();
            statusPanel.Dock = DockStyle.Fill;
            statusPanel.BackColor = PanelBg;
            progress.Location = new Point(10, 8);
            progress.Size = new Size(140, 18);
            progress.Style = ProgressBarStyle.Marquee;
            progress.MarqueeAnimationSpeed = 0;
            status.Location = new Point(165, 7);
            status.Size = new Size(600, 22);
            status.Text = "Pret.";
            statusPanel.Controls.Add(progress);
            statusPanel.Controls.Add(status);
            root.Controls.Add(statusPanel, 0, 3);
            root.SetColumnSpan(statusPanel, 2);
        }

        private Button MakeButton(string text)
        {
            Button b = new Button();
            b.Text = text;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.BackColor = Accent;
            b.ForeColor = Color.White;
            b.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private void OnAction(int index, string actionArgs)
        {
            if (running) return;

            if (index == 6)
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
            progress.MarqueeAnimationSpeed = 30;
            status.Text = "Execution en cours...";

            AppendOutput("> RedTigerInstaller.exe " + args + Environment.NewLine);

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
                if (e.Data != null) AppendOutput(Brand(StripAnsi(e.Data)) + Environment.NewLine);
            };
            p.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) AppendOutput(Brand(StripAnsi(e.Data)) + Environment.NewLine);
            };

            try
            {
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                AppendOutput("Erreur de lancement : " + ex.Message + Environment.NewLine);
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
            progress.MarqueeAnimationSpeed = 0;
            status.Text = "Termine avec le code " + exitCode + ".";
            AppendOutput(Environment.NewLine + "--- Fin (code " + exitCode + ") ---" + Environment.NewLine + Environment.NewLine);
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

        private void AppendOutput(string text)
        {
            if (output.InvokeRequired)
            {
                output.BeginInvoke(new Action<string>(AppendOutput), text);
                return;
            }
            output.AppendText(text);
            output.SelectionStart = output.TextLength;
            output.ScrollToCaret();
        }
    }
}
