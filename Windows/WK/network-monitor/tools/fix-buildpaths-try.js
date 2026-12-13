// buildPaths：逐国 try/catch（单个国家失败不影响整体）+ 错误输出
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
  'function buildPaths(){' + '\n' +
  '  /* 国家层 */' + '\n' +
  '  state.features = state.features.map(f => {' + '\n' +
  '    const a = anchorOf(f.rings);' + '\n' +
  '    if (!f.rings || !a) console.error(\'[buildPaths] 异常特征:\', f.name, Array.isArray(f.rings) ? \'rings=\' + f.rings.length : typeof f.rings);' + '\n' +
  '    return { name: f.name, path: pathFromRings(f.rings || []), anchor: a || { mx: 0, my: 0, span: 0 } };' + '\n' +
  '  });' + '\n' +
  '  /* 中国省界层（叠加在国家层之上） */' + '\n' +
  '  state.cnPaths = state.provinces.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));' + '\n' +
  '}',
  'function buildPaths(){' + '\n' +
  '  /* 国家层：逐国 try/catch，单个失败不影响整体 */' + '\n' +
  '  state.features = state.features.map(f => {' + '\n' +
  '    try {' + '\n' +
  '      return { name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) };' + '\n' +
  '    } catch (e) {' + '\n' +
  '      console.error(\'[buildPaths] \' + f.name + \' 构建失败:\', e.message, e.stack.split(\'\\n\')[1]);' + '\n' +
  '      return { name: f.name, path: null, anchor: { mx: 0, my: 0, span: 0 } };' + '\n' +
  '    }' + '\n' +
  '  }).filter(Boolean);' + '\n' +
  '  /* 中国省界层（叠加在国家层之上） */' + '\n' +
  '  state.cnPaths = state.provinces.map(f => {' + '\n' +
  '    try {' + '\n' +
  '      return { name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) };' + '\n' +
  '    } catch (e) {' + '\n' +
  '      console.error(\'[buildPaths] 省界 \' + f.name + \' 失败:\', e.message);' + '\n' +
  '      return { name: f.name, path: null, anchor: { mx: 0, my: 0, span: 0 } };' + '\n' +
  '    }' + '\n' +
  '  }).filter(Boolean);' + '\n' +
  '}'
);
fs.writeFileSync(FILE, t);
console.log('done:', n, '| 长度:', t.length);
