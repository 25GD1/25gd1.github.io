// qos.html 第六轮：头部归位 + 滚动性能修复
// 用法: node tools/refactor-qos6.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish6')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-qos-polish6">
/* ============================================================
   ① 头部归位：显式占第 1 行，卡片行号顺延
   （此前头部无行号，被自动放置推到了已占用行之后）
   ============================================================ */
@media(min-width:1500px){
  .container>header{grid-column:1/-1;grid-row:1}
  .container>section.card:nth-of-type(1){grid-column:1/-1;grid-row:2}
  .container>section.card:nth-of-type(2){grid-column:1;grid-row:3}
  .container>section.card:nth-of-type(4){grid-column:2;grid-row:3}
  .container>section.card:nth-of-type(3){grid-column:1/-1;grid-row:4}
  .container>section.card:nth-of-type(5){grid-column:1/-1;grid-row:5}
}

/* ============================================================
   ② 滚动性能：去掉卡片/胶囊的实时模糊（底色已近不透明，模糊无意义
      却让滚动每帧重算），渲染不再慢半拍
   ============================================================ */
.card{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;
  contain:layout style}
.status-pill{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
/* 悬停位移保留，但加 GPU 合成提示，滚动更顺 */
.card{will-change:auto;transform:translateZ(0)}
.card:hover{transform:translateY(-2px) translateZ(0)}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('qos 第六轮完成:', t.length);
