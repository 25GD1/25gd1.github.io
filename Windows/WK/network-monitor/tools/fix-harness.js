// 更新 test-map-page.js：用 window.__nmMapState 探针检查真实状态
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, 'test-map-page.js');
let t = fs.readFileSync(FILE, 'utf8');
const old = `--- state 检查 ---`;
const idx = t.indexOf(old);
if (idx === -1) { console.log('anchor not found'); process.exit(1); }
const insert = `--- state 检查 ---\n  const st = sandbox.window.__nmMapState;\n  console.log('features:', st && st.features ? st.features.length : '(缺)', '| 全部有 path+anchor:', st && st.features ? st.features.every(f => f.path && f.anchor) : '?', '| cnPaths:', st && st.cnPaths ? st.cnPaths.length : '(缺)', '| 全部有效:', st && st.cnPaths ? st.cnPaths.every(f => f.path && f.anchor) : '?');`;
t = t.slice(0, idx) + insert + t.slice(idx + old.length);
fs.writeFileSync(FILE, t);
console.log('harness updated');
