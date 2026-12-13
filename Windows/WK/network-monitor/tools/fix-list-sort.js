// renderList：境外目标置顶排序
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 70)));
}
rep(
  "    if (!state.order.length) return;\n    el.innerHTML = state.order.map(ip => {\n      const t = state.targets.get(ip);",
  "    if (!state.order.length) return;\n" +
  "    /* 境外目标置顶，其后按最近活跃排序 */\n" +
  "    const items = state.order.map(ip => state.targets.get(ip)).filter(Boolean);\n" +
  "    items.sort((a, b) => {\n" +
  "      const ab = x => (x.country && x.country !== '中国') ? 1 : 0;\n" +
  "      if (ab(a) !== ab(b)) return ab(b) - ab(a);\n" +
  "      return b.last - a.last;\n" +
  "    });\n" +
  "    el.innerHTML = items.map(t => {"
);
fs.writeFileSync(FILE, t);
console.log('done:', n);
