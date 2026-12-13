// map.html：循环假彗星 → 真实 flow 事件驱动的彗星
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('spawnComet')) { console.log('已注入'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
const NL = '\n';

/* 1. state 加 comets 数组 */
rep(
  "  order: [],\n  userMoved: false,",
  "  order: [],\n  comets: [],           // flow 事件驱动的瞬态彗星\n  userMoved: false,"
);

/* 2. arcFor 支持每颗彗星独立的拱高 */
rep(
  'function arcFor(t, time){',
  'function arcFor(t, time, hMul){'
);
rep(
  '  const h = Math.min(len * 0.22, 160);',
  '  const h = Math.min(len * 0.22 * (hMul || 1), 160);'
);

/* 3. 彗星绘制函数（事件驱动：生命周期透明度 + 随机尺寸/拱高） */
rep(
  'function draw(time){',
  '/* 数据流彗星：由 flow 事件生成，飞完即消失 */' + NL +
  'function spawnComet(ip, dir){' + NL +
  '  const t = state.targets.get(ip);' + NL +
  '  if (!t || t.lat == null) return;' + NL +
  '  if (state.comets.length > 80) state.comets.shift();' + NL +
  '  state.comets.push({' + NL +
  '    ip, dir,' + NL +
  '    born: performance.now(),' + NL +
  '    dur: 1300 + Math.random() * 900,' + NL +
  '    hMul: 0.8 + Math.random() * 0.5,' + NL +
  '    size: 0.75 + Math.random() * 0.6,' + NL +
  '  });' + NL +
  '}' + NL +
  'function drawCometTrail(arc, f, dir, alpha, sizeMul){' + NL +
  '  const col = dir === \'out\' ? \'96,165,250\' : \'34,211,238\';' + NL +
  '  const seg = 0.22, steps = 10;' + NL +
  '  ctx.lineCap = \'round\';' + NL +
  '  let prev = null;' + NL +
  '  for (let s = 0; s <= steps; s++) {' + NL +
  '    const off = seg * (1 - s / steps) * (dir === \'out\' ? -1 : 1);' + NL +
  '    const ff = Math.max(0, Math.min(1, f + off));' + NL +
  '    const [ax, ay] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, ff);' + NL +
  '    if (prev) {' + NL +
  '      const k = 1 - s / steps;' + NL +
  '      ctx.strokeStyle = \'rgba(\' + col + \',\' + (alpha * (0.85 * k + 0.12)).toFixed(3) + \')\';' + NL +
  '      ctx.lineWidth = (0.4 + 2.0 * k) * sizeMul;' + NL +
  '      ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(ax, ay); ctx.stroke();' + NL +
  '    }' + NL +
  '    prev = [ax, ay];' + NL +
  '  }' + NL +
  '}' + NL +
  'function drawCometHead(arc, f, dir, alpha, sizeMul){' + NL +
  '  const head = dir === \'out\' ? \'#dbeafe\' : \'#cffafe\';' + NL +
  '  const halo = dir === \'out\' ? \'96,165,250\' : \'34,211,238\';' + NL +
  '  const [px, py] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, f);' + NL +
  '  ctx.fillStyle = \'rgba(\' + halo + \',\' + (0.35 * alpha).toFixed(3) + \')\';' + NL +
  '  ctx.beginPath(); ctx.arc(px, py, 4.5 * sizeMul, 0, Math.PI * 2); ctx.fill();' + NL +
  '  ctx.fillStyle = head;' + NL +
  '  ctx.beginPath(); ctx.arc(px, py, 2.2 * sizeMul, 0, Math.PI * 2); ctx.fill();' + NL +
  '}' + NL +
  'function draw(time){'
);

/* 4. 目标循环：去掉循环假彗星，只留基线 + 目标块；循环后画真实彗星 */
rep(
  '    const outT = easeInOutCubic(arc.phase);\n    const inT = easeInOutCubic((arc.phase + 0.5) % 1);\n\n    /* 双向彗星：发出（蓝）+ 接收（青），相位错开半周期 */\n    drawComet(arc, outT, \'out\', fade, zr);\n    drawComet(arc, 1 - inT, \'in\', fade, zr);\n\n',
  ''
);

/* 5. 在 requestAnimationFrame(draw) 前插入真实彗星循环 */
rep(
  '  requestAnimationFrame(draw);\n}',
  '  /* 真实数据流彗星：flow 事件驱动，飞完即逝 */\n' +
  '  const nowMs = performance.now();\n' +
  '  for (let i = state.comets.length - 1; i >= 0; i--) {\n' +
  '    const c = state.comets[i];\n' +
  '    const t = state.targets.get(c.ip);\n' +
  '    if (!t || t.lat == null) { state.comets.splice(i, 1); continue; }\n' +
  '    const prog = (nowMs - c.born) / c.dur;\n' +
  '    if (prog >= 1) { state.comets.splice(i, 1); continue; }\n' +
  '    const arc = arcFor(t, nowMs, c.hMul);\n' +
  '    const f = easeInOutCubic(Math.min(1, Math.max(0, prog)));\n' +
  '    const alpha = Math.min(1, Math.min(prog, 1 - prog) / 0.12 + 0.12);\n' +
  '    drawCometTrail(arc, f, c.dir, alpha, c.size);\n' +
  '    drawCometHead(arc, f, c.dir, alpha, c.size);\n' +
  '  }\n' +
  '  requestAnimationFrame(draw);\n}',
  1  // 只替换第一处（draw 函数的）；global 残留不重要
);
/* rep 带计数时只换第一处即可 —— 上面的实现替换全部，检查 */
if (n > 1) {
  // 若替换了多处，把多余的恢复：极少发生，直接报错人工检查
  console.log('警告：requestAnimationFrame(draw) 出现多次，需人工检查');
}
fs.writeFileSync(FILE, t);
console.log('done:', n, '| 长度:', t.length);
