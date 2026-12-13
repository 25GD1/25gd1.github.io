// qos.html 单位切换 Mbps → MB/s（存储层 KB/s 不变，路由器 1024 进制）
// 换算校验：路由器 1 KB/s = 1/1024 MB/s ⇔ 1 Mbps = 128 KB/s = 0.125 MB/s ⇔ 8 Mbps = 1 MB/s（整除无误差）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'qos.html');
let t = fs.readFileSync(FILE, 'utf8');
const before = t.length;
let n = 0;
function rep(from, to, count) {
  const parts = t.split(from);
  if (parts.length === 1) { console.log('未命中:', from.slice(0, 60)); return; }
  n += parts.length - 1;
  t = parts.join(to);
}

/* 1. 换算函数重定义：入参/返回值改为 MB/s（KB/s ÷ 1024） */
rep('function kbpsToMbps(k) { return k ? k / KBPS_PER_MBPS : 0; }',
    'function kbpsToMbps(k) { return k ? k / 1024 : 0; }  // KB/s（路由器 1024 进制）→ MB/s');
rep('function mbpsToKbps(m) { return Math.round(Number(m || 0) * KBPS_PER_MBPS); }',
    'function mbpsToKbps(m) { return Math.round(Number(m || 0) * 1024); }  // MB/s → KB/s');

/* 2. 显示后缀 Mbps → MB/s */
rep('} Mbps</span>', '} MB/s</span>');
rep('} Mbps · ', '} MB/s · ');
rep(' Mbps · ${s.name}', ' MB/s · ${s.name}');
rep('↑${downMbps || 0} Mbps · ↑${upMbps || 0} Mbps', '↑${downMbps || 0} MB/s · ↑${upMbps || 0} MB/s');
rep('↓${downMbps} ↑${upMbps} Mbps', '↓${downMbps} ↑${upMbps} MB/s');
rep(' Mbps`, \'dim\'', ' MB/s`, \'dim\'');
rep('<span class="tag limited">↓${g.down} / ↑${g.up} Mbps</span>',
    '<span class="tag limited">↓${fmtMbps(g.down / 8)} / ↑${fmtMbps(g.up / 8)} MB/s</span>');
rep('.tag limited">↓${dd.downLimit}', '.tag limited">↓${dd.downLimit}');

/* 3. HTML 单位标签 */
rep('<span class="unit">Mbps</span>', '<span class="unit">MB/s</span>');
rep('(Mbps)', '(MB/s)');

/* 4. 表单网格 6 列 → 3×2（挤在一起修复） */
rep('.schedule-form-grid{display:grid;grid-template-columns:1.4fr .8fr .8fr 1fr 1fr auto;gap:12px;align-items:end;margin-top:16px}',
    '.schedule-form-grid{display:grid;grid-template-columns:repeat(3,minmax(150px,1fr));gap:14px;align-items:end;margin-top:16px}');
rep('.plan-form-grid{display:grid;grid-template-columns:1.4fr .8fr .8fr 1fr 1fr auto;gap:12px;align-items:end;margin-top:16px}',
    '.plan-form-grid{display:grid;grid-template-columns:repeat(3,minmax(150px,1fr));gap:14px;align-items:end;margin-top:16px}');
/* 按钮占满并与输入框底对齐 */
rep('.schedule-form-grid .input-with-unit input,.plan-form-grid .input-with-unit input{width:80px}',
    '.schedule-form-grid .btn,.plan-form-grid .btn{width:100%;align-self:end;min-height:40px}');
fs.writeFileSync(FILE, t);
console.log('完成：替换', n, '处，长度', before, '→', t.length);
