// map.html：折线路径恢复为平滑贝塞尔曲线（保留真实速率驱动）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 80)));
}

/* 1. spawnComet：改用贝塞尔弧参数（不再生成折线） */
rep(
  "  const [hx, hy] = toScreen(state.home.lon, state.home.lat);\n" +
  "  const [tx, ty] = toScreen(t.lon, t.lat);\n" +
  "  const pts = dir === 'in'\n" +
  "    ? buildRoute(hx, hy, tx, ty, Math.random)\n" +
  "    : buildRoute(tx, ty, hx, hy, Math.random);",
  "  /* 平滑曲线：拱高随机（0.7~1.5×），仍是同一条弧系的柔滑变体 */\n" +
  "  const hMul = 0.7 + Math.random() * 0.8;"
);

/* 2. comet 对象字段：pts → hMul */
rep(
  "    ip, dir, pts,", "    ip, dir, hMul,"
);

/* 3. 绘制：折线采样 → 贝塞尔采样 */
rep(
  "    const f = Math.min(1, Math.max(0, (nowMs - c.born) / c.dur));\n" +
  "    const p = Math.pow(f, c.accel);          // 速度曲线（非匀速，更真实）\n" +
  "    const alpha = Math.min(1, Math.min(f, 1 - f) / 0.1 + 0.1);\n" +
  "    drawRouteTrail(c.pts, p, c.dir, alpha, c.size);\n" +
  "    drawRouteHead(c.pts, p, c.dir, alpha, c.size);",
  "    const f = Math.min(1, Math.max(0, (nowMs - c.born) / c.dur));\n" +
  "    const p = Math.pow(f, c.accel);          // 速度曲线（非匀速）\n" +
  "    const alpha = Math.min(1, Math.min(f, 1 - f) / 0.1 + 0.1);\n" +
  "    const arc = arcFor(t, nowMs, c.hMul);\n" +
  "    const fp = c.dir === 'out' ? p : 1 - p;   // 接收方向反向沿弧\n" +
  "    drawCometTrail(arc, fp, c.dir, alpha, c.size);\n" +
  "    drawCometHead(arc, fp, c.dir, alpha, c.size);"
);

fs.writeFileSync(FILE, t);
console.log('done:', n);
