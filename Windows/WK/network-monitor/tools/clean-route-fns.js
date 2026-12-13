// 清理未使用的折线函数定义
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function dropBlock(startMarker) {
  const i = t.indexOf(startMarker);
  if (i < 0) { console.log('未找到:', startMarker.slice(0, 40)); return; }
  /* 从起始行找到函数体的结束（行首 '}'） */
  let j = i, depth = 0;
  while (j < t.length) {
    if (t[j] === '{') depth++;
    else if (t[j] === '}') { depth--; if (depth === 0) { j++; break; } }
    j++;
  }
  t = t.slice(0, i) + t.slice(j);
  n++;
}
dropBlock('function buildRoute(x0, y0, x1, y1, rnd){');
dropBlock('function routeAt(pts, f){');
dropBlock('function drawRouteTrail(pts, f, dir, alpha, sizeMul){');
dropBlock('function drawRouteHead(pts, f, dir, alpha, sizeMul){');
fs.writeFileSync(FILE, t);
console.log('清理函数数:', n, '| 长度:', t.length);
