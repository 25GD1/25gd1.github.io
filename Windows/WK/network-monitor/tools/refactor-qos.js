// qos.html 一次性重构脚本：颜色变量化 + 亮色主题 + 大屏布局 + 主题同步
// 用法: node tools/refactor-qos.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish')) { console.log('已重构过，跳过'); process.exit(0); }

/* 1. 颜色 → 变量（全局替换，JS 字符串里的同色值一并生效） */
const MAP = [
  ['#0a0f1a', 'var(--nm-bg)'],
  ['#1e2537', 'var(--nm-panel)'],
  ['#2a3548', 'var(--nm-line)'],
  ['#e5e7eb', 'var(--nm-ink)'],
  ['#9ca3af', 'var(--nm-muted)'],
  ['#6b7280', 'var(--nm-dim)'],
  ['#4b5563', 'var(--nm-faint)'],
  ['#6366f1', 'var(--nm-accent)'],
  ['#8b5cf6', 'var(--nm-accent2)'],
  ['#10b981', 'var(--nm-ok)'],
  ['#ef4444', 'var(--nm-err)'],
  ['#fbbf24', 'var(--nm-warn)'],
];
for (const [hex, v] of MAP) {
  t = t.split(hex).join(v).split(hex.toUpperCase()).join(v);
}

/* 2. 头部加主题按钮 */
t = t.replace(
  '<div class="status-bar" id="statusBar">',
  '<button id="nmThemeBtn" title="切换亮色/暗色（全站同步）" style="width:36px;height:36px;border-radius:10px;background:var(--nm-panel);border:1px solid var(--nm-line);color:var(--nm-muted);cursor:pointer;font-size:16px;transition:all .2s;flex-shrink:0">☀️</button>\n    <div class="status-bar" id="statusBar">'
);

/* 3. 追加样式层 */
const CSS = `<style id="nm-qos-polish">
/* ============ 变量体系（暗色为底） ============ */
:root{
  --nm-bg:#0a0f1a; --nm-panel:#1e2537; --nm-line:#2a3548;
  --nm-ink:#e5e7eb; --nm-muted:#9ca3af; --nm-dim:#6b7280; --nm-faint:#4b5563;
  --nm-accent:#6366f1; --nm-accent2:#8b5cf6; --nm-ok:#10b981; --nm-err:#ef4444; --nm-warn:#fbbf24;
  --nm-shadow:0 14px 44px rgba(0,0,0,.45);
  --nm-ease:cubic-bezier(.16,1,.3,1);
}
body.light{
  --nm-bg:#eef1f6; --nm-panel:#ffffff; --nm-line:rgba(16,24,48,.10);
  --nm-ink:#101828; --nm-muted:#47546c; --nm-dim:#667085; --nm-faint:#98a2b3;
  --nm-accent:#4f46e5; --nm-accent2:#7c3aed; --nm-ok:#059669; --nm-err:#dc2626; --nm-warn:#d97706;
  --nm-shadow:0 12px 36px rgba(16,24,48,.10);
}
body{background:
  radial-gradient(ellipse 1100px 700px at 18% 0%, rgba(99,102,241,.10), transparent 55%),
  radial-gradient(ellipse 900px 700px at 85% 100%, rgba(139,92,246,.08), transparent 55%),
  var(--nm-bg)!important;transition:background .3s ease,color .3s ease}
body.light{background:
  radial-gradient(ellipse 1100px 700px at 18% 0%, rgba(79,70,229,.07), transparent 55%),
  radial-gradient(ellipse 900px 700px at 85% 100%, rgba(124,58,237,.06), transparent 55%),
  var(--nm-bg)!important}

/* ============ 卡片：玻璃质感 + 悬停浮起 ============ */
.card{position:relative;overflow:hidden;transition:transform .35s var(--nm-ease),box-shadow .35s,border-color .3s,background .3s ease}
.card::before{content:'';position:absolute;top:0;left:0;right:0;height:1px;
  background:linear-gradient(90deg,transparent,rgba(255,255,255,.22),transparent)}
body.light .card::before{background:linear-gradient(90deg,transparent,rgba(16,24,48,.10),transparent)}
.card:hover{transform:translateY(-3px);box-shadow:var(--nm-shadow)}
.card-header{border-bottom:1px solid var(--nm-line);padding-bottom:12px;margin-bottom:16px}
table tr{transition:background .2s}
table tbody tr:hover{background:rgba(99,102,241,.06)}
body.light table tbody tr:hover{background:rgba(79,70,229,.05)}
.status-pill,.count-badge,.btn-ghost,.btn-icon,.chip,.tag{transition:all .2s}
.status-pill{backdrop-filter:blur(6px)}
.btn-ghost:hover,.btn-icon:hover{transform:translateY(-1px)}
input,select{transition:border-color .2s,box-shadow .2s,background .25s ease,color .25s ease}
input:focus,select:focus{box-shadow:0 0 0 3px rgba(99,102,241,.18)!important;outline:none}

/* ============ 大屏布局：宽幅 + 双栏 ============ */
@media(min-width:1500px){
  .container{max-width:1720px;padding:26px 48px}
  .container{display:grid;grid-template-columns:1fr 1fr;gap:22px;align-items:start}
  .container>header{grid-column:1/-1}
  .container>section.card:first-of-type{grid-column:1/-1}
  .container>.modal-backdrop,.container>#progressBackdrop,.container>#toast{grid-column:1/-1}
}
@media(max-width:1499px){.container{max-width:1400px}}

/* 流光装饰 */
.card>h2,.card-header h2{letter-spacing:.5px}
@media(prefers-reduced-motion:reduce){.card{transition:none}}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');

/* 4. 主题同步 JS（追加到 </body> 前） */
const JS = `<script id="nm-qos-theme">
(function(){
  const btn = document.getElementById('nmThemeBtn');
  function apply(light){
    document.body.classList.toggle('light', light);
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    btn.textContent = light ? '🌙' : '☀️';
    try { localStorage.setItem('nm-theme', light ? 'light' : 'dark'); } catch (e) {}
  }
  function setTheme(light, push){
    apply(light);
    if (push !== false) {
      fetch('/api/theme', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ theme: light ? 'light' : 'dark' }) }).catch(function(){});
    }
  }
  try { if (localStorage.getItem('nm-theme') === 'light') apply(true); } catch (e) {}
  fetch('/api/theme').then(r=>r.json()).then(d=>{ if (d && d.theme) setTheme(d.theme === 'light', false); }).catch(function(){});
  (function poll(){
    setTimeout(function(){
      fetch('/api/theme').then(r=>r.json()).then(d=>{
        if (d && d.theme) {
          const light = d.theme === 'light';
          if (light !== document.body.classList.contains('light')) setTheme(light, false);
        }
      }).catch(function(){});
      poll();
    }, 2000);
  })();
  btn.addEventListener('click', function(){ setTheme(!document.body.classList.contains('light')); });
})();
</script>`;
t = t.replace('</body>', JS + '\n</body>');

fs.writeFileSync(FILE, t);
console.log('qos.html 重构完成:', t.length, 'chars');
