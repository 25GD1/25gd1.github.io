// qos.html 第七轮：主题按钮归位（与状态胶囊成组靠右，不再落单居中）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish7')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-qos-polish7">
/* header 空间分配：品牌居左，状态胶囊+主题按钮成组居右 */
header{justify-content:flex-start}
.status-bar{order:1;margin-left:auto}
#nmThemeBtn{order:2;margin-left:10px}
/* 手机端换行时也保持成组 */
@media(max-width:768px){
  .status-bar{margin-left:auto}
}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('qos 第七轮完成:', t.length);
