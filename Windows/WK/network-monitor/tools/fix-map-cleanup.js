// map.html 五项修复：删 HUD 副标题 / 视野按钮 / 星点，跳过台湾省标签，过滤无城市目标
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}

/* 1. HUD 副标题删除 */
rep('  <div class="sub">本机出站连接 · 目标归属地实时解析 · 滚轮缩放 / 拖拽平移</div>\n', '');

/* 2. 三个视野按钮删除 */
rep('  <div class="view-tools">\n    <button id="btnFit">🎯 自动聚焦</button>\n    <button id="btnChina">🇨🇳 聚焦中国</button>\n    <button id="btnWorld">🌍 全球视野</button>\n  </div>\n', '');

/* 3. 按钮的 JS 处理器删除 */
rep("document.getElementById('btnFit').onclick = () => { state.userMoved = false; autoFit(); };\ndocument.getElementById('btnChina').onclick = focusChina;\ndocument.getElementById('btnWorld').onclick = focusWorld;\n\n", '');

/* 4. 背景星点删除 */
rep("  /* 星点 */\n  staticCtx.fillStyle = 'rgba(226,232,240,.22)';\n  for (let i = 0; i < 70; i++) {\n    staticCtx.fillRect((i * 173.7) % W, (i * 97.3) % H, 1.4, 1.4);\n  }\n", '');

/* 5. 台湾省标签跳过 */
rep("    for (const f of state.cnPaths) {\n        if (!f.name) continue;", "    for (const f of state.cnPaths) {\n        if (!f.name || f.name === '台湾省') continue;");

/* 6. 垃圾定位过滤：无城市名的目标不上图 */
rep("function upsertTarget(t, fresh){\n  const isNew = !state.targets.has(t.ip);", "function upsertTarget(t, fresh){\n  if (!t.city) return;   // 无城市名 = 海洋/anycast 假定位，不显示\n  const isNew = !state.targets.has(t.ip);");

fs.writeFileSync(FILE, t);
console.log('done:', n);
