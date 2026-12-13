// qos.html 第四轮：1080P 清晰度 + 边框可见度 + 对齐修复
// 用法: node tools/refactor-qos4.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish4')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-qos-polish4">
/* ============================================================
   ① 字体清晰度：24寸 1080P 优化
   - 基准字号 14 → 15px，小字号全面提级（11px 以下全部 ≥12px）
   - 字重加粗、去中文 letter-spacing、抗锯齿 + 光学对齐
   ============================================================ */
body{
  font-size:15px;line-height:1.6;
  font-family:'Segoe UI','Microsoft YaHei UI','Microsoft YaHei',-apple-system,'PingFang SC',sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;
  text-rendering:optimizeLegibility}
*{letter-spacing:normal}
th,td{font-size:14px}
th{font-size:12.5px;font-weight:700;letter-spacing:.04em}
.card-header h2{font-size:16.5px;font-weight:700;letter-spacing:0;line-height:1.4}
.brand h1{font-size:24px;font-weight:800}
.brand p{font-size:13px}
.count-badge{font-size:12px;font-weight:700;padding:3px 10px}
.device-cell{gap:3px}
.device-cell .name{font-size:15px;font-weight:600}
.device-cell .ip{font-size:12.5px}
.device-cell .offline{font-size:11.5px}
.mac-text{font-size:12.5px;font-weight:500}
.tag{font-size:12px;padding:4px 11px;border-radius:7px;font-weight:700}
.source-badge{font-size:11px;padding:3px 8px;font-weight:700}
.btn{font-size:14px}
.btn-ghost{font-size:13px;padding:7px 12px}
.btn-icon{font-size:15px}
.form-label{font-size:13px;font-weight:600}
.limit-row .label{font-size:13px;font-weight:600;min-width:76px}
.chip{font-size:13px;padding:7px 13px}
.device-chip{font-size:13px;padding:7px 15px;font-weight:600}
.global-toggle .text{font-size:13px}
.global-toggle .hint{font-size:12px}
.weekday-btn{font-size:14px}
.weekday-quick button{font-size:12px}
.weekday-row .label{font-size:12.5px}
.time-range{font-size:13px}
.badge-crossday{font-size:11px}
.weekday-display{font-size:11.5px}
.countdown{font-size:12px}
.schedule-devices{font-size:12px}
.schedule-devices .count{font-weight:700}
.progress-title-wrap h3{font-size:17px}
.progress-title-wrap p{font-size:13px}
.progress-steps li{font-size:13.5px}
.progress-logs{font-size:12.5px;line-height:1.9}
.toast{font-size:14px}
.empty{font-size:14px}
.status-pill{font-size:13px;padding:7px 14px}
.status-pill b{font-weight:700}

/* ============================================================
   ② 边框可见度：整体提亮一档（暗色提亮 / 亮色加深）
   ============================================================ */
:root{--nm-line:#34405c;--nm-border2:#46536f}
body.light{--nm-line:rgba(16,24,48,.14);--nm-border2:rgba(16,24,48,.22)}
.card{border:1px solid var(--nm-line);box-shadow:0 2px 12px rgba(0,0,0,.18),inset 0 1px 0 rgba(255,255,255,.05)}
body.light .card{border:1px solid rgba(16,24,48,.14);box-shadow:0 2px 6px rgba(16,24,48,.05),0 8px 26px rgba(16,24,48,.08)}
body.light td{border-bottom:1px solid rgba(16,24,48,.11)}
th{border-bottom:2px solid var(--nm-line)}
body.light th{border-bottom:2px solid rgba(16,24,48,.16)}
body.light .device-chips{border:1px solid rgba(16,24,48,.14)}
body.light .form-input,body.light .form-select,body.light .input-with-unit{border:1px solid rgba(16,24,48,.20)!important}
body.light .schedule-form{border:1px solid rgba(16,24,48,.13)}
body.light .global-toggle{border:1px solid rgba(16,24,48,.16)}
body.light .weekday-btn{border:1px solid rgba(16,24,48,.16)}
body.light .device-chip{border:1px solid rgba(16,24,48,.16)}
body.light .chip{border:1px solid rgba(16,24,48,.14)}
body.light .btn-ghost{border:1px solid rgba(16,24,48,.18)}
body.light .btn-secondary{border:1px solid rgba(16,24,48,.18)}
body.light .weekday-quick button{border:1px solid rgba(16,24,48,.18)}
body.light .modal{border:1px solid rgba(16,24,48,.12)}
body.light .toast{border:1px solid rgba(16,24,48,.14)}

/* ============================================================
   ③ 对齐修复：网格统一列宽 / 表单基线对齐 / 表格动作列等宽
   ============================================================ */
.schedule-form-grid,.plan-form-grid{
  grid-template-columns:minmax(0,1.4fr) minmax(0,.9fr) minmax(0,.9fr) minmax(0,1fr) minmax(0,1fr) auto;
  align-items:start}
.schedule-form-grid .form-label,.plan-form-grid .form-label{height:auto;margin-bottom:6px;line-height:1.4}
.limit-row{align-items:center}
.limit-row .quick-wrap{align-items:center}
.actions{align-items:center}
.actions .btn{min-height:38px}
.row-actions{justify-content:flex-start}
.row-actions .toggle{vertical-align:middle}
.card-header{margin-bottom:18px;align-items:center}
.card-header h2{display:flex;align-items:center;gap:8px}
header{align-items:center}
.status-bar{align-items:center}
.device-cell{justify-content:flex-start}
.table-actions{display:flex;gap:4px;align-items:center}
@media(min-width:1500px){
  .container>section.card{padding:26px 30px}
  .container{gap:24px}
}

/* ============================================================
   ④ 1080P 屏幕密度适配：1 字号基准微调（24寸 1080P 约 92PPI）
   ============================================================ */
@media(min-width:1200px) and (max-width:1919px){
  body{font-size:15px}
  .card{padding:22px 26px}
}
@media(min-width:1920px){
  body{font-size:15.5px}
}
input[type="number"]{font-weight:600}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('qos 第四轮完成:', t.length);
