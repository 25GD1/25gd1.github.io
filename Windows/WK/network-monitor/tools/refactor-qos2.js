// qos.html 第二轮：剩余硬编码颜色全部变量化（亮色适配）
// 用法: node tools/refactor-qos2.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish2')) { console.log('已执行过'); process.exit(0); }

const MAP = [
  ['rgba(26,34,52,.9)', 'var(--nm-card)'],
  ['rgba(26,34,52,.7)', 'var(--nm-card2)'],
  ['rgba(26,34,52,.8)', 'var(--nm-pill)'],
  ['#0f1724', 'var(--nm-input)'],
  ['#374151', 'var(--nm-border2)'],
  ['#1f2940', 'var(--nm-chip)'],
  ['#1a2234', 'var(--nm-modal)'],
  ['rgba(15,23,36,.5)', 'var(--nm-subform)'],
  ['#f3f4f6', 'var(--nm-name)'],
  ['#6ee7b7', 'var(--nm-ok-text)'],
  ['#a5b4fc', 'var(--nm-accent-text)'],
  ['#c4b5fd', 'var(--nm-purple-text)'],
  ['#93c5fd', 'var(--nm-blue-text)'],
  ['#fcd34d', 'var(--nm-gold-text)'],
  ['#f9a8d4', 'var(--nm-pink-text)'],
  ['#fca5a5', 'var(--nm-err-text)'],
  ['#fecaca', 'var(--nm-err-text)'],
  ['rgba(255,255,255,.03)', 'var(--nm-hover)'],
  ['rgba(255,255,255,.05)', 'var(--nm-hover)'],
  ['#475569', 'var(--nm-slider)'],
  ['#cbd5e1', 'var(--nm-knob)'],
  ['rgba(0,0,0,.7)', 'var(--nm-backdrop)'],
  ['rgba(10,15,26,.55)', 'var(--nm-backdrop)'],
  ['#1e293b', 'var(--nm-line)'],
  ['#64748b', 'var(--nm-muted)'],
];
for (const [lit, v] of MAP) {
  t = t.split(lit).join(v);
  const up = lit.toUpperCase();
  if (up !== lit) t = t.split(up).join(v);
}

/* 追加第二轮变量定义 + 组件精修 */
const CSS = `<style id="nm-qos-polish2">
/* ============ 组件级变量（暗色 / 亮色） ============ */
:root{
  --nm-card:rgba(26,34,52,.9); --nm-card2:rgba(26,34,52,.7); --nm-pill:rgba(26,34,52,.8);
  --nm-input:#0f1724; --nm-border2:#374151; --nm-chip:#1f2940; --nm-modal:#1a2234;
  --nm-subform:rgba(15,23,36,.5); --nm-name:#f3f4f6;
  --nm-ok-text:#6ee7b7; --nm-accent-text:#a5b4fc; --nm-purple-text:#c4b5fd;
  --nm-blue-text:#93c5fd; --nm-gold-text:#fcd34d; --nm-pink-text:#f9a8d4; --nm-err-text:#fca5a5;
  --nm-hover:rgba(255,255,255,.04); --nm-slider:#475569; --nm-knob:#cbd5e1;
  --nm-backdrop:rgba(2,6,16,.72);
}
body.light{
  --nm-card:#ffffff; --nm-card2:rgba(255,255,255,.86); --nm-pill:rgba(255,255,255,.88);
  --nm-input:#f4f6fb; --nm-border2:rgba(16,24,48,.16); --nm-chip:#eef0f7; --nm-modal:#ffffff;
  --nm-subform:#f6f8fc; --nm-name:#101828;
  --nm-ok-text:#047857; --nm-accent-text:#4f46e5; --nm-purple-text:#6d28d9;
  --nm-blue-text:#1d4ed8; --nm-gold-text:#b45309; --nm-pink-text:#be185d; --nm-err-text:#dc2626;
  --nm-hover:rgba(16,24,48,.05); --nm-slider:#cbd5e1; --nm-knob:#ffffff;
  --nm-backdrop:rgba(16,24,48,.38);
}
/* 卡片与弹窗阴影：亮色用柔和投影 */
.card{box-shadow:0 2px 10px rgba(0,0,0,.12)}
body.light .card{box-shadow:0 4px 18px rgba(16,24,48,.07)}
.modal,.progress-modal,.toast{box-shadow:0 20px 60px rgba(0,0,0,.5)}
body.light .modal,body.light .progress-modal{box-shadow:0 24px 64px rgba(16,24,48,.22)}
body.light .toast{box-shadow:0 10px 36px rgba(16,24,48,.16)}
/* 输入框：亮色下白底描边 */
body.light .form-input,body.light .form-select,body.light .input-with-unit,
body.light .preset-row input{background:var(--nm-input)!important;border-color:var(--nm-border2)!important;color:var(--nm-ink)!important}
/* 渐变文字在亮色下加深 */
body.light .brand h1{background:linear-gradient(135deg,var(--nm-ink) 0%,var(--nm-accent) 100%);-webkit-background-clip:text;background-clip:text}
/* 主按钮阴影柔和 */
body.light .btn-primary,body.light .chip.selected,body.light .device-chip.active,body.light .weekday-btn.active{
  box-shadow:0 3px 10px rgba(79,70,229,.28)}
/* 进度弹窗亮色底 */
body.light .progress-modal{background:linear-gradient(180deg,#ffffff 0%,#f6f8fc 100%)}
body.light .progress-logs{background:#f6f8fc;border-color:var(--nm-line)}
/* toggle 滑块亮色 */
body.light .toggle .slider{background:var(--nm-border2)}
/* 表头小字亮色 */
body.light th{color:var(--nm-muted)}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');

fs.writeFileSync(FILE, t);
console.log('qos 第二轮完成:', t.length);
