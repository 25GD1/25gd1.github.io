// map.html：飞线改为彗星式（小亮头 + 锥形拖尾），任何缩放比例都协调
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const p = t.split(a);
  if (p.length > 1) { n += p.length - 1; t = p.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
const NL = '\n';

/* 1. drawTrail/drawBar → drawComet */
rep(
  'function drawTrail(arc, f, dir, alphaMul, widthMul){' + NL +
  '  const seg = 0.26, steps = 10;' + NL +
  '  ctx.lineCap = \'round\';' + NL +
  '  let prev = null;' + NL +
  '  for (let s = 0; s <= steps; s++) {' + NL +
  '    const off = seg * (1 - s / steps) * (dir === \'out\' ? -1 : 1);' + NL +
  '    const ff = Math.max(0, Math.min(1, f + off));' + NL +
  '    const [ax, ay] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, ff);' + NL +
  '    if (prev) {' + NL +
  '      const k = 1 - s / steps;' + NL +
  '      ctx.strokeStyle = dir === \'out\'' + NL +
  '        ? \'rgba(96,165,250,\' + ((0.9 * k + 0.08) * alphaMul).toFixed(3) + \')\'' + NL +
  '        : \'rgba(34,211,238,\' + ((0.9 * k + 0.08) * alphaMul).toFixed(3) + \')\';' + NL +
  '      ctx.lineWidth = Math.max(0.6, (1 + 1.6 * k) * widthMul);' + NL +
  '      ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(ax, ay); ctx.stroke();' + NL +
  '    }' + NL +
  '    prev = [ax, ay];' + NL +
  '  }' + NL +
  '}' + NL +
  'function drawBar(arc, f, dir, barScale, alphaMul){' + NL +
  '  const barW = 16 * barScale, barH = 5 * barScale;' + NL +
  '  const [px, py] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, f);' + NL +
  '  const nf = Math.max(0, Math.min(1, f + (dir === \'out\' ? 0.02 : -0.02)));' + NL +
  '  const [qx, qy] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, nf);' + NL +
  '  const ang = Math.atan2(qy - py, qx - px);' + NL +
  '  ctx.save();' + NL +
  '  ctx.translate(px, py); ctx.rotate(ang);' + NL +
  '  const bg = ctx.createLinearGradient(-barW / 2, 0, barW / 2, 0);' + NL +
  '  if (dir === \'out\') { bg.addColorStop(0, \'rgba(96,165,250,.15)\'); bg.addColorStop(0.7, \'#60a5fa\'); bg.addColorStop(1, \'#dbeafe\'); }' + NL +
  '  else { bg.addColorStop(0, \'rgba(34,211,238,.15)\'); bg.addColorStop(0.7, \'#22d3ee\'); bg.addColorStop(1, \'#cffafe\'); }' + NL +
  '  ctx.fillStyle = bg;' + NL +
  '  ctx.fillRect(-barW / 2, -barH / 2, barW, barH);' + NL +
  '  const glow = dir === \'out\' ? \'rgba(96,165,250,.14)\' : \'rgba(34,211,238,.14)\';' + NL +
  '  ctx.fillStyle = glow;' + NL +
  '  ctx.fillRect(-barW * 0.9, -barH * 1.4, barW * 1.8, barH * 2.8);' + NL +
  '  ctx.restore();' + NL +
  '}',
  '/* 彗星飞线：小亮头 + 锥形拖尾，长度按弧长比例、粗细按屏幕像素，任何缩放都协调 */' + NL +
  'const COMET_STYLE = {' + NL +
  '  out: { main: \'96,165,250\', head: \'#dbeafe\' },' + NL +
  '  in:  { main: \'34,211,238\', head: \'#cffafe\' }' + NL +
  '};' + NL +
  'function drawComet(arc, f, dir, fade, zr){' + NL +
  '  const C = COMET_STYLE[dir];' + NL +
  '  const seg = 0.18, steps = 12;' + NL +
  '  ctx.lineCap = \'round\';' + NL +
  '  let prev = null;' + NL +
  '  for (let s = 0; s <= steps; s++) {' + NL +
  '    const off = seg * (1 - s / steps) * (dir === \'out\' ? -1 : 1);' + NL +
  '    const ff = Math.max(0, Math.min(1, f + off));' + NL +
  '    const [ax, ay] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, ff);' + NL +
  '    if (prev) {' + NL +
  '      const k = 1 - s / steps;' + NL +
  '      ctx.strokeStyle = \'rgba(\' + C.main + \',\' + (fade * (0.85 * k + 0.12)).toFixed(3) + \')\';' + NL +
  '      ctx.lineWidth = 0.4 + 2.0 * k;' + NL +
  '      ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(ax, ay); ctx.stroke();' + NL +
  '    }' + NL +
  '    prev = [ax, ay];' + NL +
  '  }' + NL +
  '  /* 头部亮点：固定屏幕尺寸，任何缩放都清晰锐利 */' + NL +
  '  const [hx2, hy2] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, f);' + NL +
  '  ctx.fillStyle = \'rgba(\' + C.main + \',\' + (0.35 * fade).toFixed(3) + \')\';' + NL +
  '  ctx.beginPath(); ctx.arc(hx2, hy2, 5, 0, Math.PI * 2); ctx.fill();' + NL +
  '  ctx.fillStyle = C.head;' + NL +
  '  ctx.beginPath(); ctx.arc(hx2, hy2, 2.2, 0, Math.PI * 2); ctx.fill();' + NL +
  '}'
);

/* 2. 目标循环里的调用替换 */
rep(
  '    const outT = easeInOutCubic(arc.phase);' + NL +
  '    const inT = easeInOutCubic((arc.phase + 0.5) % 1);' + NL +
  '    const mul = Math.min(1, zr + 0.15);' + NL +
  '    const wMul = Math.min(1, zr + 0.25);' + NL +
  '    const barScale = Math.max(0.75, Math.min(1.25, zr + 0.3));' + NL +
  NL +
  '    /* 拖尾：dir=out 尾在后方（f 更小），dir=in 尾在后方（f 更大） */' + NL +
  '    function drawTrail(f, dir) {' + NL +
  '      const seg = 0.26, steps = 18;' + NL +
  '      ctx.lineCap = \'round\';' + NL +
  '      let prev = null;' + NL +
  '      for (let s = 0; s <= steps; s++) {' + NL +
  '        const off = seg * (1 - s / steps) * (dir === \'out\' ? -1 : 1);' + NL +
  '        const ff = Math.max(0, Math.min(1, f + off));' + NL +
  '        const [ax, ay] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, ff);' + NL +
  '        if (prev) {' + NL +
  '          const k = 1 - s / steps;' + NL +
  '          const col = dir === \'out\' ? \'96,165,250\' : \'34,211,238\';' + NL +
  '          ctx.strokeStyle = \'rgba(\' + col + \',\' + ((0.9 * k + 0.08) * mul).toFixed(3) + \')\';' + NL +
  '          ctx.lineWidth = Math.max(0.6, (1 + 1.6 * k) * wMul);' + NL +
  '          ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(ax, ay); ctx.stroke();' + NL +
  '        }' + NL +
  '        prev = [ax, ay];' + NL +
  '      }' + NL +
  '    }' + NL +
  '    /* 数据长方形条：朝向 = 运动方向切线 */' + NL +
  '    function drawBar(f, dir) {' + NL +
  '      const barW = 17 * barScale, barH = 5.5 * barScale;' + NL +
  '      const [px, py] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, f);' + NL +
  '      const nf = Math.max(0, Math.min(1, f + (dir === \'out\' ? 0.02 : -0.02)));' + NL +
  '      const [qx, qy] = pointOnCubic(arc.x0, arc.y0, arc.c1x, arc.c1y, arc.c2x, arc.c2y, arc.x1, arc.y1, nf);' + NL +
  '      const ang = Math.atan2(qy - py, qx - px);' + NL +
  '      ctx.save();' + NL +
  '      ctx.translate(px, py);' + NL +
  '      ctx.rotate(ang);' + NL +
  '      ctx.shadowColor = dir === \'out\' ? \'rgba(96,165,250,.9)\' : \'rgba(34,211,238,.9)\';' + NL +
  '      ctx.shadowBlur = 10;' + NL +
  '      const bg = ctx.createLinearGradient(-barW / 2, 0, barW / 2, 0);' + NL +
  '      if (dir === \'out\') { bg.addColorStop(0, \'rgba(96,165,250,.15)\'); bg.addColorStop(0.75, \'#60a5fa\'); bg.addColorStop(1, \'#dbeafe\'); }' + NL +
  '      else { bg.addColorStop(0, \'rgba(34,211,238,.15)\'); bg.addColorStop(0.75, \'#22d3ee\'); bg.addColorStop(1, \'#cffafe\'); }' + NL +
  '      ctx.fillStyle = bg;' + NL +
  '      ctx.fillRect(-barW / 2, -barH / 2, barW, barH);' + NL +
  '      ctx.restore();' + NL +
  '    }' + NL +
  NL +
  '    /* 发出（蓝，本机→目标）+ 接收（青，目标→本机），相位错开半周期 */' + NL +
  '    drawTrail(outT, \'out\');' + NL +
  '    drawBar(outT, \'out\');' + NL +
  '    drawTrail(1 - inT, \'in\');' + NL +
  '    drawBar(1 - inT, \'in\');',
  '    /* 发出（蓝，本机→目标）+ 接收（青，目标→本机），相位错开半周期 */' + NL +
  '    drawComet(arc, outT, \'out\', fade, zr);' + NL +
  '    drawComet(arc, 1 - inT, \'in\', fade, zr);'
);

fs.writeFileSync(FILE, t);
console.log('完成：替换', n, '处，长度', t.length);
