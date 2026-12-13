// 一次性归一化：存量限速值（KB/s）按整数 MB/s 对齐（1024 的整数倍），消除 UI 小数
// 用法: node tools/migrate-mbs.js
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'qos');

function norm(v) {
  if (!(v > 0)) return v;
  let nv = Math.round(v / 1024) * 1024;
  if (nv === 0) nv = 1024; // 原值 > 0 不允许归零（归零 = 不限速）
  return nv;
}

for (const name of ['schedules.json', 'plans.json', 'manual.json']) {
  const FILE = path.join(DIR, name);
  if (!fs.existsSync(FILE)) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { console.log('跳过', name); continue; }
  let n = 0;
  const fix = obj => {
    if (obj && typeof obj.down === 'number' && obj.down > 0) { const nv = norm(obj.down); if (nv !== obj.down) { obj.down = nv; n++; } }
    if (obj && typeof obj.up === 'number' && obj.up > 0) { const nv = norm(obj.up); if (nv !== obj.up) { obj.up = nv; n++; } }
  };
  if (Array.isArray(j)) j.forEach(fix);
  else if (typeof j === 'object') Object.values(j).forEach(fix);
  fs.copyFileSync(FILE, FILE + '.bak-mbs');
  fs.writeFileSync(FILE, JSON.stringify(j, null, 2));
  console.log(name, '归一化', n, '个数值（备份 .bak-mbs）');
}
console.log('完成');
