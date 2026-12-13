// map.html：目标列表 收起/展开（向右滑动隐藏 + 状态记忆）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('panelToggle')) { console.log('已注入'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
const NL = '\n';

/* 1. panel 收起动画 + toggle 按钮 CSS */
rep(
  '.panel{\n  position:absolute;top:130px;right:22px;bottom:22px;width:330px;z-index:10;\n  background:rgba(13,18,24,.75);border:1px solid var(--line);border-radius:16px;\n  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);\n  display:flex;flex-direction:column;overflow:hidden}',
  '.panel{\n  position:absolute;top:130px;right:22px;bottom:22px;width:330px;z-index:10;\n  background:rgba(13,18,24,.75);border:1px solid var(--line);border-radius:16px;\n  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);\n  display:flex;flex-direction:column;overflow:hidden;\n  transition:transform .45s cubic-bezier(.16,1,.3,1)}\n.panel.collapsed{transform:translateX(calc(100% + 30px))}\n#panelToggle{\n  position:fixed;right:0;top:50%;transform:translateY(-50%);z-index:11;\n  width:26px;height:58px;border-radius:10px 0 0 10px;\n  background:rgba(13,18,24,.8);border:1px solid var(--line);border-right:none;\n  color:var(--muted);cursor:pointer;font-size:13px;\n  display:flex;align-items:center;justify-content:center;\n  transition:color .2s,background .2s}\n#panelToggle:hover{color:var(--ink);background:rgba(96,165,250,.25)}\n#panelToggle .p-toggle-arrow{transition:transform .4s cubic-bezier(.16,1,.3,1);display:block}'
);

/* 2. ticker 让位 */
rep(
  '.ticker{\n  position:absolute;left:26px;bottom:20px;right:370px;z-index:10;pointer-events:none;\n  font-size:11.5px;color:var(--dim);letter-spacing:.5px;font-variant-numeric:tabular-nums;\n  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.ticker{\n  position:absolute;left:26px;bottom:20px;right:370px;z-index:10;pointer-events:none;\n  font-size:11.5px;color:var(--dim);letter-spacing:.5px;font-variant-numeric:tabular-nums;\n  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;\n  transition:right .45s cubic-bezier(.16,1,.3,1)}\nbody.panel-hidden .ticker{right:40px}'
);

/* 3. toggle 按钮 HTML */
rep(
  '<div class="panel">\n  <div class="p-head">',
  '<button id="panelToggle" title="收起 / 展开目标列表"><span class="p-toggle-arrow" id="pArrow">❯</span></button>\n\n<div class="panel">\n  <div class="p-head">'
);

/* 4. JS：切换逻辑 + 状态记忆 */
rep(
  "/* ---------- HUD ---------- */",
  "/* ---------- 目标列表 收起/展开 ---------- */\n" +
  "const panel = document.querySelector('.panel');\n" +
  "const panelToggle = document.getElementById('panelToggle');\n" +
  "const pArrow = document.getElementById('pArrow');\n" +
  "function setPanel(hidden){\n" +
  "  panel.classList.toggle('collapsed', hidden);\n" +
  "  document.body.classList.toggle('panel-hidden', hidden);\n" +
  "  pArrow.textContent = hidden ? '❮' : '❯';\n" +
  "  try { localStorage.setItem('nm-panel-hidden', hidden ? '1' : '0'); } catch (e) {}\n" +
  "}\n" +
  "panelToggle.addEventListener('click', () => setPanel(!panel.classList.contains('collapsed')));\n" +
  "try { if (localStorage.getItem('nm-panel-hidden') === '1') setPanel(true); } catch (e) {}\n\n" +
  "/* ---------- HUD ---------- */"
);

fs.writeFileSync(FILE, t);
console.log('注入完成：替换', n, '处，长度', t.length);
