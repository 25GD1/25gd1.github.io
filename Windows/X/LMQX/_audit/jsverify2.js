const fs = require('fs'), path = require('path');
const target = process.argv[2];
const outDir = process.argv[3] || path.dirname(target);
const src = fs.readFileSync(target, 'utf8');
let DATA;
try {
  const sandbox = { window: {} };
  DATA = new Function('window', src + '\n;return window.GRAPH_DATA;')(sandbox.window);
} catch (e) { console.log('SYNTAX FAIL: ' + e.message); process.exit(1); }
const { nodes, edges, clusters } = DATA;
const out = [];
out.push('文件: ' + target);
out.push('节点 ' + nodes.length + ' / 边 ' + edges.length + ' / 簇 ' + clusters.length);
const ids = {}, dup = [];
nodes.forEach(n => { if (ids[n.id]) dup.push(n.id); ids[n.id] = n; });
out.push('重复节点ID: ' + (dup.length ? dup.join(',') : '0 OK'));
const cids = {}; clusters.forEach(c => cids[c.id] = 1);
const badCl = nodes.filter(n => !cids[n.cluster]).map(n => n.id + ':' + n.cluster);
out.push('未知簇: ' + (badCl.length ? badCl.join(',') : '0 OK'));
const dangling = [];
edges.forEach((e, i) => {
  if (!ids[e.s]) dangling.push('#' + i + ' s=' + e.s + ' (' + e.label + ')');
  if (!ids[e.t]) dangling.push('#' + i + ' t=' + e.t + ' (' + e.label + ')');
});
out.push('悬空引用: ' + (dangling.length ? '\n  ' + dangling.join('\n  ') : '0 OK'));
const self = edges.filter(e => e.s === e.t);
out.push('自环: ' + (self.length ? self.map(e => e.s).join(',') : '0 OK'));
const ek = {}, dupE = [];
edges.forEach(e => { const k = e.s + '|' + e.t + '|' + e.type + '|' + e.label; if (ek[k]) dupE.push(k); ek[k] = 1; });
out.push('重复边: ' + (dupE.length ? dupE.join('\n  ') : '0 OK'));
const badId = [];
nodes.forEach(n => {
  const v = n.meta && n.meta.idcard; if (!v) return;
  if (!/^\d{17}[\dXx]$/.test(v) && !/^\d{15}$/.test(v)) badId.push(n.label + ' = ' + v);
});
out.push('身份证格式异常: ' + (badId.length ? '\n  ' + badId.join('\n  ') : '0 OK'));
const badPh = [];
nodes.forEach(n => {
  const v = n.meta && n.meta.phone; if (!v) return;
  v.split('/').map(s => s.trim().replace(/\(.*?\)/g, '')).filter(Boolean).forEach(p => {
    if (!/^1\d{10}$/.test(p)) badPh.push(n.label + ' = ' + p);
  });
});
out.push('手机号格式异常: ' + (badPh.length ? '\n  ' + badPh.join('\n  ') : '0 OK'));
const noBasis = nodes.filter(n => n.type === 'person' && !(n.meta && n.meta.basis)).map(n => n.label);
out.push('person 缺 basis: ' + (noBasis.length ? noBasis.length + ' 个: ' + noBasis.slice(0, 25).join(',') : '0 OK'));
const deg = {}; nodes.forEach(n => deg[n.id] = 0);
edges.forEach(e => { deg[e.s] = (deg[e.s] || 0) + 1; deg[e.t] = (deg[e.t] || 0) + 1; });
const iso = nodes.filter(n => (deg[n.id] || 0) === 0).map(n => n.label);
out.push('孤立节点: ' + (iso.length ? iso.join(',') : '0 OK'));
console.log(out.join('\n'));
