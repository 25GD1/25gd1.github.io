const fs = require('fs');
const dir = 'C:/Users/21305/Desktop/X/LMQX/架构/';
const html = fs.readFileSync(dir + '关系图谱.html', 'utf8');
const re = /<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g;
let m, i = 0, bad = 0;
while ((m = re.exec(html))) {
  i++;
  try { new Function(m[1]); } catch (e) { bad++; console.log('SCRIPT#' + i + ' 语法错: ' + e.message); }
}
console.log('内联脚本 ' + i + ' 段, 语法错 ' + bad);
const srcRe = /<script[^>]*src="([^"]+)"/g;
let s;
while ((s = srcRe.exec(html))) {
  const file = dir + s[1].split('?')[0];
  console.log((fs.existsSync(file) ? 'OK   ' : 'MISS ') + s[1]);
}
// 关键 DOM id 是否齐全
const ids = ['lstats', 'search', 'brand', 'panel'];
ids.forEach(id => {
  const has = new RegExp('id="' + id + '"').test(html);
  console.log((has ? 'OK   ' : 'MISS ') + '#' + id);
});
