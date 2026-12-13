// 验证五项修复
const fs = require('fs');
const t = fs.readFileSync('public/map.html', 'utf8');
const checks = [
  ['HUD 副标题已删', !t.includes('本机出站连接 · 目标归属地实时解析')],
  ['视野按钮已删', !t.includes('view-tools') && !t.includes('btnFit')],
  ['星点已删', !t.includes('fillRect((i * 173.7)')],
  ['台湾省标签跳过', t.includes("f.name === '台湾省'")],
  ['无城市过滤', t.includes('if (!t.city) return')],
];
let fail = 0;
for (const [name, ok] of checks) { console.log((ok ? '✓' : '✗') + ' ' + name); if (!ok) fail++; }
process.exit(fail ? 1 : 0);
