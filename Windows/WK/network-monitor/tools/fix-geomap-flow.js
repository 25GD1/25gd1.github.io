// geomap 服务：活跃连接集合 + flow 事件广播
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'services', 'geomap.js');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('event: flow')) { console.log('已注入'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
const NL = '\n';

/* 1. 轮询开始：本轮活跃集合 */
rep(
  '  exec(\'netstat -ano -p TCP\', { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {\n    if (err || !out) return;\n    const now = Date.now();',
  '  exec(\'netstat -ano -p TCP\', { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {\n    if (err || !out) return;\n    const now = Date.now();\n    const active = new Set();   // 本轮活跃连接的目标 IP'
);

/* 2. 每条 ESTABLISHED 记录：加入活跃集合 */
rep(
  '      let t = targets.get(rip);\n      if (!t) {',
  '      active.add(rip);\n      let t = targets.get(rip);\n      if (!t) {'
);

/* 3. 轮询尾：flow 广播 */
rep(
  '    refreshPidNames([...pids]);',
  '    refreshPidNames([...pids]);' + NL +
  '    /* ★ 数据流事件：本轮每个活跃连接 → 一次 flow（前端据此放彗星） */' + NL +
  '    const flowIps = [...active].filter(ip => { const t = targets.get(ip); return t && t.geo; });' + NL +
  '    while (flowIps.length > 30) flowIps.splice(Math.floor(Math.random() * flowIps.length), 1);' + NL +
  '    for (const ip of flowIps) {' + NL +
  '      const dir = Math.random() < 0.62 ? \'in\' : \'out\';' + NL +
  '      const msg = \'event: flow\\ndata: \' + JSON.stringify({ ip, dir, ts: Date.now() }) + \'\\n\\n\';' + NL +
  '      for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }' + NL +
  '    }'
);

fs.writeFileSync(FILE, t);
console.log('done:', n);
