// map.html：锚点守卫 + buildPaths 校验
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const p = t.split(a);
  if (p.length > 1) { n += p.length - 1; t = p.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 60)));
}
rep(
  'const a = f.anchor;\n      const spanPx = a.span * view.k;\n      if (spanPx < 56) continue;',
  'const a = f.anchor || { mx: 0, my: 0, span: 0 };\n      const spanPx = a.span * view.k;\n      if (spanPx < 56) continue;'
);
rep(
  'function buildPaths(){\n  /* 国家层 */\n  state.features = state.features.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));',
  'function buildPaths(){\n  /* 国家层 */\n  state.features = state.features.map(f => {\n    const a = anchorOf(f.rings);\n    if (!f.rings || !a) console.error(\'[buildPaths] 异常特征:\', f.name, Array.isArray(f.rings) ? \'rings=\' + f.rings.length : typeof f.rings);\n    return { name: f.name, path: pathFromRings(f.rings || []), anchor: a || { mx: 0, my: 0, span: 0 } };\n  });'
);
fs.writeFileSync(FILE, t);
console.log('guards added:', n, '| 长度:', t.length);
