// 一次性迁移：qos 存量限速值按 125 → 128 换算系数校正（保持 Mbps 意图）
// 用法: node tools/migrate-kbps.js
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'qos');
const RATIO = 128 / 125; // 旧值按 125 系数写入；1024 进制下同速需要 ×128/125

function adj(v) { return v > 0 ? Math.max(1, Math.round(v * RATIO)) : v; }

for (const name of ['schedules.json', 'plans.json', 'manual.json']) {
  const FILE = path.join(DIR, name);
  if (!fs.existsSync(FILE)) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { console.log('跳过', name); continue; }
  let n = 0;
  const fix = obj => {
    if (obj && typeof obj.down === 'number' && obj.down > 0) { const nv = adj(obj.down); if (nv !== obj.down) { obj.down = nv; n++; } }
    if (obj && typeof obj.up === 'number' && obj.up > 0) { const nv = adj(obj.up); if (nv !== obj.up) { obj.up = nv; n++; } }
  };
  if (Array.isArray(j)) j.forEach(fix);
  else if (typeof j === 'object') Object.values(j).forEach(fix);
  fs.copyFileSync(FILE, FILE + '.bak-125');
  fs.writeFileSync(FILE, JSON.stringify(j, null, 2));
  console.log(name, '调整', n, '个数值（备份 .bak-125）');
}
console.log('完成');
