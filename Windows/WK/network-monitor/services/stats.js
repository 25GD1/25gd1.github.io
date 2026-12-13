require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const http = require('http');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const { cfg, port: portOf, DATA_DIR } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('stats') || 3001;

/* ============================================================
   路径：流量 CSV 由 dashboard 服务写入 data 目录
   ============================================================ */
const CSV_FILE = path.join(DATA_DIR, '流量数据.csv');
const PLAN_DIRS = [DATA_DIR, path.join(__dirname, '..')];

/* ============================================================
   ★★ 单价（想改价格只改 config.json 里 stats.perGbPrice） ★★
   ============================================================ */
const PER_GB_PRICE = Number(cfg.stats.perGbPrice) || 10;

/* 数据统计起点 */
const START_DATE = cfg.stats.startDate;

/* ============================================================
   人员匹配（把设备名映射到人名）
   ============================================================ */
const PERSON_RULES = cfg.people;

function matchPerson(deviceName) {
  const lower = String(deviceName || '').toLowerCase();
  for (const rule of PERSON_RULES) {
    /* 人名本身也是匹配词：设备名里出现人名（如"赖光霖手机"）即归到该人名下 */
    if (lower.includes(rule.person.toLowerCase())) return rule.person;
    for (const key of rule.devices) {
      if (lower.includes(key.toLowerCase())) return rule.person;
    }
  }
  return null;
}

/* ============================================================
   套餐文件查找
   ============================================================ */
function findPlanFile() {
  const candidates = [];
  for (const dir of PLAN_DIRS) {
    for (const name of ['套餐数据.xlsx', '套餐数据.xls', '套餐数据.csv', '套餐数据.XLSX', '套餐数据.CSV']) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) candidates.push(p);
    }
  }
  if (candidates.length === 0) return null;
  return candidates.find(p => /\.xlsx?$/i.test(p)) || candidates[0];
}

function isRealXlsx(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return buf[0] === 0x50 && buf[1] === 0x4B;
  } catch (e) { return false; }
}

/* 把 "2026-11-18 23:00:00" / "2026/11/18" / "2026年11月" / "2611" 等统一转为 "YYYY-MM" */
function parseMonth(v) {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/(\d{4})[-年\/.](\d{1,2})/);
  if (m) {
    const mo = parseInt(m[2]);
    if (mo >= 1 && mo <= 12) return m[1] + '-' + String(mo).padStart(2, '0');
  }
  m = s.match(/^(\d{2})(\d{2})$/);
  if (m) {
    const y = 2000 + parseInt(m[1]);
    const mo = parseInt(m[2]);
    if (mo >= 1 && mo <= 12) return y + '-' + String(mo).padStart(2, '0');
  }
  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) {
    const mo = parseInt(m[2]);
    if (mo >= 1 && mo <= 12) return m[1] + '-' + String(mo).padStart(2, '0');
  }
  return null;
}

/* ============================================================
   ★ 修复后的套餐解析
   ------------------------------------------------------------
   结构：{ '人名': { fee: 14.9, month: '2026-11' | null, expire: '2026-12' | null } }
   - month  存在 → 只在指定月份生效
   - expire 存在 → 在到期月之前（含）都有效
   - 都为 null   → 全期通用
   ============================================================ */
function parsePlanSheet(rows, sourceLabel) {
  const plans = {};
  if (!rows || rows.length < 2) return plans;

  const header = rows[0].map(h => String(h || '').trim());
  console.log('════════════ [套餐文件] ════════════');
  console.log('  来源:', sourceLabel);
  console.log('  表头:', header.map((h, i) => '[' + i + ']' + (h || '(空)')).join('  '));

  function findCol(keywords) {
    for (let i = 0; i < header.length; i++) {
      const h = header[i].toLowerCase();
      for (const kw of keywords) {
        if (h.includes(kw.toLowerCase())) return i;
      }
    }
    return -1;
  }

  const colPerson = findCol(['姓名', '人名', '人员', 'person', 'name', '名字', '用户', '名称']);
  const colFee    = findCol(['套餐费', '月租', '月费', '费用', '套餐', 'fee', 'cost', 'price', '价格', '费']);

  // ★ 先识别"到期时间"列（优先级高）
  const colExpire = findCol(['到期', '失效', '截止', '过期', 'expire', 'end', 'valid']);

  // ★ 再找"明确的月份列"（月份 / 生效月 / 统计月），跳过已识别为到期的列
  let colMonth = -1;
  for (let i = 0; i < header.length; i++) {
    if (i === colExpire) continue;
    const h = header[i].toLowerCase();
    if (h === '月份' || h === 'month' ||
        (h.includes('生效') && !h.includes('失效')) ||
        h.includes('统计月')) {
      colMonth = i;
      break;
    }
  }

  // ★ 只有"到期"和"月份"都没识别到时，才把"日期/时间"当作到期时间
  let colDate = -1;
  if (colExpire < 0 && colMonth < 0) {
    colDate = findCol(['日期', '时间', 'date', 'time']);
  }
  const expireCol = colExpire >= 0 ? colExpire : colDate;

  console.log('  识别列:');
  console.log('    姓名 →', colPerson >= 0 ? ('[' + header[colPerson] + ']') : '❌');
  console.log('    套餐费 →', colFee >= 0 ? ('[' + header[colFee] + ']') : '❌');
  console.log('    到期 →', expireCol >= 0 ? ('[' + header[expireCol] + ']' + (colExpire < 0 ? '(推测)' : '')) : '无');
  console.log('    月份 →', colMonth >= 0 ? ('[' + header[colMonth] + ']') : '无');

  if (colPerson < 0 || colFee < 0) {
    console.error('  ❌ 无法识别姓名或套餐费列');
    return plans;
  }

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) continue;

    const name = String(r[colPerson] || '').trim();
    const feeRaw = String(r[colFee] || '').trim().replace(/[^\d.\-]/g, '');
    const fee = parseFloat(feeRaw);
    if (!name || isNaN(fee) || name === header[colPerson]) continue;

    let month = null, expire = null;
    if (colMonth >= 0 && r[colMonth]) month = parseMonth(r[colMonth]);
    if (expireCol >= 0 && r[expireCol]) expire = parseMonth(r[expireCol]);

    plans[name] = { fee: +fee.toFixed(2), month, expire };
  }

  console.log('  解析结果:');
  Object.keys(plans).forEach(n => {
    const e = plans[n];
    const parts = [n + '=' + e.fee.toFixed(2) + '元'];
    if (e.month)  parts.push('月份:' + e.month);
    if (e.expire) parts.push('到期:' + e.expire);
    console.log('    ' + parts.join('  '));
  });
  console.log('════════════════════════════════════');
  return plans;
}

function readPlanFile() {
  const filePath = findPlanFile();
  if (!filePath) {
    console.warn('[Plans] ❌ 未找到套餐文件');
    return {};
  }
  console.log('[Plans] 找到套餐文件:', filePath);
  const realXlsx = isRealXlsx(filePath);

  try {
    if (realXlsx) {
      const wb = XLSX.readFile(filePath, { raw: true });
      const sheetName = wb.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: '' });
      return parsePlanSheet(rows, filePath + ' :: ' + sheetName);
    } else {
      const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      const rows = [];
      for (const line of lines) {
        const cells = [];
        let cur = '', inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inQ) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') inQ = false;
            else cur += ch;
          } else {
            if (ch === '"') inQ = true;
            else if (ch === ',') { cells.push(cur); cur = ''; }
            else cur += ch;
          }
        }
        cells.push(cur);
        rows.push(cells);
      }
      return parsePlanSheet(rows, filePath);
    }
  } catch (e) {
    console.error('[Plans] 读取失败:', e.message);
    return {};
  }
}

let PLAN_DATA = readPlanFile();

/* ============================================================
   ★ 修复后的套餐查询
   ------------------------------------------------------------
   1) 指定了 month：仅当 ym === month 时有效
   2) 指定了 expire：仅当 ym <= expire 时有效（到期当月仍算有效）
   3) 都没指定：全期通用
   ============================================================ */
function getPlanFee(ym, person) {
  const entry = PLAN_DATA[person];
  if (!entry) return null;
  if (entry.month) {
    return entry.month === ym ? entry.fee : null;
  }
  if (entry.expire) {
    return ym <= entry.expire ? entry.fee : null;
  }
  return entry.fee;
}

/* ============================================================
   流量 CSV
   ============================================================ */
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readCsvRows() {
  if (!fs.existsSync(CSV_FILE)) return [];
  let text;
  try { text = fs.readFileSync(CSV_FILE, 'utf8'); } catch (e) { return []; }
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length <= 1) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    if (cells.length < 5) continue;
    const date = cells[0].trim();
    if (!date) continue;
    if (date < START_DATE) continue;
    rows.push({
      date,
      name: cells[1].trim(),
      up: parseFloat(cells[2]) || 0,
      down: parseFloat(cells[3]) || 0,
      total: parseFloat(cells[4]) || 0,
    });
  }
  return rows;
}

function getAvailableMonths() {
  const rows = readCsvRows();
  const set = new Set();
  rows.forEach(r => { if (r.date.length >= 7) set.add(r.date.slice(0, 7)); });
  return Array.from(set).sort();
}

function getMonthlyStats(year, month) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const rows = readCsvRows();

  const personMap = new Map();
  const dailyMap = new Map();
  const uniqueDevices = new Set();
  let totalUp = 0, totalDown = 0;

  rows.forEach(r => {
    if (!r.date.startsWith(ym)) return;
    if (r.name === '【全天合计】') return;

    totalUp += r.up;
    totalDown += r.down;
    uniqueDevices.add(r.name);

    const matched = matchPerson(r.name);
    const personKey = matched || r.name;

    if (!personMap.has(personKey)) {
      personMap.set(personKey, {
        person: personKey, isMatched: !!matched,
        up: 0, down: 0, total: 0, devices: new Map()
      });
    }
    const p = personMap.get(personKey);
    p.up += r.up; p.down += r.down; p.total += r.total;

    if (!p.devices.has(r.name)) {
      p.devices.set(r.name, { name: r.name, up: 0, down: 0, total: 0 });
    }
    const dev = p.devices.get(r.name);
    dev.up += r.up; dev.down += r.down; dev.total += r.total;

    if (!dailyMap.has(r.date)) {
      dailyMap.set(r.date, { date: r.date, up: 0, down: 0, total: 0 });
    }
    const day = dailyMap.get(r.date);
    day.up += r.up; day.down += r.down; day.total += r.total;
  });

  const persons = Array.from(personMap.values())
    .map(p => {
      const planFeeRaw = getPlanFee(ym, p.person);
      const hasPlan = planFeeRaw !== null;
      const planFee = hasPlan ? planFeeRaw : 0;
      const trafficFee = +(p.total * PER_GB_PRICE).toFixed(2);
      // 0 元套餐也算有效套餐（me 就是 0 元，节省额等于全部流量费）
      const saved = hasPlan ? +(trafficFee - planFee).toFixed(2) : 0;

      return {
        person: p.person, isMatched: p.isMatched,
        up: +p.up.toFixed(2), down: +p.down.toFixed(2), total: +p.total.toFixed(2),
        deviceCount: p.devices.size,
        planFee: +planFee.toFixed(2),
        trafficFee: trafficFee,
        saved: saved,
        hasPlan: hasPlan,
        devices: Array.from(p.devices.values())
          .map(d => ({
            name: d.name,
            up: +d.up.toFixed(2), down: +d.down.toFixed(2), total: +d.total.toFixed(2)
          }))
          .sort((a, b) => b.total - a.total)
      };
    })
    .sort((a, b) => b.total - a.total);

  const days = Array.from(dailyMap.values())
    .map(d => ({ date: d.date, up: +d.up.toFixed(2), down: +d.down.toFixed(2), total: +d.total.toFixed(2) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const dayCount = days.length;
  const avgPerDay = dayCount > 0 ? +((totalUp + totalDown) / dayCount).toFixed(2) : 0;

  return {
    year, month,
    startDate: START_DATE,
    perGBPrice: PER_GB_PRICE,
    totalUp: +totalUp.toFixed(2),
    totalDown: +totalDown.toFixed(2),
    totalAll: +(totalUp + totalDown).toFixed(2),
    personCount: persons.length,
    deviceCount: uniqueDevices.size,
    dayCount, avgPerDay, persons, days,
  };
}

/* ============================================================
   SSE + 文件监听
   ============================================================ */
const sseClients = new Set();

function broadcastReload() {
  sseClients.forEach(res => {
    try { res.write('data: reload\n\n'); }
    catch (e) { sseClients.delete(res); }
  });
}

let watchTimer = null;
try {
  fs.watch(CSV_FILE, { persistent: true }, (eventType) => {
    if (watchTimer) return;
    watchTimer = setTimeout(() => {
      watchTimer = null;
      console.log('[Watch] 流量数据变化 → 通知前端');
      broadcastReload();
    }, 500);
  });
  console.log('[Watch] 已监听文件:', CSV_FILE);
} catch (e) {
  console.warn('[Watch] 文件监听失败:', e.message);
}

/* ============================================================
   HTTP 服务
   ============================================================ */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/months') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      months: getAvailableMonths(),
      startDate: START_DATE,
      perGBPrice: PER_GB_PRICE
    }));
    return;
  }
  if (url.pathname === '/api/stats') {
    const y = parseInt(url.searchParams.get('year')) || new Date().getFullYear();
    const m = parseInt(url.searchParams.get('month')) || (new Date().getMonth() + 1);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(getMonthlyStats(y, m)));
    return;
  }
  if (url.pathname === '/api/reload-plans') {
    PLAN_DATA = readPlanFile();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, plans: PLAN_DATA }));
    return;
  }
  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const hb = setInterval(() => {
      try { res.write(': ping\n\n'); } catch (e) {}
    }, 30000);
    req.on('close', () => {
      clearInterval(hb);
      sseClients.delete(res);
    });
    return;
  }

  /* 全站统一主题（跨页面同步） */
  if (url.pathname === '/api/theme' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ theme: U.getTheme() }));
    return;
  }
  if (url.pathname === '/api/theme' && req.method === 'POST') {
    let b = '';
    req.on('data', c => b += c);
    req.on('end', () => { try { const j = JSON.parse(b || '{}'); if (j.theme) U.setTheme(j.theme); } catch (e) {} });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, theme: U.getTheme() }));
    return;
  }

  fs.readFile(path.join(__dirname, '..', 'public', 'stats.html'), (err, data) => {
    if (err) { res.writeHead(500); return res.end('public/stats.html not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error('端口 ' + PORT + ' 已被占用，退出（hub 会自动重试）'); process.exit(1); }
  throw err;
});
server.listen(PORT, () => {
  console.log('');
  console.log('════════════════════════════════════════════');
  console.log('  流量分布: http://localhost:' + PORT);
  console.log('  单价: ' + PER_GB_PRICE + ' 元 / GB');
  console.log('  数据起点: ' + START_DATE);
  console.log('  流量 CSV: ' + CSV_FILE);
  if (!fs.existsSync(CSV_FILE)) {
    console.warn('  ⚠ 流量 CSV 不存在！');
  } else {
    console.log('  流量 CSV 行数: ' + readCsvRows().length);
    console.log('  可用月份: ' + (getAvailableMonths().join(', ') || '(无)'));
  }
  console.log('  套餐数据已加载:', Object.keys(PLAN_DATA).length > 0 ? '✅' : '❌');
  console.log('════════════════════════════════════════════');
  console.log('');
});