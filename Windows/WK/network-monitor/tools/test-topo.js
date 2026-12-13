// 单元验证：从 map.html 抽取 topoToFeatures，用真实 world.json 跑
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'map.html'), 'utf8');
const m = html.match(/(function topoToFeatures\(topo\)\{[\s\S]*?\n\})/);
if (!m) { console.log('函数未找到'); process.exit(1); }
const topo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'geo', 'world.json'), 'utf8'));
const ctx = vm.createContext({ Math, JSON });
ctx.topo = topo;
vm.runInContext(m[1] + '\nresult = topoToFeatures(topo);', ctx);
const feats = ctx.result;
console.log('features:', feats.length);
const byName = {};
feats.forEach(f => byName[f.name] = f);
for (const n of ['China', 'Russia', 'United States of America', 'Fiji', 'Japan']) {
  const f = byName[n];
  console.log(n + ':', f ? ('rings=' + f.rings.length + ' points=' + f.rings.reduce((s, r) => s + r.length, 0)) : '(缺)');
}
const cn = byName['China'];
if (cn) {
  const xs = cn.rings.reduce((a, r) => a.concat(r), []).map(p => p[0]);
  console.log('China 经度范围:', Math.min(...xs).toFixed(1), '~', Math.max(...xs).toFixed(1));
}
