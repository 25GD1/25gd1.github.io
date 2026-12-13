// 输出缺 path/anchor 的特征详情
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, 'test-map-page.js');
let t = fs.readFileSync(FILE, 'utf8');
const marker = "console.log('features:', st && st.features ? st.features.length : '(缺)',";
if (!t.includes('BAD-FEATURES-DIAG')) {
  const insert = `  const bad = st && st.features ? st.features.filter(f => !(f.path && f.anchor)) : [];
  console.log('BAD-FEATURES-DIAG:', JSON.stringify(bad.slice(0, 5).map(f => ({ name: f.name, keys: Object.keys(f), hasRings: !!f.rings }))));`;
  t = t.replace(marker, 'BAD-FEATURES-DIAG-PLACEHOLDER\n  ' + marker);
  t = t.replace('BAD-FEATURES-DIAG-PLACEHOLDER', insert + ' // BAD-FEATURES-DIAG');
  fs.writeFileSync(FILE, t);
  console.log('diag added');
} else console.log('already');
