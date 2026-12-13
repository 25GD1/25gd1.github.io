// 全站 1080P 显示优化：字体栈 / 抗锯齿 / 字号提级 / 边框可见度
// 用法: node tools/refactor-hd.js
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', 'public');

/* 公共块：字体栈 + 抗锯齿 + 光学对齐 */
const FONT = `
/* ============ 1080P 高清显示优化（全站统一） ============ */
body{
  font-family:'Segoe UI','Microsoft YaHei UI','Microsoft YaHei',-apple-system,'PingFang SC','Hiragino Sans GB',sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;
  text-rendering:optimizeLegibility}
`;

/* 各页定制（只追加不覆盖，幂等） */
const FILES = {
  'stats.html': { mark: 'nm-hd-stats', css: FONT + `
body{font-size:15px}
.page-title{font-size:21px;font-weight:800;letter-spacing:1.5px}
.month-display{font-size:17px}
.sum-value{letter-spacing:-.2px}
.page-notice{font-size:13px}
.rank-name,.device-item-name{font-weight:600}
:root{--panel-border:rgba(255,255,255,.13);--card-border:rgba(255,255,255,.13);--bar-track:rgba(255,255,255,.12)}
body.light{--panel-border:rgba(20,30,60,.14);--card-border:rgba(20,30,60,.14);--bar-track:rgba(20,30,60,.13);--separator:rgba(20,30,60,.09)}
.rank-item,.device-item{border-color:var(--panel-border)}
.nav-btn,.theme-btn{border:1px solid var(--panel-border)}
` },
  'admin.html': { mark: 'nm-hd-admin', css: FONT + `
body{font-size:14.5px}
button,.action-btn,.chip,.pill{font-weight:600}
th{font-weight:700}
td,th{font-size:13.5px}
:root,[data-theme="dark"]{--border:rgba(255,255,255,.10);--border-strong:rgba(255,255,255,.18)}
[data-theme="light"]{--border:rgba(10,15,30,.13);--border-strong:rgba(10,15,30,.22)}
table,th,td{border-color:var(--border)}
.card,.panel,.modal,.device-row{border-color:var(--border)}
input,select,textarea{border-color:var(--border-strong)}
` },
  'usage.html': { mark: 'nm-hd-usage', css: FONT + `
body{font-size:14.5px}
:root{--border:rgba(255,255,255,.10);--border-strong:rgba(255,255,255,.19)}
body.light{--border:rgba(16,24,48,.13);--border-strong:rgba(16,24,48,.22)}
h1{font-weight:800;letter-spacing:.5px}
.header .brand p,.control-label,.legend-item,.tt-row{font-size:13px}
.stats .stat .value{font-weight:800;font-variant-numeric:tabular-nums}
button,.select-wrap select,.date-nav button,.date-nav input,.quick-btns button{font-weight:600}
` },
  'hub.html': { mark: 'nm-hd-hub', css: FONT + `
:root{--line:rgba(255,255,255,.13);--line2:rgba(255,255,255,.22)}
body.light{--line:rgba(16,24,48,.14);--line2:rgba(16,24,48,.26)}
h1{letter-spacing:.5px}
.m,.chip,.foot-card,.k{font-size:12.5px}
.badge{font-weight:700}
.stat .v{font-weight:800;font-variant-numeric:tabular-nums}
` },
  'dashboard.html': { mark: 'nm-hd-dashboard', css: FONT + `
/* 大屏以显示效果为主，只做渲染质量与边框微调 */
.device-mac,.device-ip,.live-badge,.clock{font-variant-numeric:tabular-nums}
body:not(.light) .panel{border:1px solid rgba(255,255,255,.13)}
body.light .panel{border:1px solid rgba(20,30,60,.12)}
` },
  'unicom.html': { mark: 'nm-hd-unicom', css: FONT + `
body{font-size:15px}
h1,h2,h3{font-weight:800}
th{font-weight:700}
` },
};

for (const [name, { mark, css }] of Object.entries(FILES)) {
  const FILE = path.join(PUB, name);
  if (!fs.existsSync(FILE)) { console.log('跳过(不存在)', name); continue; }
  let t = fs.readFileSync(FILE, 'utf8');
  if (t.includes(mark)) { console.log('跳过(已处理)', name); continue; }
  const style = '<style id="' + mark + '">' + css + '</style>';
  if (t.includes('</head>')) t = t.replace('</head>', style + '\n</head>');
  else t = t.replace('</body>', style + '\n</body>');
  fs.writeFileSync(FILE, t);
  console.log('完成', name, t.length);
}
