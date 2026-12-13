require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const ping = require('ping');
const XLSX = require('xlsx');

const { cfg, port: portOf, DATA_DIR, ensureDataDir } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('dashboard') || 3000;
const QOS_PORT = portOf('qos') || 3004;
const PERSON_RULES = cfg.people;
const GAME_PIN = String(cfg.gamePin || '').trim();
const GAME_EXCLUDED_PEOPLE = cfg.game.excludedPeople;
const GAME_TYPES = cfg.game.types;
const GAME_RULES = cfg.game.rules;
const UPLOAD_MBPS = cfg.bandwidth.uploadMbps;
const DOWNLOAD_MBPS = cfg.bandwidth.downloadMbps;

/* ============================================================
   会员 / 套餐
   ============================================================ */

const _PERSON_KEYWORDS = (function () {
  const list = [];
  for (const rule of PERSON_RULES) {
    list.push({ key: rule.person, person: rule.person });
    for (const dev of (rule.devices || [])) list.push({ key: dev, person: rule.person });
  }
  list.sort((a, b) => b.key.length - a.key.length);
  return list;
})();

function dopMatchPerson(hostname) {
  const lower = String(hostname || '').toLowerCase().trim();
  if (!lower) return null;
  for (const item of _PERSON_KEYWORDS) {
    const k = String(item.key).toLowerCase().trim();
    if (k.length < 2) continue;
    if (lower.includes(k)) return item.person;
  }
  return null;
}

function dopFindPlanFile() {
  const p = U.cfgPath(cfg.planFile);
  if (fs.existsSync(p)) return p;
  return null;
}

function dopLoadPlans() {
  const filePath = dopFindPlanFile();
  if (!filePath) {
    console.warn('[Plans] 未找到套餐文件，检查路径:', U.cfgPath(cfg.planFile));
    return null;
  }
  try {
    const wb = XLSX.readFile(filePath, { cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    if (rows.length < 2) return null;
    const header = rows[0].map(h => String(h || '').trim());
    const findCol = (kws) => {
      for (let i = 0; i < header.length; i++) {
        for (const kw of kws) if (header[i].toLowerCase().includes(kw.toLowerCase())) return i;
      }
      return -1;
    };
    const colName  = findCol(['姓名', '人名', '人员', '名称', 'name', 'person']);
    const colLevel = findCol(['等级', 'level', 'vip', '会员']);
    const colFee   = findCol(['套餐费', '费用', '月租', 'fee', 'price', '价格']);
    const colExp   = findCol(['到期', '截止', '过期', 'expire', 'end']);
    if (colName < 0) return null;
    const parseTs = (v) => {
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'number' && v > 1e12) return v;
      const m = String(v).trim().match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[\sT]+(\d{1,2})(?::(\d{1,2}))?)?/);
      if (!m) return null;
      return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime();
    };
    const plans = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const name = String(r[colName] || '').trim();
      if (!name || name === header[colName]) continue;
      const fee = colFee >= 0 ? (parseFloat(String(r[colFee] || '').replace(/[^\d.\-]/g, '')) || 0) : 0;
      let level = 'normal';
      if (colLevel >= 0) {
        const lv = String(r[colLevel] || '').trim().toUpperCase();
        if (lv.includes('SVIP')) level = 'svip';
        else if (lv.includes('VIP')) level = 'vip';
      } else {
        if (fee >= 30) level = 'svip';
        else if (fee >= 15) level = 'vip';
      }
      const ts = colExp >= 0 ? parseTs(r[colExp]) : null;
      /* 到期日在 20 年以上（如 2099）视为长期有效，不显示到期时间 */
      const forever = ts !== null && ts > Date.now() + 20 * 365 * 86400000;
      plans[name] = {
        level,
        fee,
        expireStr: (ts && !forever)
          ? new Date(ts).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : '',
        forever,
        valid: ts === null ? true : Date.now() < ts,
      };
    }
    return plans;
  } catch (e) {
    /* 读失败（如 Excel 正在保存 / 文件被占用）→ 返回 null，调用方沿用上一次成功数据，徽章不会闪没 */
    console.warn('[Plans] 读取失败（沿用上次数据）:', e.message);
    return null;
  }
}

let PLANS = dopLoadPlans() || {};

/* 套餐数据每 5 秒从 Excel 重新读取（读失败时保留上一次成功数据，避免徽章闪没） */
const PLAN_RELOAD_MS = 5000;
setInterval(() => {
  const next = dopLoadPlans();
  if (!next) return;
  let changed = Object.keys(next).length !== Object.keys(PLANS).length;
  if (!changed) {
    for (const n of Object.keys(next)) {
      const a = PLANS[n] || {};
      const b = next[n];
      if (a.level !== b.level || a.valid !== b.valid || a.fee !== b.fee || a.expireStr !== b.expireStr) { changed = true; break; }
    }
  }
  PLANS = next;
  if (changed) console.log('[Plans] 已刷新', Object.keys(PLANS).length, '条（每 ' + (PLAN_RELOAD_MS / 1000) + ' 秒检查）');
}, PLAN_RELOAD_MS);

/* 会员徽章文案：可在 config.json 的 memberPerks 覆盖 */
const MEMBER_PERKS = Object.assign({
  svip: { label: 'SVIP', tag: '尊享会员', perks: '尊享游戏加速 · 线路优先 · 专属通道' },
  vip:  { label: 'VIP',  tag: '高级会员', perks: '会员游戏加速 · 标准优先级' },
  normal: null,
}, cfg.memberPerks || {});

function dopMemberFor(hostname) {
  const person = dopMatchPerson(hostname);
  if (!person) return null;
  const plan = PLANS[person];
  if (!plan) return null;
  const perk = MEMBER_PERKS[plan.level] || null;
  if (!perk) return null;
  return {
    person,
    level: plan.level,
    label: perk.label,
    tag: perk.tag,
    perks: perk.perks,
    expireStr: plan.expireStr || '',
    valid: plan.valid !== false,
  };
}

/* ============================================================
   延迟探测
   ============================================================ */
const LATENCY_TARGETS = cfg.latencyTargets;
const INTERVAL = 500;
const LOSS_WINDOW = 30;
const PING_TIMEOUT = 1;
ensureDataDir();
const STATS_FILE = path.join(DATA_DIR, 'today-stats.json');
const CSV_FILE = path.join(DATA_DIR, '流量数据.csv');
const CSV_MIN_GB = 0.01;
const CSV_INTERVAL = 120 * 1000;
let lastCsvContent = null;

/* ============ 网关自动检测（换同型号路由器无需改配置） ============
   config 里 router.gateway = "auto" 时生效：
   route print 解析默认路由；若有 VPN 虚拟网卡抢默认路由，
   优先取与 192.168.* 本机接口同网段的那个 */
let gwCache = { v: null, at: 0 };
function currentGateway() {
  const conf = String((cfg.router && cfg.router.gateway) || 'auto');
  if (conf && conf !== 'auto') return conf;
  if (gwCache.v && Date.now() - gwCache.at < 300000) return gwCache.v;
  const os = require('os');
  const localIPs = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const it of list || []) if (it.family === 'IPv4' && !it.internal) localIPs.push(it.address);
  let first = null;
  try {
    const out = require('child_process').execSync('route print -4', { timeout: 5000, encoding: 'utf8', windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/);
      if (!m || m[1] === '0.0.0.0') continue;
      if (!first) first = m[1];
      /* 接口 IP 与网关同网段，且本机存在 192.168.* 地址 → 认定是真实局域网网关 */
      const sameSeg = localIPs.find(ip =>
        ip.startsWith('192.168.') &&
        ip.split('.').slice(0, 3).join('.') === m[2].split('.').slice(0, 3).join('.'));
      if (sameSeg) { first = m[1]; break; }
    }
  } catch (e) {}
  if (first) { gwCache = { v: first, at: Date.now() }; console.log('[网关] 自动检测: ' + first); }
  return first || '192.168.0.1';
}

function classifyLatency(ms) {
  if (ms == null) return 'offline';
  if (ms < 60) return 'green';
  if (ms < 100) return 'yellow';
  if (ms < 150) return 'orange';
  return 'red';
}

const lossHistory = new Map();
LATENCY_TARGETS.forEach(t => lossHistory.set(t.id, []));

function updateLoss(id, alive) {
  const win = lossHistory.get(id);
  win.push(alive ? 0 : 1);
  if (win.length > LOSS_WINDOW) win.shift();
  const lost = win.reduce((a, b) => a + b, 0);
  return { lossCount: lost, lossRate: win.length ? (lost / win.length) * 100 : 0, lossWindowSize: win.length };
}

function probeLatencyOne(t) {
  return ping.promise.probe(t.host, { timeout: PING_TIMEOUT, min_reply: 1 })
    .then(res => {
      const loss = updateLoss(t.id, res.alive);
      if (!res.alive) return Object.assign({}, t, { latency: null, level: 'offline' }, loss);
      const nums = String(res.time).match(/[\d.]+/);
      const latency = nums ? parseFloat(nums[0]) : 0;
      return Object.assign({}, t, { latency, level: classifyLatency(latency) }, loss);
    })
    .catch(() => Object.assign({}, t, { latency: null, level: 'offline' }, updateLoss(t.id, false)));
}

async function probeLatencyAll() {
  const gw = currentGateway();
  const targets = LATENCY_TARGETS.map(t => t.host === 'auto' ? Object.assign({}, t, { host: gw }) : t);
  const results = await Promise.all(targets.map(probeLatencyOne));
  return { type: 'latency', timestamp: Date.now(), results };
}

/* 今日流量 */
const today = () => U.localDate();
let state = { date: today(), devices: {}, wan: { upBytes: 0, downBytes: 0 }, lastTs: Date.now() };

try {
  if (fs.existsSync(STATS_FILE)) {
    const saved = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    if (saved && saved.date === today()) state = saved;
  }
} catch (e) {}

let saveTimer = null;
let lastStatsJson = null;
function flushStats() {
  const json = JSON.stringify(state, null, 2);
  if (json === lastStatsJson) return; /* 内容没变不写盘 */
  lastStatsJson = json;
  try { U.writeFileAtomic(STATS_FILE, json); } catch (e) {}
}
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushStats();
  }, 30000); /* 30 秒聚合落盘：停机/换天时会强制刷盘，数据最多丢 30 秒内的增量 */
}
function checkDateReset() {
  const d = today();
  if (state.date !== d) {
    state.date = d; state.devices = {};
    state.wan = { upBytes: 0, downBytes: 0 };
    state.lastTs = Date.now(); scheduleSave();
  }
}

/* ============================================================
   ★ CSV 导出（按天聚合，每分钟自动写入）
   ============================================================ */
function bytesToGB(b) {
  return Math.round((b || 0) / 1073741824 * 100) / 100;
}

/* ★ 合并同一天同设备名的行：同一台设备换 MAC 后会出现多条同名行，合并成一条
   （【全天合计】行不参与合并） */
function mergeRowsByName(rows) {
  const idx = new Map();
  const out = [];
  rows.forEach(r => {
    if (!r || r.name === '【全天合计】' || !isMergeableName(r.name)) { out.push(r); return; }
    const k = (r.date || '') + '|' + normName(r.name);
    if (!idx.has(k)) {
      idx.set(k, out.length);
      out.push({ date: r.date, name: r.name, upGB: r.upGB || 0, downGB: r.downGB || 0, totalGB: r.totalGB || 0 });
      return;
    }
    const t = out[idx.get(k)];
    t.upGB += r.upGB || 0;
    t.downGB += r.downGB || 0;
    t.totalGB = Math.round((t.upGB + t.downGB) * 100) / 100;
  });
  return out;
}

function flushCsv() {
  const todayStr = today();
  let existingRows = [];
  const seenDates = new Set();

  /* 1. 读已有 CSV，保留非今天的行 */
  if (fs.existsSync(CSV_FILE)) {
    try {
      const content = fs.readFileSync(CSV_FILE, 'utf8').replace(/^\uFEFF/, '');
      const lines = content.split(/\r?\n/).filter(l => l.trim());
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(',');
        if (parts.length < 5) continue;
        const date = parts[0].trim();
        const name = parts[1].trim();
        if (!date || !name) continue;
        if (date === todayStr) continue;
        existingRows.push({
          date,
          name,
          upGB: parseFloat(parts[2]) || 0,
          downGB: parseFloat(parts[3]) || 0,
          totalGB: parseFloat(parts[4]) || 0,
        });
        seenDates.add(date);
      }
    } catch (e) {
      console.warn('[CSV] 读取失败，将重新生成:', e.message);
    }
  }
  existingRows = mergeRowsByName(existingRows);

  /* 2. 从 state 生成今天的行 */
  let todayRows = [];
  let sumUp = 0, sumDown = 0;
  Object.keys(state.devices).forEach(k => {
    const d = state.devices[k];
    const upGB = bytesToGB(d.upBytes);
    const downGB = bytesToGB(d.downBytes);
    const totalGB = Math.round((upGB + downGB) * 100) / 100;
    if (totalGB < CSV_MIN_GB) return;
    sumUp += upGB;
    sumDown += downGB;
    todayRows.push({
      date: todayStr,
      name: d.name || '未知设备',
      upGB, downGB, totalGB,
    });
  });
  todayRows = mergeRowsByName(todayRows);
  todayRows.sort((a, b) => b.totalGB - a.totalGB);

  /* 3. 加【全天合计】行 */
  let todayTotalGB = 0;
  if (todayRows.length > 0) {
    const totalUp = Math.round(sumUp * 100) / 100;
    const totalDown = Math.round(sumDown * 100) / 100;
    todayTotalGB = Math.round((totalUp + totalDown) * 100) / 100;
    todayRows.push({
      date: todayStr,
      name: '【全天合计】',
      upGB: totalUp,
      downGB: totalDown,
      totalGB: todayTotalGB,
    });
  }

  /* 4. 合并 → 内容与上次一致则跳过写盘（保护硬盘），否则全量写 */
  const allRows = existingRows.concat(todayRows);
  const lines = ['date,deviceName,upGB,downGB,totalGB'];
  allRows.forEach(r => {
    lines.push([
      r.date,
      r.name,
      r.upGB.toFixed(2),
      r.downGB.toFixed(2),
      r.totalGB.toFixed(2),
    ].join(','));
  });
  const csvContent = '\uFEFF' + lines.join('\r\n') + '\r\n';
  if (csvContent === lastCsvContent) return;
  lastCsvContent = csvContent;

  try {
    U.writeFileAtomic(CSV_FILE, csvContent);
    const deviceCount = todayRows.length > 0 ? todayRows.length - 1 : 0;
    const now = new Date();
    const timeStr = String(now.getHours()).padStart(2, '0') + ':' +
                    String(now.getMinutes()).padStart(2, '0') + ':' +
                    String(now.getSeconds()).padStart(2, '0');
    console.log('[' + timeStr + '] [CSV] ✅ 已写入 | ' + todayStr +
      ' | 今日 ' + deviceCount + ' 台 | 合计 ' + todayTotalGB.toFixed(2) + ' GB' +
      ' | 历史 ' + seenDates.size + ' 天');
  } catch (e) {
    console.error('[CSV] ❌ 写入失败:', e.message);
  }
}

setInterval(flushCsv, CSV_INTERVAL);
setTimeout(flushCsv, 5000);

/* ============================================================
   桥接解析
   ============================================================ */
function normMac(v) { return String(v || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }
function normName(h) { return String(h || '').trim().toLowerCase(); }
function isMacLikeName(s) {
  s = String(s || '').trim();
  if (!s) return true;
  return /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(s)
      || /^[0-9a-f]{12}$/i.test(s.replace(/[^0-9a-f]/gi, ''));
}
/* 设备名相同 → 视为同一台设备（换 MAC 不再重复），按名字合并流量 */
function isMergeableName(h) {
  const s = String(h || '').trim();
  if (!s || s === '未知设备') return false;
  return !isMacLikeName(s);
}
function toNum(v) {
  if (v == null) return 0;
  const n = parseFloat(String(v).replace(/[^\d.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function findWan(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.wanStatus) {
    return {
      up: (+parsed.wanStatus.wanUpSpeed || 0) * 1024,
      down: (+parsed.wanStatus.wanDownSpeed || 0) * 1024,
      connected: parsed.wanStatus.connectStatus === 'connected' || Number(parsed.wanStatus.connectCode) === 1,
    };
  }
  let up = 0, down = 0, found = false;
  (function walk(o, depth) {
    if (depth > 8 || o === null || typeof o !== 'object') return;
    if (!Array.isArray(o)) {
      const keys = Object.keys(o).join('|').toLowerCase();
      if (/wan|status/.test(keys)) {
        if (o.wanUpSpeed !== undefined) { up = Math.max(up, toNum(o.wanUpSpeed)); found = true; }
        else if (o.statusUpSpeed !== undefined) { up = Math.max(up, toNum(o.statusUpSpeed)); found = true; }
        if (o.wanDownSpeed !== undefined) { down = Math.max(down, toNum(o.wanDownSpeed)); found = true; }
        else if (o.statusDownSpeed !== undefined) { down = Math.max(down, toNum(o.statusDownSpeed)); found = true; }
      }
    }
    Object.keys(o).forEach(k => walk(o[k], depth + 1));
  })(parsed, 0);
  return found ? { up: up * 1024, down: down * 1024, connected: true } : null;
}

function findDevices(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (Array.isArray(parsed.deviceList)) {
    const out = [];
    parsed.deviceList.forEach(group => {
      const lists = [];
      if (Array.isArray(group.onlineList)) lists.push(group.onlineList);
      if (Array.isArray(group.guestList)) lists.push(group.guestList);
      lists.forEach(list => list.forEach(d => {
        if (!d || !d.mac) return;
        if (String(d.offline) === '1') return;
        out.push({
          key: normMac(d.mac) || String(d.hostname || d.ip || Math.random()),
          mac: String(d.mac || '').toLowerCase().replace(/-/g, ':'),
          name: d.hostname || d.manufacturer || d.ip || '未知设备',
          up: (+d.upSpeed || 0) * 1024,
          down: (+d.downSpeed || 0) * 1024,
        });
      }));
    });
    if (out.length) return out;
  }
  const arrays = [];
  (function walk(o, depth) {
    if (depth > 8 || o === null || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      if (o.length > 0 && o[0] && typeof o[0] === 'object' && !Array.isArray(o[0])) arrays.push(o);
      o.forEach(x => walk(x, depth + 1));
      return;
    }
    Object.keys(o).forEach(k => walk(o[k], depth + 1));
  })(parsed, 0);
  for (const arr of arrays) {
    const s = arr[0];
    if (!s) continue;
    const keys = Object.keys(s).join('|').toLowerCase();
    if (/mac/.test(keys) && /up.?speed|up.?rate|tx/.test(keys) && /down.?speed|down.?rate|rx/.test(keys)) {
      return arr.map(d => ({
        key: normMac(d.mac || d.devMac || d.macAddr) || String(d.hostname || 'x' + Math.random()),
        mac: String(d.mac || d.devMac || '').toLowerCase().replace(/-/g, ':'),
        name: d.hostname || d.devName || d.nickName || d.ip || '未知设备',
        up: toNum(d.upSpeed ?? d.upspeed ?? d.txSpeed) * 1024,
        down: toNum(d.downSpeed ?? d.downspeed ?? d.rxSpeed) * 1024,
      }));
    }
  }
  return null;
}

let latestDevices = [];
let latestWan = null;
let latestConnected = true;

function accumulate() {
  checkDateReset();
  const now = Date.now();
  const dt = (now - state.lastTs) / 1000;
  if (dt <= 0) { state.lastTs = now; return; }
  /* 桥接短暂中断（≤120 秒）：按最后已知速率补齐估算，避免流量少计；
     超过 120 秒视为真离线，不估算 */
  if (dt > 120) { state.lastTs = now; return; }
  latestDevices.forEach(d => {
    const k = d.key || d.name;
    let rec = state.devices[k];
    if (!rec) rec = state.devices[k] = { name: d.name, mac: d.mac || '', upBytes: 0, downBytes: 0 };
    rec.name = d.name;
    if (d.mac) rec.mac = d.mac;
    rec.upBytes += (d.up || 0) * dt;
    rec.downBytes += (d.down || 0) * dt;
  });
  if (latestWan) {
    state.wan.upBytes += (latestWan.up || 0) * dt;
    state.wan.downBytes += (latestWan.down || 0) * dt;
  } else {
    const su = latestDevices.reduce((s, d) => s + (d.up || 0), 0);
    const sd = latestDevices.reduce((s, d) => s + (d.down || 0), 0);
    state.wan.upBytes += su * dt;
    state.wan.downBytes += sd * dt;
  }
  state.lastTs = now;
  scheduleSave();
}

function buildTraffic() {
  const now = Date.now();
  const onlineKeySet = new Set();
  latestDevices.forEach(d => onlineKeySet.add(d.key || d.name));
  const rawDevices = [];
  latestDevices.forEach(d => {
    const k = d.key || d.name;
    const rec = state.devices[k] || { upBytes: 0, downBytes: 0 };
    rawDevices.push({
      key: k, name: d.name, mac: d.mac || rec.mac || '',
      up: d.up, down: d.down, online: true,
      todayUp: rec.upBytes, todayDown: rec.downBytes,
      member: dopMemberFor(d.name || k),
    });
  });
  Object.keys(state.devices).forEach(k => {
    if (onlineKeySet.has(k)) return;
    const rec = state.devices[k];
    rawDevices.push({
      key: k, name: rec.name, mac: rec.mac || '',
      up: 0, down: 0, online: false,
      todayUp: rec.upBytes, todayDown: rec.downBytes,
      member: dopMemberFor(rec.name || k),
    });
  });

  /* ★ 设备名相同 → 合并为同一台设备（同一台设备换 MAC 时流量合并、不重复显示） */
  const nameGroups = new Map();
  const devices = [];
  rawDevices.forEach(d => {
    if (!isMergeableName(d.name)) { devices.push(d); return; }
    const nk = normName(d.name);
    if (!nameGroups.has(nk)) nameGroups.set(nk, []);
    nameGroups.get(nk).push(d);
  });
  nameGroups.forEach(members => {
    if (members.length === 1) { devices.push(members[0]); return; }
    /* 代表 MAC：优先在线的，其次今日流量最大的 */
    members.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return (b.todayUp + b.todayDown) - (a.todayUp + a.todayDown);
    });
    const best = members[0];
    devices.push({
      key: 'name:' + normName(best.name),
      name: best.name,
      mac: best.mac,
      macs: members.map(m => m.mac).filter(Boolean),
      up: members.reduce((s, m) => s + (m.up || 0), 0),
      down: members.reduce((s, m) => s + (m.down || 0), 0),
      online: members.some(m => m.online),
      todayUp: members.reduce((s, m) => s + (m.todayUp || 0), 0),
      todayDown: members.reduce((s, m) => s + (m.todayDown || 0), 0),
      member: best.member,
    });
  });

  devices.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    if (a.online) return (b.up - a.up) || (b.down - a.down);
    return (b.todayUp + b.todayDown) - (a.todayUp + a.todayDown);
  });
  const sumUp = latestDevices.reduce((s, d) => s + (d.up || 0), 0);
  const sumDown = latestDevices.reduce((s, d) => s + (d.down || 0), 0);
  return {
    type: 'traffic', timestamp: now,
    wan: {
      up: latestWan ? latestWan.up : sumUp,
      down: latestWan ? latestWan.down : sumDown,
      todayUp: state.wan.upBytes, todayDown: state.wan.downBytes,
      connected: latestConnected,
    },
    total: {
      online: devices.filter(d => d.online).length,
      all: devices.length,
    },
    devices: devices,
  };
}

/* ============================================================
   游戏时段
   ============================================================ */
const GAME_QUOTA_FILE = path.join(DATA_DIR, 'game-quota.json');
const GAME_RECURRING_FILE = path.join(DATA_DIR, 'game-recurring.json');
/* QOS_PORT / GAME_PIN / GAME_EXCLUDED_PEOPLE 已在文件头部统一配置 */

function isExcludedPerson(person) {
  if (!person) return true;
  const p = String(person).trim().toLowerCase();
  return GAME_EXCLUDED_PEOPLE.some(ex => String(ex).toLowerCase() === p);
}

function todayLocal() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

let gameQuota = { date: todayLocal(), records: {} };
try {
  if (fs.existsSync(GAME_QUOTA_FILE)) {
    const d = JSON.parse(fs.readFileSync(GAME_QUOTA_FILE, 'utf8'));
    if (d && d.date === todayLocal() && d.records) gameQuota = d;
  }
} catch (e) {}
function saveQuota() { U.saveJSON(GAME_QUOTA_FILE, gameQuota); }
function getRec(person) {
  if (gameQuota.date !== todayLocal()) gameQuota = { date: todayLocal(), records: {} };
  if (!gameQuota.records[person]) gameQuota.records[person] = { count: 0, minutes: 0 };
  return gameQuota.records[person];
}

let gameRecurring = { records: [] };
try {
  if (fs.existsSync(GAME_RECURRING_FILE)) {
    const d = JSON.parse(fs.readFileSync(GAME_RECURRING_FILE, 'utf8'));
    if (d && Array.isArray(d.records)) gameRecurring = d;
  }
} catch (e) {}
function saveRecurring() { U.saveJSON(GAME_RECURRING_FILE, gameRecurring); }

function rankOf(level) { return level === 'svip' ? 3 : level === 'vip' ? 2 : 1; }

function sendJson(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}
function readJsonBody(req, cb) {
  let b = ''; let tooBig = false;
  req.on('data', c => { b += c; if (b.length > 65536) { tooBig = true; req.destroy(); } });
  req.on('end', () => { if (tooBig) return cb(null); try { cb(JSON.parse(b || '{}')); } catch (e) { cb(null); } });
  req.on('error', () => cb(null));
}
function httpToQos(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request({
      host: '127.0.0.1', port: QOS_PORT, path: pathname, method,
      timeout: 5000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, res => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({ ok: false }); } });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('3004 超时')); });
    if (data) req.write(data);
    req.end();
  });
}

function pickDevicesOfPerson(person) {
  const rule = PERSON_RULES.find(r => r.person === person);
  if (!rule) return [];
  return (latestDevices || []).filter(d => rule.devices.some(k => String(d.name || '').includes(k)));
}

function computeImmediate(durationMin) {
  const now = new Date();
  const dayBase = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startCap = new Date(dayBase.getTime() + 8 * 60 * 60000);
  const endCap = new Date(dayBase.getTime() + 23 * 60 * 60000);
  let start = new Date(Math.max(now.getTime(), startCap.getTime()));
  if (start >= endCap) return { ok: false, err: '已过 23:00，无法申请' };
  let end = new Date(start.getTime() + durationMin * 60000);
  if (end > endCap) end = endCap;
  const realMin = Math.round((end - start) / 60000);
  if (realMin < 30) return { ok: false, err: '剩余不足 30 分钟' };
  return { ok: true, startTs: start.getTime(), endTs: end.getTime(), realMin };
}

function validateGameApply({ person, type, durationMin, startHHMM, immediate }) {
  if (!person) return { ok: false, err: '缺少申请人' };
  if (isExcludedPerson(person)) return { ok: false, err: '该会员不支持此功能' };
  const plan = PLANS[person];
  if (!plan) return { ok: false, err: '未找到该会员' };
  const rank = rankOf(plan.level);
  const rule = GAME_RULES[rank];
  if (!rule || rule.maxCount === 0) return { ok: false, err: '当前等级不支持申请' };
  if (!GAME_TYPES[type]) return { ok: false, err: '无效的加速类型' };
  if (!rule.allowType.includes(type)) return { ok: false, err: type === 2 ? '尊享加速仅 SVIP' : '该类型不可用' };
  if (!durationMin || durationMin < 30) return { ok: false, err: '时长至少 30 分钟' };
  if (durationMin > rule.maxSingle) return { ok: false, err: `单次最长 ${rule.maxSingle} 分钟` };

  let startTs, endTs, realMin;
  if (immediate) {
    const w = computeImmediate(durationMin);
    if (!w.ok) return { ok: false, err: w.err };
    startTs = w.startTs; endTs = w.endTs; realMin = w.realMin;
  } else {
    const parts = String(startHHMM || '').split(':');
    const hh = parseInt(parts[0], 10), mm = parseInt(parts[1], 10);
    if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return { ok: false, err: '开始时间格式错误' };
    const now = new Date();
    const dayBase = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(dayBase.getTime() + (hh * 60 + mm) * 60000);
    const startCap = new Date(dayBase.getTime() + 8 * 60 * 60000);
    const endCap = new Date(dayBase.getTime() + 23 * 60 * 60000);
    if (start < startCap) return { ok: false, err: '最早只能申请 08:00' };
    if (start < now) return { ok: false, err: '开始时间早于当前时间' };
    if (start >= endCap) return { ok: false, err: '最晚只能申请 23:00 前' };
    let end = new Date(start.getTime() + durationMin * 60000);
    if (end > endCap) end = endCap;
    realMin = Math.round((end - start) / 60000);
    if (realMin < 30) return { ok: false, err: '剩余不足 30 分钟' };
    startTs = start.getTime();
    endTs = end.getTime();
  }

  const rec = getRec(person);
  if (rec.count + 1 > rule.maxCount) return { ok: false, err: `今日申请次数已用完（${rule.maxCount} 次）` };
  if (rec.minutes + realMin > rule.maxDay) return { ok: false, err: `今日剩余时长不足（剩余 ${rule.maxDay - rec.minutes} 分钟）` };

  const gt = GAME_TYPES[type];
  return { ok: true, rank, rule, startTs, endTs, realMin, down: gt.down, up: gt.up, label: gt.label };
}

function checkPin(pin) { return !GAME_PIN || String(pin || '').trim() === GAME_PIN; }

function handleGameMembers(req, res) {
  const members = Object.keys(PLANS)
    .filter(name => !isExcludedPerson(name))
    .map(name => {
      const level = PLANS[name].level;
      return { name, level, rank: rankOf(level) };
    })
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
  sendJson(res, 200, { ok: true, members, types: GAME_TYPES, pinRequired: !!GAME_PIN });
}

function handleGameStatus(req, res, urlObj) {
  const person = urlObj.searchParams.get('person') || '';
  if (!person) return sendJson(res, 400, { ok: false, err: '缺少 person' });
  if (isExcludedPerson(person)) return sendJson(res, 403, { ok: false, err: '该会员不支持此功能' });
  const plan = PLANS[person];
  if (!plan) return sendJson(res, 404, { ok: false, err: '未找到该会员' });
  const rank = rankOf(plan.level);
  const rule = GAME_RULES[rank];
  const rec = getRec(person);
  const devices = pickDevicesOfPerson(person);
  sendJson(res, 200, {
    ok: true, level: plan.level, rank, rule,
    used: rec,
    remainCount: Math.max(0, rule.maxCount - rec.count),
    remainMinutes: Math.max(0, rule.maxDay - rec.minutes),
    devices: devices.map(d => ({ name: d.name, mac: d.mac })),
  });
}

async function handleGameMine(req, res, urlObj) {
  const person = urlObj.searchParams.get('person') || '';
  if (!person) return sendJson(res, 400, { ok: false, err: '缺少 person' });
  let j;
  try { j = await httpToQos('GET', '/api/game/sessions'); } catch (e) { return sendJson(res, 502, { ok: false, err: 'QoS 不可达' }); }
  if (!j || !j.ok) return sendJson(res, 502, { ok: false, err: '查询失败' });
  const now = j.now || Date.now();
  const sessions = (j.sessions || [])
    .filter(g => g.person === person)
    .map(g => ({
      id: g.id, name: g.name, type: g.type, down: g.down, up: g.up,
      startTs: g.startTs, endTs: g.endTs,
      active: now >= g.startTs && now < g.endTs,
      pending: now < g.startTs,
      ended: now >= g.endTs,
    }))
    .sort((a, b) => a.startTs - b.startTs);
  sendJson(res, 200, { ok: true, now, sessions });
}

function handleGameApply(req, res) {
  readJsonBody(req, async body => {
    if (!body) return sendJson(res, 400, { ok: false, err: '请求体无效' });
    if (!checkPin(body.pin)) return sendJson(res, 403, { ok: false, err: '操作口令错误' });

    const person = String(body.person || '').trim();
    const type = Number(body.type);
    const durationMin = Number(body.durationMin);
    const startHHMM = String(body.startHHMM || '').trim();
    const immediate = body.immediate === true;

    const v = validateGameApply({ person, type, durationMin, startHHMM, immediate });
    if (!v.ok) return sendJson(res, 400, { ok: false, err: v.err });

    const devices = pickDevicesOfPerson(person);
    if (!devices.length) return sendJson(res, 400, { ok: false, err: '未找到你名下的在线设备' });

    let created;
    try {
      created = await httpToQos('POST', '/api/game/sessions', {
        person, type,
        startTs: v.startTs, endTs: v.endTs,
        name: `${v.label} · ${person}`,
        devices: devices.map(d => ({ mac: d.mac, hostname: d.name })),
      });
    } catch (e) { return sendJson(res, 502, { ok: false, err: 'QoS 不可达' }); }
    if (!created || !created.ok) return sendJson(res, 502, { ok: false, err: 'QoS 下发失败' });

    const rec = getRec(person);
    rec.count += 1;
    rec.minutes += v.realMin;
    saveQuota();

    const now = Date.now();
    sendJson(res, 200, {
      ok: true,
      session: {
        id: created.session && created.session.id,
        startTs: v.startTs, endTs: v.endTs, realMin: v.realMin,
        label: v.label, down: v.down, up: v.up,
        active: now >= v.startTs && now < v.endTs,
        pending: now < v.startTs,
      },
      quota: {
        count: rec.count, minutes: rec.minutes,
        remainCount: Math.max(0, v.rule.maxCount - rec.count),
        remainMinutes: Math.max(0, v.rule.maxDay - rec.minutes),
      },
    });
  });
}

async function handleGameRevoke(req, res) {
  readJsonBody(req, async body => {
    if (!body) return sendJson(res, 400, { ok: false, err: '请求体无效' });
    if (!checkPin(body.pin)) return sendJson(res, 403, { ok: false, err: '操作口令错误' });

    const sessionId = String(body.sessionId || '').trim();
    if (!sessionId) return sendJson(res, 400, { ok: false, err: '缺少 sessionId' });

    let sessionInfo = null;
    try {
      const r = await httpToQos('GET', '/api/game/sessions');
      if (r && r.ok) {
        sessionInfo = (r.sessions || []).find(g => g.id === sessionId);
      }
    } catch (e) {
      return sendJson(res, 502, { ok: false, err: 'QoS 查询失败' });
    }
    if (!sessionInfo) return sendJson(res, 404, { ok: false, err: '时段不存在或已过期' });

    const ownerPerson = String(sessionInfo.person || body.person || '').trim();
    if (!ownerPerson) return sendJson(res, 400, { ok: false, err: '无法确定归属人' });

    const startTs = Number(sessionInfo.startTs) || 0;
    const endTs = Number(sessionInfo.endTs) || 0;
    const allocatedMin = Math.max(0, Math.round((endTs - startTs) / 60000));

    let deleted = false;
    try {
      const r = await httpToQos('DELETE', '/api/game/sessions/' + encodeURIComponent(sessionId));
      if (r && r.ok) deleted = true;
    } catch (e) {}

    if (!deleted) return sendJson(res, 502, { ok: false, err: 'QoS 删除失败' });

    const rec = getRec(ownerPerson);
    rec.count = Math.max(0, rec.count - 1);
    rec.minutes = Math.max(0, rec.minutes - allocatedMin);
    saveQuota();

    console.log(`[GameRevoke] ${ownerPerson} 撤回 ${sessionId}，回退 ${allocatedMin} 分钟`);

    const plan = PLANS[ownerPerson];
    const rule = plan ? GAME_RULES[rankOf(plan.level)] : GAME_RULES[1];
    sendJson(res, 200, {
      ok: true,
      person: ownerPerson,
      revokedMinutes: allocatedMin,
      quota: {
        count: rec.count, minutes: rec.minutes,
        remainCount: Math.max(0, rule.maxCount - rec.count),
        remainMinutes: Math.max(0, rule.maxDay - rec.minutes),
      },
    });
  });
}

function handleRecurringList(req, res) {
  const records = gameRecurring.records.filter(r => !isExcludedPerson(r.person));
  sendJson(res, 200, { ok: true, records });
}

function handleRecurringCreate(req, res) {
  readJsonBody(req, async body => {
    if (!body) return sendJson(res, 400, { ok: false, err: '请求体无效' });
    if (!checkPin(body.pin)) return sendJson(res, 403, { ok: false, err: '操作口令错误' });

    const person = String(body.person || '').trim();
    const type = Number(body.type);
    const startHHMM = String(body.startHHMM || '').trim();
    const durationMin = Number(body.durationMin);
    const weekdays = Array.isArray(body.weekdays) && body.weekdays.length
      ? body.weekdays.map(Number).filter(d => d >= 1 && d <= 7).sort()
      : [1, 2, 3, 4, 5, 6, 7];

    if (isExcludedPerson(person)) return sendJson(res, 400, { ok: false, err: '该会员不支持此功能' });
    const plan = PLANS[person];
    if (!plan) return sendJson(res, 400, { ok: false, err: '未找到会员' });
    const rank = rankOf(plan.level);
    const rule = GAME_RULES[rank];
    if (!rule || rule.maxCount === 0) return sendJson(res, 400, { ok: false, err: '该等级不支持' });
    if (!GAME_TYPES[type]) return sendJson(res, 400, { ok: false, err: '无效类型' });
    if (!rule.allowType.includes(type)) return sendJson(res, 400, { ok: false, err: '该类型不可用' });
    if (!durationMin || durationMin < 30 || durationMin > rule.maxSingle) return sendJson(res, 400, { ok: false, err: `时长 30~${rule.maxSingle} 分钟` });
    if (!/^\d{2}:\d{2}$/.test(startHHMM)) return sendJson(res, 400, { ok: false, err: '时间格式错误' });
    const [hh] = startHHMM.split(':').map(Number);
    if (hh < 8 || hh >= 23) return sendJson(res, 400, { ok: false, err: '开始时间须在 08:00~23:00' });

    const item = {
      id: 'rc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      person, type, startHHMM, durationMin, weekdays,
      enabled: true, lastFiredDate: '',
      createdAt: new Date().toISOString(),
    };
    gameRecurring.records.push(item);
    saveRecurring();
    sendJson(res, 200, { ok: true, item });
  });
}

function handleRecurringDelete(req, res, urlObj) {
  readJsonBody(req, body => {
    if (!checkPin(body && body.pin)) return sendJson(res, 403, { ok: false, err: '操作口令错误' });
    const id = urlObj.pathname.split('/').pop();
    const idx = gameRecurring.records.findIndex(r => r.id === id);
    if (idx < 0) return sendJson(res, 404, { ok: false, err: '不存在' });
    gameRecurring.records.splice(idx, 1);
    saveRecurring();
    sendJson(res, 200, { ok: true });
  });
}

function handleRecurringToggle(req, res, urlObj) {
  readJsonBody(req, body => {
    if (!checkPin(body && body.pin)) return sendJson(res, 403, { ok: false, err: '操作口令错误' });
    const id = urlObj.pathname.split('/').pop();
    const r = gameRecurring.records.find(r => r.id === id);
    if (!r) return sendJson(res, 404, { ok: false, err: '不存在' });
    r.enabled = body.enabled !== false;
    saveRecurring();
    sendJson(res, 200, { ok: true, item: r });
  });
}

function handleGameReset(req, res) {
  readJsonBody(req, async body => {
    const person = body && body.person ? String(body.person).trim() : '';
    if (person) delete gameQuota.records[person];
    else gameQuota.records = {};
    saveQuota();

    let cleared = 0;
    if (body && body.clearSessions) {
      try { const r = await httpToQos('DELETE', '/api/game/sessions'); if (r && r.ok) cleared = r.cleared || 0; } catch (e) {}
    }
    sendJson(res, 200, { ok: true, person: person || null, sessionsCleared: cleared, quotaAfter: gameQuota });
  });
}

function checkRecurring() {
  const now = new Date();
  const today = todayLocal();
  const day = now.getDay() === 0 ? 7 : now.getDay();

  gameRecurring.records.forEach(r => {
    if (!r.enabled) return;
    if (isExcludedPerson(r.person)) return;
    if (r.lastFiredDate === today) return;
    if (!r.weekdays.includes(day)) return;

    const [rh, rm] = r.startHHMM.split(':').map(Number);
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), rh, rm, 0);
    const diff = now.getTime() - target.getTime();
    if (diff < 0 || diff > 10 * 60 * 1000) return;

    console.log(`[Recurring] 触发 ${r.person} ${r.startHHMM} ${r.durationMin}分`);

    const v = validateGameApply({
      person: r.person, type: r.type,
      durationMin: r.durationMin, startHHMM: r.startHHMM,
      immediate: false,
    });
    if (!v.ok) {
      console.warn(`[Recurring] ${r.person} 跳过: ${v.err}`);
      r.lastFiredDate = today;
      saveRecurring();
      return;
    }
    const devices = pickDevicesOfPerson(r.person);
    if (!devices.length) {
      console.warn(`[Recurring] ${r.person} 无在线设备，跳过`);
      r.lastFiredDate = today;
      saveRecurring();
      return;
    }
    httpToQos('POST', '/api/game/sessions', {
      person: r.person, type: r.type,
      startTs: v.startTs, endTs: v.endTs,
      name: `${v.label} · ${r.person}（固定）`,
      devices: devices.map(d => ({ mac: d.mac, hostname: d.name })),
    }).then(created => {
      if (created && created.ok) {
        const rec = getRec(r.person);
        rec.count += 1;
        rec.minutes += v.realMin;
        saveQuota();
        console.log(`[Recurring] ✅ ${r.person} 已创建`);
      }
      r.lastFiredDate = today;
      saveRecurring();
    }).catch(e => {
      console.error(`[Recurring] ❌ ${r.person}:`, e.message);
      r.lastFiredDate = today;
      saveRecurring();
    });
  });
}
setInterval(checkRecurring, 60 * 1000);
setTimeout(checkRecurring, 5000);

/* ============================================================
   HTTP + WebSocket
   ============================================================ */
const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = urlObj.pathname;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (pathname === '/api/game/members' && req.method === 'GET') return handleGameMembers(req, res);
  if (pathname === '/api/game/status'  && req.method === 'GET') return handleGameStatus(req, res, urlObj);
  if (pathname === '/api/game/mine'    && req.method === 'GET') return handleGameMine(req, res, urlObj);
  if (pathname === '/api/game/apply'   && req.method === 'POST') return handleGameApply(req, res);
  if (pathname === '/api/game/revoke'  && req.method === 'POST') return handleGameRevoke(req, res);
  if (pathname === '/api/game/reset'   && req.method === 'POST') return handleGameReset(req, res);
  if (pathname === '/api/game/recurring' && req.method === 'GET') return handleRecurringList(req, res);
  if (pathname === '/api/game/recurring' && req.method === 'POST') return handleRecurringCreate(req, res);
  if (pathname.startsWith('/api/game/recurring/') && req.method === 'DELETE') return handleRecurringDelete(req, res, urlObj);
  if (pathname.startsWith('/api/game/recurring/') && req.method === 'PUT') return handleRecurringToggle(req, res, urlObj);

  /* 全站统一主题（跨页面同步） */
  if (pathname === '/api/theme' && req.method === 'GET') return U.sendJson(res, 200, { theme: U.getTheme() });
  if (pathname === '/api/theme' && req.method === 'POST') {
    return U.readJsonBody(req, b => { if (b && b.theme) U.setTheme(b.theme); U.sendJson(res, 200, { ok: true, theme: U.getTheme() }); });
  }

  fs.readFile(path.join(__dirname, '..', 'public', 'dashboard.html'), (err, data) => {
    if (err) { res.writeHead(500); return res.end('public/dashboard.html not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const frontClients = new Set();
const bridgeClients = new Set();

function sendToFront(payload) {
  const str = JSON.stringify(payload);
  frontClients.forEach(c => { if (c.readyState === c.OPEN) { try { c.send(str); } catch (e) {} } });
}

wss.on('connection', (ws, req) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/bridge') {
    bridgeClients.add(ws);
    ws.on('message', raw => {
      let msg; try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
      if (msg.type !== 'tenda_raw' || !msg.data) return;
      const devs = findDevices(msg.data);
      const wan = findWan(msg.data);
      if (devs && devs.length) latestDevices = devs;
      if (wan) { latestWan = { up: wan.up, down: wan.down }; latestConnected = wan.connected !== false; }
      if (devs || wan) { accumulate(); sendToFront(buildTraffic()); }
    });
    ws.on('close', () => bridgeClients.delete(ws));
    return;
  }
  frontClients.add(ws);
  ws.on('close', () => frontClients.delete(ws));
  if (latestDevices.length) { try { ws.send(JSON.stringify(buildTraffic())); } catch (e) {} }
});

let latencyBusy = false;
setInterval(async () => {
  if (latencyBusy) return;
  latencyBusy = true;
  try { sendToFront(await probeLatencyAll()); } catch (e) {} finally { latencyBusy = false; }
}, INTERVAL);

server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error('端口 ' + PORT + ' 已被占用，退出（hub 会自动重试并清理孤儿进程）'); process.exit(1); }
  throw err;
});
server.listen(PORT, () => {
  console.log('════════════════════════════════════════════');
  console.log('  监控大屏: http://localhost:' + PORT);
  console.log('  桥接地址: ws://localhost:' + PORT + '/bridge（推荐走 hub 统一入口）');
  console.log('  带宽: 上传 ' + UPLOAD_MBPS + ' / 下载 ' + DOWNLOAD_MBPS + ' Mbps');
  console.log('  会员套餐: ' + Object.keys(PLANS).length + ' 条');
  console.log('  QoS 端口: ' + QOS_PORT);
  console.log('  固定配置: ' + gameRecurring.records.length + ' 条');
  console.log('  屏蔽名单: ' + GAME_EXCLUDED_PEOPLE.join(', '));
  console.log('  PIN 口令: ' + (GAME_PIN ? '已启用' : '未启用'));
  console.log('  CSV 导出: ' + CSV_FILE);
  console.log('  CSV 间隔: 每 ' + (CSV_INTERVAL / 1000) + ' 秒自动写入');
  console.log('════════════════════════════════════════════');
});

/* ============ 优雅停机：停机前强制刷盘（stats + CSV） ============ */
process.on('NM_STOP', finish => {
  try { flushStats(); } catch (e) {}
  try { flushCsv(); } catch (e) {}
  finish();
});
process.on('SIGINT', () => { try { flushStats(); flushCsv(); } catch (e) {} process.exit(0); });
process.on('SIGTERM', () => { try { flushStats(); flushCsv(); } catch (e) {} process.exit(0); });