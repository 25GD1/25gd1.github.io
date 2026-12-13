// 唐川 · 网络监控中心 一键启动器
// 编译：csc /target:winexe /out:启动服务.exe Launcher.cs
// 行为：后台无窗口运行 node boot.js，解析其输出驱动进度 UI；node 子进程全程不显示。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Windows.Forms;

static class Launcher
{
    // ── 配色 ──────────────────────────────────────────
    static readonly Color BG      = Color.FromArgb(15, 18, 26);
    static readonly Color CARD    = Color.FromArgb(24, 29, 42);
    static readonly Color ACCENT  = Color.FromArgb(64, 156, 255);
    static readonly Color ACCENT2 = Color.FromArgb(0, 212, 170);
    static readonly Color TXT     = Color.FromArgb(226, 232, 240);
    static readonly Color DIM     = Color.FromArgb(120, 132, 156);
    static readonly Color FAIL    = Color.FromArgb(255, 99, 99);

    static Form      win;
    static ProgressBarF bar;
    static Label      lblState, lblBrand, lblTime, lblNote;
    static TextBox    logBox;
    static Stopwatch  sw;
    static Timer      uiTimer;
    static double     shown = 0;      // 当前显示进度（平滑）
    static double     target = 0;     // 目标进度
    static bool       finished = false, ok = false;

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        BuildUI();
        StartBoot();
        Application.Run(win);
    }

    // ── 界面 ──────────────────────────────────────────
    static void BuildUI()
    {
        win = new Form();
        win.Text = "唐川 · 网络监控中心";
        win.ClientSize = new Size(560, 400);
        win.FormBorderStyle = FormBorderStyle.FixedSingle;
        win.MaximizeBox = false;
        win.StartPosition = FormStartPosition.CenterScreen;
        win.BackColor = BG;
        win.Font = new Font("Microsoft YaHei UI", 9f);

        lblBrand = new Label();
        lblBrand.Text = "唐川";
        lblBrand.Font = new Font("Microsoft YaHei UI", 26f, FontStyle.Bold);
        lblBrand.ForeColor = TXT;
        lblBrand.BackColor = Color.Transparent;
        lblBrand.AutoSize = true;
        lblBrand.Location = new Point(34, 24);
        win.Controls.Add(lblBrand);

        Label sub = new Label();
        sub.Text = "网络监控中心 · 一键启动";
        sub.Font = new Font("Microsoft YaHei UI", 10f);
        sub.ForeColor = DIM;
        sub.AutoSize = true;
        sub.Location = new Point(38, 78);
        win.Controls.Add(sub);

        lblTime = new Label();
        lblTime.Text = "0ms";
        lblTime.Font = new Font("Consolas", 11f, FontStyle.Bold);
        lblTime.ForeColor = ACCENT2;
        lblTime.AutoSize = true;
        lblTime.Location = new Point(470, 34);
        win.Controls.Add(lblTime);

        // 顶部装饰线
        Panel line = new Panel();
        line.Location = new Point(34, 104);
        line.Size = new Size(492, 2);
        PaintGradient g = new PaintGradient();
        line.Paint += g.OnPaint;
        line.BackColor = BG;
        win.Controls.Add(line);

        lblState = new Label();
        lblState.Text = "正在准备启动环境…";
        lblState.Font = new Font("Microsoft YaHei UI", 11f, FontStyle.Bold);
        lblState.ForeColor = TXT;
        lblState.AutoSize = true;
        lblState.Location = new Point(34, 122);
        win.Controls.Add(lblState);

        bar = new ProgressBarF();
        bar.Location = new Point(34, 158);
        bar.Size = new Size(492, 10);
        win.Controls.Add(bar);

        lblNote = new Label();
        lblNote.Text = "服务进程在后台运行，不会弹出任何命令行窗口";
        lblNote.Font = new Font("Microsoft YaHei UI", 8.5f);
        lblNote.ForeColor = DIM;
        lblNote.AutoSize = true;
        lblNote.Location = new Point(34, 178);
        win.Controls.Add(lblNote);

        logBox = new TextBox();
        logBox.Multiline = true;
        logBox.ReadOnly = true;
        logBox.ScrollBars = ScrollBars.Vertical;
        logBox.BackColor = CARD;
        logBox.ForeColor = TXT;
        logBox.BorderStyle = BorderStyle.None;
        logBox.Font = new Font("Microsoft YaHei UI", 8.5f);
        logBox.Location = new Point(34, 206);
        logBox.Size = new Size(492, 150);
        win.Controls.Add(logBox);

        sw = Stopwatch.StartNew();
        uiTimer = new Timer();
        uiTimer.Interval = 33;
        uiTimer.Tick += (s, e) => Tick();
        uiTimer.Start();
    }

    class PaintGradient
    {
        public void OnPaint(object sender, PaintEventArgs e)
        {
            Rectangle r = ((Control)sender).ClientRectangle;
            using (LinearGradientBrush b = new LinearGradientBrush(r, ACCENT, ACCENT2, 0f))
                e.Graphics.FillRectangle(b, r);
        }
    }

    // 自绘平滑进度条
    class ProgressBarF : Control
    {
        public double Value = 0;
        public bool Done = false, Bad = false;
        public ProgressBarF()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = Round(rect, Height / 2f))
            using (SolidBrush b = new SolidBrush(CARD))
                g.FillPath(b, p);
            double frac = Math.Max(0, Math.Min(1, Value));
            if (frac > 0.005)
            {
                int w = Math.Max(Height, (int)(rect.Width * frac));
                Rectangle fr = new Rectangle(0, 0, w, Height);
                using (GraphicsPath p = Round(fr, Height / 2f))
                using (LinearGradientBrush lb = new LinearGradientBrush(fr, ACCENT, ACCENT2, 0f))
                    g.FillPath(lb, p);
            }
        }
        static GraphicsPath Round(Rectangle r, float rad)
        {
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, (int)rad * 2, (int)rad * 2, 90, 180);
            p.AddArc(r.Right - rad * 2, r.Y, (int)rad * 2, (int)rad * 2, 270, 180);
            p.CloseFigure();
            return p;
        }
    }

    static void Tick()
    {
        shown += (target - shown) * 0.18;
        if (target - shown < 0.001) shown = target;
        bar.Value = shown;
        bar.Done = finished && ok;
        bar.Bad = finished && !ok;
        bar.Invalidate();
        lblTime.Text = sw.ElapsedMilliseconds + "ms";
    }

    // ── 启动 boot.js（无任何可见控制台） ──────────────
    static void StartBoot()
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string boot = Path.Combine(root, "network-monitor", "scripts", "boot.js");

        if (!File.Exists(boot))
        {
            Fail("未找到启动脚本：network-monitor\\scripts\\boot.js");
            return;
        }
        string node = FindNode();
        if (node == null)
        {
            Fail("未找到 Node.js，请先安装或将其加入 PATH。");
            return;
        }

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = node;
        psi.Arguments = "\"" + boot + "\"";
        psi.WorkingDirectory = Path.Combine(root, "network-monitor");
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;          // 关键：整条 node 进程链都不出现窗口
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.StandardOutputEncoding = Encoding.UTF8;
        psi.Arguments = "\"" + boot + "\"";

        try
        {
            Process p = new Process();
            p.StartInfo = psi;
            p.EnableRaisingEvents = true;
            p.OutputDataReceived += (s, e) => { if (e.Data != null) OnLine(e.Data); };
            p.ErrorDataReceived  += (s, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) Append("· " + e.Data); };
            p.Exited += (s, e) => OnExit(p.ExitCode);
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
        }
        catch (Exception ex)
        {
            Fail("启动失败：" + ex.Message);
        }
    }

    static string FindNode()
    {
        string fromPath = Environment.GetEnvironmentVariable("PATH");
        if (fromPath != null)
            foreach (string dir in fromPath.Split(';'))
            {
                try
                {
                    string f = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(f)) return f;
                }
                catch { }
            }
        string[] fallback = {
            @"C:\Program Files\nodejs\node.exe",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                         @".ai-manager\runtimes\node\24.24.0\node.exe"),
        };
        foreach (string f in fallback) if (File.Exists(f)) return f;
        return null;
    }

    // ── 解析 boot.js 输出 → 进度 ──────────────────────
    static void OnLine(string raw)
    {
        string line = raw.Trim();
        if (line.Length == 0) return;
        win.BeginInvoke((Action)(() =>
        {
            Append(line);
            if (line.Contains("已在运行") || line.Contains("已拉起") || line.Contains("正在后台拉起")) SetState("正在拉起中心枢纽…", 0.18);
            else if (line.Contains("枢纽已就绪")) SetState("中心枢纽已就绪", 0.38);
            else if (line.Contains("打开] 面板")) SetState("面板已打开", 0.55);
            else if (line.Contains("打开] 大屏") || line.Contains("大屏端口")) SetState("大屏处理中…", 0.70);
            else if (line.Contains("路由器管理页")) SetState("路由器页处理中…", 0.80);
            else if (line.Contains("服务状态")) SetState("正在检查各服务端口…", 0.90);
            else if (line.Contains("[完成]")) SetState("全部服务正常，页面已打开", 1.0);
            else if (line.Contains("[警告]") || line.Contains("[失败]") || line.Contains("[异常]")) SetState("部分服务未就绪，可稍后在面板查看", 1.0);
        }));
    }

    static void SetState(string text, double prog)
    {
        lblState.Text = text;
        target = Math.Max(target, prog);
    }

    static void Append(string s)
    {
        logBox.AppendText(s + "\r\n");
        int keep = 4000;
        if (logBox.TextLength > keep) logBox.Text = logBox.Text.Substring(logBox.TextLength - keep);
        logBox.SelectionStart = logBox.TextLength;
        logBox.ScrollToCaret();
    }

    static void OnExit(int code)
    {
        win.BeginInvoke((Action)(() =>
        {
            finished = true;
            ok = (code == 0);
            target = 1.0;
            if (ok)
            {
                lblState.ForeColor = ACCENT2;
                lblState.Text = "启动完成 ✓";
                uiTimer.Stop();
                shown = target; bar.Value = 1; bar.Invalidate();
                Timer t = new Timer(); t.Interval = 2600;
                t.Tick += (s2, e2) => { t.Stop(); win.Close(); };
                t.Start();
            }
            else
            {
                lblState.ForeColor = FAIL;
                lblState.Text = "启动异常（退出码 " + code + "），详见下方日志";
            }
        }));
    }

    static void Fail(string msg)
    {
        finished = true; ok = false; target = 1;
        win.Shown += (s, e) =>
        {
            lblState.ForeColor = FAIL;
            lblState.Text = msg;
            Append(msg);
        };
    }
}
