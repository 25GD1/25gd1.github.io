// hub.html 配色切换为 GLCN（glcn26.github.io）色系 — 只改颜色
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'hub.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-glcn-palette')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-glcn-palette">
/* ============ GLCN 配色（glcn26.github.io）——只改颜色，不动布局 ============ */
:root{
  --bg0:#0f172a; --bg1:#1a1a2e;
  --ink:#e2e8f0; --muted:#a0aec0; --dim:#718096; --faint:#475069;
  --card:rgba(109,122,234,.06); --card2:rgba(109,122,234,.10);
  --line:rgba(160,174,192,.16); --line2:rgba(160,174,192,.28);
  --green:#4ade80; --green-glow:rgba(74,222,128,.4);
  --red:#f87171; --red-glow:rgba(248,113,113,.4);
  --amber:#f59e0b; --blue:#6d7aea; --purple:#9f7aea; --cyan:#ec8bf7;
}
body{
  background:
    radial-gradient(ellipse 90% 50% at 50% -12%, rgba(109,122,234,.18), transparent 60%),
    radial-gradient(ellipse 50% 40% at 85% 110%, rgba(236,139,247,.09), transparent 60%),
    linear-gradient(180deg,var(--bg0),var(--bg1))!important}
body::before{opacity:.8}
.logo-mark{background:linear-gradient(135deg,#6d7aea,#7c5aa0)!important;
  box-shadow:0 0 28px rgba(109,122,234,.5),inset 0 1px 0 rgba(255,255,255,.3)!important}
.clockbar .cb-time .t{text-shadow:0 0 30px rgba(236,139,247,.20)!important}
.clockbar .cb-sweep .fill{
  background:linear-gradient(90deg,var(--blue),var(--cyan) 55%,var(--green))!important;
  box-shadow:0 0 12px rgba(236,139,247,.5)!important}
.stat.bridge.on::after{box-shadow:0 0 14px var(--green-glow)!important}
.badge.running{color:var(--green)!important;border-color:rgba(74,222,128,.4)!important}
.badge.stopped{color:var(--red)!important;border-color:rgba(248,113,113,.35)!important}
.section-title .dot{background:var(--cyan)!important;box-shadow:0 0 10px var(--cyan)!important}
.m a{color:var(--blue)!important}
.foot-card code{color:var(--cyan)!important}
body.light .clockbar .cb-time .t{text-shadow:0 0 26px rgba(109,122,234,.25)!important}

/* --- 亮色主题同步 GLCN 浅色系 --- */
body.light{
  --bg0:#f8fafc; --bg1:#e2e8f0;
  --ink:#1a1a2e; --muted:#47556c; --dim:#718096; --faint:#a0aec0;
  --card:rgba(109,122,234,.06); --card2:rgba(109,122,234,.10);
  --line:rgba(26,26,46,.14); --line2:rgba(26,26,46,.26);
  --green:#16a34a; --red:#dc2626; --amber:#d97706;
  --blue:#5a67d8; --purple:#7c5aa0; --cyan:#c241c9;
}
body.light{
  background:
    radial-gradient(ellipse 90% 50% at 50% -12%, rgba(109,122,234,.12), transparent 60%),
    radial-gradient(ellipse 50% 40% at 85% 110%, rgba(236,139,247,.08), transparent 60%),
    linear-gradient(180deg,var(--bg0),var(--bg1))!important}
body.light .logo-mark{background:linear-gradient(135deg,#6d7aea,#7c5aa0)!important;
  box-shadow:0 0 24px rgba(109,122,234,.30)!important}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('GLCN 配色完成:', t.length);
