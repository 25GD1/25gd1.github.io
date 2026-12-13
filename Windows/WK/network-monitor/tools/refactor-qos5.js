// qos.html 第五轮：大屏布局重构（配对分区 + 等高对齐）
// 用法: node tools/refactor-qos5.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish5')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-qos-polish5">
/* ============================================================
   大屏布局重构（≥1500px）
   DOM 顺序: ①在线设备 ②手动限速 ③定时策略 ④套餐策略 ⑤游戏时段
   新分区:
     第1行  ①在线设备（通栏）
     第2行  ②手动限速 │ ④套餐策略   ← 两个纯表单卡配对，高度相近
     第3行  ③定时策略（通栏：表单+表格都很高）
     第4行  ⑤游戏时段（通栏）
   卡片等高拉伸 + 操作栏吸底 → 底边整齐对齐
   ============================================================ */
@media(min-width:1500px){
  .container{align-items:stretch;grid-auto-rows:minmax(0,auto)}
  .container>section.card{display:flex;flex-direction:column}
  .container>section.card:nth-of-type(1){grid-column:1/-1;grid-row:1}
  .container>section.card:nth-of-type(2){grid-column:1;grid-row:2}
  .container>section.card:nth-of-type(4){grid-column:2;grid-row:2}
  .container>section.card:nth-of-type(3){grid-column:1/-1;grid-row:3}
  .container>section.card:nth-of-type(5){grid-column:1/-1;grid-row:4}
  /* 卡片内最后一段操作区吸底，两张配对卡底边对齐 */
  .container>section.card .actions{margin-top:auto;padding-top:20px}
  .container>section.card .card-header{flex-shrink:0}
  .container>section.card table{flex-shrink:0}
}

/* 配对卡内部节奏统一：表单块间距一致 */
.card .form-group{margin-bottom:16px}
.card .form-group:last-child{margin-bottom:0}
.limit-row:last-of-type{margin-bottom:0}

/* ============================================================
   中屏（<1500px）单栏：卡片间距统一，消除参差
   ============================================================ */
@media(max-width:1499px){
  .container>section.card{margin-bottom:20px}
  .container>section.card:last-of-type{margin-bottom:0}
}

/* ============================================================
   通用对齐细节（所有断点生效）
   ============================================================ */
/* 表格动作列内容垂直居中 */
td .row-actions,td .toggle,td .btn{vertical-align:middle}
/* 快捷预设 chips 与输入框同一基线 */
.limit-row .quick-chips{align-items:center}
/* card-header 内按钮与标题同高 */
.card-header .btn-ghost,.card-header .btn{flex-shrink:0}
/* 输入框统一高度 */
.form-input,.form-select{min-height:40px}
.input-with-unit input{min-height:38px}
.btn{min-height:38px}
.btn-ghost{min-height:32px}
/* 定时/套餐表单按钮与输入框底对齐 */
.schedule-form-grid .btn,.plan-form-grid .btn{min-height:40px}
/* 进度条与文字基线 */
.rank-item{align-items:center}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('qos 第五轮完成:', t.length);
