const fs = require('fs');
['LMQX', 'zwb', 'zyh'].forEach(k => {
  const p = `C:/Users/21305/Desktop/X/${k}/架构/关系数据.js`;
  const src = fs.readFileSync(p, 'utf8');
  const D = new Function('window', src + '\n;return window.GRAPH_DATA;')({});
  const byId = {};
  D.nodes.forEach(n => {
    const m = (n.meta || {}).idcard;
    if (!m) return;
    (byId[m] = byId[m] || []).push(n.label + '(' + n.id + ')');
  });
  const dup = Object.entries(byId).filter(([, v]) => v.length > 1);
  console.log('===== ' + k + ' 节点' + D.nodes.length + ' 边' + D.edges.length);
  console.log(dup.length ? '共用证号 ' + dup.length + ' 组:' : '共用证号 0 ✔');
  dup.forEach(([idc, v]) => console.log('  ' + idc + ' → ' + v.join(' | ')));
  // 同名不同 ID
  const byName = {};
  D.nodes.forEach(n => { if (n.type === 'person') (byName[n.label] = byName[n.label] || []).push(n.id); });
  const dn = Object.entries(byName).filter(([, v]) => v.length > 1);
  console.log(dn.length ? '同名多节点 ' + dn.length + ' 组: ' + dn.map(([n, v]) => n + '→' + v.join(',')).join(' ; ') : '同名多节点 0 ✔');
});
