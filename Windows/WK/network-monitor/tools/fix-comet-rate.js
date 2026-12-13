// map.html：彗星尺寸/速度由 flow.rateKBps（真实吞吐）驱动
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('rateKBps')) { console.log('已注入'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 80)));
}

/* 1. spawnComet 接收 rateKBps */
rep(
  'function spawnComet(ip, dir){',
  'function spawnComet(ip, dir, rateKBps){\n' +
  '  rateKBps = Math.max(1, Number(rateKBps) || 1);'
);

/* 2. 尺寸/时长 ∝ 真实速率（对数压缩，避免极端值） */
rep(
  '    dur: 1400 + Math.random() * 1200,\n' +
  '    size: 0.75 + Math.random() * 0.6,\n' +
  '    accel: 0.6 + Math.random() * 0.8,   // 速度曲线：先快后慢 / 匀速 / 先慢后快',
  '    /* 真实速率 → 表现：流速越大飞得越快越粗（对数压缩 1~1000KB/s） */\n' +
  '    dur: 2400 - Math.min(1500, Math.log10(rateKBps + 1) * 620) + Math.random() * 300,\n' +
  '    size: 0.65 + Math.min(1.35, Math.log10(rateKBps + 1) * 0.62) * (0.85 + Math.random() * 0.3),\n' +
  '    accel: 0.75 + Math.random() * 0.5,\n' +
  '    rateKBps,'
);

/* 3. flow 事件把 rate 传给 spawnComet */
rep(
  "    try { const f = JSON.parse(e.data); spawnComet(f.ip, f.dir); } catch (err) {}",
  "    try { const f = JSON.parse(e.data); spawnComet(f.ip, f.dir, f.rateKBps); } catch (err) {}"
);

/* 4. 彗星数量上限放宽（重流量时可同时存在更多） */
rep(
  '  if (state.comets.length > 80) state.comets.shift();',
  '  if (state.comets.length > 120) state.comets.shift();'
);

fs.writeFileSync(FILE, t);
console.log('done:', n);
