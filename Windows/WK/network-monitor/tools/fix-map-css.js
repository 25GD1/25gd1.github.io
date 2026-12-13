// 清理 map.html 中 view-tools 的残留 CSS
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
rep('.hud .view-tools{margin-top:12px;display:flex;gap:8px;pointer-events:auto}\n', '');
rep('.hud .view-tools button{\n  background:var(--card);border:1px solid var(--line);border-radius:8px;color:var(--muted);\n  font-size:12px;font-weight:600;padding:6px 12px;cursor:pointer;transition:all .2s;font-family:inherit}\n.hud .view-tools button:hover{color:var(--ink);border-color:rgba(148,163,184,.4);transform:translateY(-1px)}\n', '');
fs.writeFileSync(FILE, t);
console.log('done:', n, '| 长度:', t.length);
