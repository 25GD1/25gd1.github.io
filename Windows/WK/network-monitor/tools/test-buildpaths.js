// 复现 loadGeo/buildPaths 全流程，定位抛错点
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'map.html'), 'utf8');

const funcs = [];
for (const name of ['topoToFeatures', 'pathFromRings', 'anchorOf', 'cnGeoRings', 'buildPaths']) {
  const m = html.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
  if (!m) { console.log('未找到', name); process.exit(1); }
  funcs.push(m[0]);
}

const topo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'geo', 'world.json'), 'utf8'));
const cn = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'geo', 'china.json'), 'utf8'));

const ctx = vm.createContext({ Math, JSON, Path2D: class { moveTo(){} lineTo(){} closePath(){} }, Infinity, console,
  mercX: lon => lon * Math.PI / 180,
  mercY: lat => { const s = Math.max(-85, Math.min(85, lat)); return Math.log(Math.tan(Math.PI / 4 + s * Math.PI / 360)); } });
ctx.topo = topo;
ctx.cn = cn;
vm.runInContext(funcs.join('\n') + `
try {
  state_features = topoToFeatures(topo);
  console.log('topoToFeatures OK:', state_features.length);
  state_provinces = cnGeoRings(cn);
  console.log('cnGeoRings OK:', state_provinces.length, '| 样例:', JSON.stringify(state_provinces[0]).slice(0, 120));
  state_features = state_features.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));
  console.log('world buildPaths OK');
  state_cnPaths = state_provinces.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));
  console.log('cn buildPaths OK, provinces:', state_cnPaths.length);
  console.log('anchor样例:', JSON.stringify(state_cnPaths.slice(0, 3).map(f => ({ n: f.name, a: f.anchor }))));
} catch (e) {
  console.log('THROWN:', e.stack);
}
`, ctx);
