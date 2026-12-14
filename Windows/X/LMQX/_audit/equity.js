const fs = require('fs');
const dir = 'C:/Users/21305/Desktop/X/';
const files = { 'LMQX': 'LMQX/架构/关系数据.js', 'zwb': 'zwb/架构/关系数据.js', 'zyh': 'zyh/架构/关系数据.js' };
for (const [k, rel] of Object.entries(files)) {
  const src = fs.readFileSync(dir + rel, 'utf8');
  const DATA = new Function('window', src + '\n;return window.GRAPH_DATA;')({});
  const byCo = {};
  DATA.edges.forEach(e => {
    if (!['coop', 'company'].includes(e.type)) return;
    const m = e.label.match(/(\d+(?:\.\d+)?)\s*%/);
    if (!m) return;
    (byCo[e.t] = byCo[e.t] || []).push({ s: e.s, v: parseFloat(m[1]), label: e.label, conf: e.conf });
  });
  const nodeMap = {}; DATA.nodes.forEach(n => nodeMap[n.id] = n);
  console.log('===== ' + k + ' =====');
  Object.entries(byCo).forEach(([cid, arr]) => {
    const sum = arr.reduce((a, b) => a + b.v, 0);
    const nm = (nodeMap[cid] || {}).label || cid;
    const flag = Math.abs(sum - 100) < 0.01 ? '' : (sum > 100 ? '  ← 超100' : '  ← 不足');
    if (arr.length > 1) console.log((nm + '').padEnd(26) + ' 项' + String(arr.length).padStart(3) + '  合计 ' + sum.toFixed(2) + '%' + flag);
    if (Math.abs(sum - 100) >= 0.01 && arr.length > 1) {
      arr.sort((a, b) => b.v - a.v).forEach(x => console.log('      ' + ((nodeMap[x.s] || {}).label || x.s).padEnd(10) + x.v + '%  ' + x.label + ' [' + x.conf + ']'));
    }
  });
  console.log('');
}
