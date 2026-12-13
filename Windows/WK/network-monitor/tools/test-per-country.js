// 逐国构建定位抛错的国家
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'map.html'), 'utf8');

const funcs = [];
for (const name of ['topoToFeatures', 'pathFromRings', 'anchorOf']) {
  const m = html.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
  if (!m) { console.log('未找到', name); process.exit(1); }
  funcs.push(m[0]);
}

const topo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'geo', 'world.json'), 'utf8'));
const ctx = vm.createContext({
  Math, JSON, console,
  Path2D: class { moveTo(){} lineTo(){} closePath(){} },
  Infinity,
  mercX: lon => lon * Math.PI / 180,
  mercY: lat => { const s = Math.max(-85, Math.min(85, lat)); return Math.log(Math.tan(Math.PI / 4 + s * Math.PI / 360)); },
});
ctx.topo = topo;
vm.runInContext(funcs.join('\n') + `
const feats = topoToFeatures(topo);
console.log('features:', feats.length);
let ok = 0;
feats.forEach(f => {
  try {
    pathFromRings(f.rings);
    anchorOf(f.rings);
    ok++;
  } catch (e) {
    console.log('✗ 国家:', f.name, '| rings:', Array.isArray(f.rings) ? f.rings.length : typeof f.rings, '| 错误:', e.message);
  }
});
console.log('成功:', ok, '/', feats.length);
`, ctx);
