// qos.html 第三轮：亮色模式整体重设计（组件精修）
// 用法: node tools/refactor-qos3.js
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('nm-qos-polish3')) { console.log('已执行过'); process.exit(0); }

const CSS = `<style id="nm-qos-polish3">
/* ============================================================
   亮色模式整体重设计：柔和浅底 / 白卡层次 / 柔影 / 深色文字
   （只影响 body.light，暗色完全不变）
   ============================================================ */

/* --- 页面底色：柔和冷灰渐变 + 双色氛围光 --- */
body.light{
  background:
    radial-gradient(ellipse 1100px 620px at 12% -4%, rgba(79,70,229,.09), transparent 58%),
    radial-gradient(ellipse 900px 560px at 92% 106%, rgba(124,58,237,.07), transparent 58%),
    radial-gradient(ellipse 700px 400px at 55% 40%, rgba(2,132,199,.04), transparent 60%),
    linear-gradient(180deg,#f5f7fc 0%,#e9edf6 100%)!important;
  color:#1a2233;
}

/* --- 头部品牌 --- */
body.light .brand h1{
  background:linear-gradient(120deg,#1a2233 0%,#3b3f8f 55%,#6d28d9 100%);
  -webkit-background-clip:text;background-clip:text}
body.light .brand p{color:#667085}

/* --- 状态胶囊：白底 + 主题色文字 --- */
body.light .status-pill{
  background:rgba(255,255,255,.92);
  border:1px solid rgba(16,24,48,.10);
  box-shadow:0 1px 3px rgba(16,24,48,.06);
  color:#47546c}
body.light .status-pill b{color:#101828}
body.light .status-pill .dot.ok{box-shadow:0 0 0 3px rgba(5,150,105,.14)}
body.light .status-pill .dot.err{box-shadow:0 0 0 3px rgba(220,38,38,.12)}

/* --- 卡片：白卡 + 顶部主题色条 + 柔影 --- */
body.light .card{
  background:#ffffff!important;
  border:1px solid rgba(16,24,48,.075);
  box-shadow:0 1px 2px rgba(16,24,48,.04),0 6px 22px rgba(16,24,48,.055)}
body.light .card::before{
  background:linear-gradient(90deg,transparent,rgba(79,70,229,.35) 30%,rgba(124,58,237,.35) 70%,transparent)!important;
  opacity:1!important}
body.light .card:hover{
  transform:translateY(-2px);
  box-shadow:0 2px 4px rgba(16,24,48,.04),0 14px 36px rgba(79,70,229,.13)}
body.light .card-header{border-bottom:1px solid rgba(16,24,48,.07)}
body.light .card-header h2{color:#1a2233}

/* --- 计数徽章 --- */
body.light .count-badge{background:rgba(79,70,229,.10);color:#4f46e5}

/* --- 表格 --- */
body.light th{color:#667085;letter-spacing:.06em}
body.light td{border-bottom:1px solid rgba(16,24,48,.06)}
body.light tbody tr:hover{background:rgba(79,70,229,.045)}
body.light .device-cell .name{color:#101828}
body.light .device-cell .ip{color:#98a2b3}
body.light .mac-text{color:#98a2b3}

/* --- 标签：粉彩底 + 深色字 --- */
body.light .tag.unlimited{background:rgba(16,24,48,.06);color:#47546c}
body.light .tag.limited{background:rgba(5,150,105,.10);color:#047857}
body.light .tag.active{background:rgba(5,150,105,.12);color:#047857}
body.light .tag.pending{background:rgba(79,70,229,.10);color:#4f46e5}
body.light .tag.disabled{background:rgba(16,24,48,.06);color:#98a2b3}
body.light .tag.global{background:rgba(124,58,237,.10);color:#6d28d9}
body.light .tag.game-vip{background:rgba(37,99,235,.10);color:#1d4ed8}
body.light .tag.game-svip{background:linear-gradient(135deg,rgba(217,119,6,.12),rgba(219,39,119,.12));color:#b45309}
body.light .source-badge.manual{background:rgba(124,58,237,.10);color:#6d28d9}
body.light .source-badge.schedule{background:rgba(37,99,235,.10);color:#1d4ed8}
body.light .source-badge.plan{background:rgba(217,119,6,.12);color:#b45309}
body.light .source-badge.gameSession{background:rgba(219,39,119,.10);color:#be185d}
body.light .badge-crossday{background:rgba(217,119,6,.12);color:#b45309}

/* --- 按钮 --- */
body.light .btn-secondary{background:#eef0f6;border-color:rgba(16,24,48,.12);color:#1a2233}
body.light .btn-secondary:hover:not(:disabled){background:#e3e7f2}
body.light .btn-ghost{border-color:rgba(16,24,48,.14);color:#47546c}
body.light .btn-ghost:hover{background:rgba(16,24,48,.045);color:#101828}
body.light .btn-icon{color:#98a2b3}
body.light .btn-icon:hover{background:rgba(16,24,48,.06);color:#101828}
body.light .btn-primary{box-shadow:0 3px 12px rgba(79,70,229,.30)}

/* --- 输入控件 --- */
body.light .form-input,body.light .form-select{
  background:#ffffff;border:1px solid rgba(16,24,48,.14);color:#101828}
body.light .input-with-unit{background:#ffffff;border:1px solid rgba(16,24,48,.14)}
body.light .input-with-unit input{color:#101828}
body.light .input-with-unit .unit{color:#98a2b3}
body.light .form-input:focus,body.light .form-select:focus,
body.light .input-with-unit:focus-within{
  border-color:#4f46e5;box-shadow:0 0 0 3px rgba(79,70,229,.13)!important;
  background:#ffffff}
body.light ::placeholder{color:#98a2b3}

/* --- 快捷 chips / 设备 chips --- */
body.light .chip{background:#f1f3f9;border:1px solid rgba(16,24,48,.12);color:#47546c}
body.light .chip:hover{background:#e8ecf6;color:#101828}
body.light .chip.selected{color:#fff}
body.light .chip-danger{color:#dc2626;border-color:rgba(220,38,38,.30)}
body.light .chip-danger:hover{background:rgba(220,38,38,.08);color:#b91c1c}
body.light .device-chips{background:#f6f8fc;border:1px solid rgba(16,24,48,.08)}
body.light .device-chip{background:#ffffff;border:1px solid rgba(16,24,48,.12);color:#47546c}
body.light .device-chip:hover{border-color:#4f46e5;color:#101828}
body.light .device-chip.active{color:#fff}

/* --- 定时 / 套餐表单 --- */
body.light .schedule-form{background:#f6f8fc;border:1px solid rgba(16,24,48,.08)}
body.light .global-toggle{background:#ffffff;border:1px solid rgba(16,24,48,.12)}
body.light .global-toggle:hover{border-color:#4f46e5}
body.light .global-toggle.on{border-color:rgba(124,58,237,.45);background:rgba(124,58,237,.06)}
body.light .global-toggle.on .text{color:#6d28d9}
body.light .weekday-btn{background:#ffffff;border:1px solid rgba(16,24,48,.12);color:#47546c}
body.light .weekday-btn:hover{background:#eef0f7;border-color:#4f46e5}
body.light .weekday-btn.active{color:#fff}
body.light .weekday-quick button{border-color:rgba(16,24,48,.14);color:#667085}
body.light .weekday-quick button:hover{background:rgba(79,70,229,.07);color:#4f46e5}
body.light .weekday-display .day.on{color:#6d28d9}
body.light .weekday-display .day.off{color:rgba(16,24,48,.20)}
body.light .schedule-name{color:#101828}

/* --- 开关 --- */
body.light .toggle .slider{background:#cbd5e1}
body.light .toggle .slider::before{background:#fff;box-shadow:0 1px 3px rgba(16,24,48,.25)}

/* --- 弹窗 / 进度 / toast --- */
body.light .modal-backdrop{background:rgba(16,24,48,.35)}
body.light .modal{background:#ffffff;border-color:rgba(16,24,48,.08);
  box-shadow:0 24px 64px rgba(16,24,48,.22)}
body.light .modal h3,body.light .progress-title-wrap h3{color:#101828}
body.light .progress-title-wrap p{color:#667085}
body.light .progress-backdrop{background:rgba(238,241,246,.55)}
body.light .progress-modal{background:linear-gradient(180deg,#ffffff 0%,#f6f8fc 100%);
  border-color:rgba(16,24,48,.08);box-shadow:0 24px 64px rgba(16,24,48,.20)}
body.light .progress-steps li{color:#98a2b3}
body.light .progress-steps li.running{color:#101828}
body.light .progress-steps li.done{color:#47546c}
body.light .progress-steps li.error{color:#dc2626}
body.light .progress-logs{background:#f6f8fc;border:1px solid rgba(16,24,48,.08);color:#667085}
body.light .progress-logs .log-line.success{color:#047857}
body.light .progress-logs .log-line.error{color:#dc2626}
body.light .progress-bar-wrap{background:#e3e7f0}
body.light .preset-row input{background:#ffffff;border:1px solid rgba(16,24,48,.14);color:#101828}
body.light .preset-row .remove{background:rgba(220,38,38,.08);border-color:rgba(220,38,38,.25);color:#dc2626}
body.light .preset-row .remove:hover{background:rgba(220,38,38,.15)}
body.light .modal-actions{border-top:1px solid rgba(16,24,48,.08)}
body.light .toast{background:#ffffff;border:1px solid rgba(16,24,48,.10);color:#101828;
  box-shadow:0 10px 36px rgba(16,24,48,.16)}
body.light .toast.success{border-color:rgba(5,150,105,.4);color:#047857}
body.light .toast.error{border-color:rgba(220,38,38,.4);color:#dc2626}
body.light .toast.warn{border-color:rgba(217,119,6,.4);color:#b45309}

/* --- 其它 --- */
body.light .empty{color:#98a2b3}
body.light .time-range .arrow{color:#cbd5e1}
body.light .countdown{color:#98a2b3}
body.light .actions{border-top:1px solid rgba(16,24,48,.08)}

/* --- 主题按钮同步呼吸 --- */
#nmThemeBtn{transition:transform .15s,background .2s,border-color .2s}
#nmThemeBtn:hover{transform:translateY(-1px)}
</style>`;
t = t.replace('</head>', CSS + '\n</head>');
fs.writeFileSync(FILE, t);
console.log('qos 第三轮完成:', t.length);
