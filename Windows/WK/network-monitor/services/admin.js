require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const XLSX = require('xlsx');

const { cfg, port: portOf, DATA_DIR } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('admin') || 3002;

const ONLINE_TIMEOUT_MS = 30 * 1000;
const ADMIN_PASSWORD = String(cfg.adminPassword || 'FX666').trim();

const PERSON_RULES = cfg.people;

function dopFindPlanFile() {
  const p = U.cfgPath(cfg.planFile);
  if (fs.existsSync(p)) return p;
  return null;
}

const ENFORCE_INTERVAL_MS = 1000;
const ENFORCE_ACTION_GAP_MS = 2000;
const TASK_DEDUP_MS = 5000;
const PLAN_POLL_MS = 20 * 1000;
const DEVICE_HISTORY_FILE = path.join(DATA_DIR, 'device-history.json');
const ADMIN_CONFIG_FILE = path.join(DATA_DIR, 'admin-config.json');

const PWD_FAIL_MAX = 5;
const PWD_LOCK_MS = 5 * 60 * 1000;

function matchPerson(hostname) {
  const lower = String(hostname || '').toLowerCase();
  for (const rule of PERSON_RULES) {
    /* 人名本身也是匹配词：设备名里出现人名（如"赖光霖手机"）即归到该人名下 */
    if (lower.includes(rule.person.toLowerCase())) return rule.person;
    for (const key of rule.devices) {
      if (lower.includes(key.toLowerCase())) return rule.person;
    }
  }
  return null;
}
function normMac(m) { return String(m || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }

/* ★ 设备名合并：同一台设备换了 MAC（如安卓 MAC 随机化）会被识别成多台设备，
   当设备名相同时按名字合并为一台设备 */
function normName(h) { return String(h || '').trim().toLowerCase(); }
function isMacLikeName(s) {
  s = String(s || '').trim();
  if (!s) return true;
  return /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(s)
      || /^[0-9a-f]{12}$/i.test(s.replace(/[^0-9a-f]/gi, ''));
}
function isMergeableName(h) {
  const s = String(h || '').trim();
  if (!s || s === '未知设备') return false;
  return !isMacLikeName(s);
}
/* ★ 记录键 = MAC + 设备名：同一个 MAC 以新名字出现时新建记录，
   旧名字的记录保留（离线展示），不再被改名覆盖 */
function recKey(mac, hostname) {
  const m = normMac(mac);
  if (!m) return '';
  return isMergeableName(hostname) ? (m + '|' + normName(hostname)) : m;
}
/* 找到某个 MAC 当前最活跃的记录（lastSeen 最新），返回 { key, rec } */
function findMacEntry(macKey) {
  let bestKey = null, best = null;
  deviceHistory.forEach((d, k) => {
    if (normMac(d.mac) !== macKey) return;
    if (!best || d.lastSeen > best.lastSeen) { best = d; bestKey = k; }
  });
  return { key: bestKey, rec: best };
}
/* 该 MAC 是否正以"别的名字"在线 → 是则本记录是过期身份（只展示、不参与断网操作） */
function macOnlineUnderOtherName(mac, myName) {
  const mk = normMac(mac), myNk = normName(myName);
  for (const d of deviceHistory.values()) {
    if (d.online && normMac(d.mac) === mk && normName(d.hostname) !== myNk) return true;
  }
  return false;
}
/* 返回同一设备名下的所有 MAC（用于把操作/删除扩展到同一台设备的全部 MAC） */
function groupMacsFor(macKey) {
  const d = findMacEntry(macKey).rec;
  if (!d || !isMergeableName(d.hostname)) return [];
  const nk = normName(d.hostname);
  const out = [];
  deviceHistory.forEach(v => { if (normName(v.hostname) === nk) out.push(v.mac); });
  return out;
}

function parseExpireTime(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) return Date.UTC(1899, 11, 30) + v * 86400000;
    if (v > 1e12) return v;
    if (v > 1e9) return v * 1000;
    return null;
  }
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[\sT]+(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?)?/);
  if (m) {
    return new Date(
      parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3]),
      parseInt(m[4] || 0), parseInt(m[5] || 0), parseInt(m[6] || 0)
    ).getTime();
  }
  const num = parseFloat(s);
  if (!isNaN(num)) return parseExpireTime(num);
  return null;
}
function formatExpireTime(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function findPlanFile() {
  return dopFindPlanFile();
}

function loadPlans() {
  const filePath = findPlanFile();
  if (!filePath) return { plans: {}, file: null };
  try {
    const wb = XLSX.readFile(filePath, { cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
      header: 1, raw: false, defval: ''
    });
    if (rows.length < 2) return { plans: {}, file: filePath };

    const header = rows[0].map(h => String(h || '').trim());
    function findCol(kws) {
      for (let i = 0; i < header.length; i++) {
        for (const kw of kws) {
          if (header[i].toLowerCase().includes(kw.toLowerCase())) return i;
        }
      }
      return -1;
    }
    const colP = findCol(['姓名', '人名', '人员', '名称', 'name', 'person']);
    const colE = findCol(['到期', '截止', '过期', 'expire', 'end', '日期', '时间']);
    if (colP < 0 || colE < 0) return { plans: {}, file: filePath };

    const plans = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const name = String(r[colP] || '').trim();
      if (!name || name === header[colP]) continue;
      const ts = parseExpireTime(r[colE]);
      if (ts === null) continue;
      plans[name] = {
        expireTime: ts,
        expireStr: formatExpireTime(ts),
        valid: Date.now() < ts,
      };
    }
    return { plans, file: filePath };
  } catch (e) {
    console.error('[Plan] 读取失败:', e.message);
    /* plans=null 表示"读取失败"（区别于"文件里确实没有套餐"），调用方应沿用上次数据 */
    return { plans: null, file: filePath, error: e.message };
  }
}

let planLoadResult = loadPlans();
let PLANS = planLoadResult.plans || {};
const PLAN_FILE = planLoadResult.file;

console.log('════════════ [套餐文件] ════════════');
console.log('  文件:', PLAN_FILE || '(未找到)');
console.log('  加载套餐:', Object.keys(PLANS).length, '条');
Object.keys(PLANS).forEach(n => {
  const p = PLANS[n];
  console.log('    ' + n + ': ' + p.expireStr + ' → ' + (p.valid ? '✅ 有效' : '❌ 已过期'));
});
console.log('════════════════════════════════════');

function loadConfig() {
  let cfg = { autoRestore: true };
  try {
    if (fs.existsSync(ADMIN_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_CONFIG_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') Object.assign(cfg, parsed);
    }
  } catch (e) {}
  return cfg;
}
function saveConfig(cfg) {
  U.saveJSON(ADMIN_CONFIG_FILE, cfg);
}

let CONFIG = loadConfig();

const pwdAttempts = new Map();
function getClientKey(ws) {
  return (ws && ws._socket && ws._socket.remoteAddress) || 'unknown';
}
function checkPwdLock(ws) {
  const k = getClientKey(ws);
  const r = pwdAttempts.get(k);
  if (!r) return { locked: false };
  if (r.lockUntil && Date.now() >= r.lockUntil) {
    pwdAttempts.delete(k);
    return { locked: false };
  }
  if (r.lockUntil && Date.now() < r.lockUntil) {
    const secs = Math.ceil((r.lockUntil - Date.now()) / 1000);
    return { locked: true, secs };
  }
  return { locked: false };
}
function recordPwdFail(ws) {
  const k = getClientKey(ws);
  let r = pwdAttempts.get(k);
  if (!r) { r = { count: 0, lockUntil: 0 }; pwdAttempts.set(k, r); }
  r.count++;
  if (r.count >= PWD_FAIL_MAX) {
    r.lockUntil = Date.now() + PWD_LOCK_MS;
  }
  return { left: Math.max(0, PWD_FAIL_MAX - r.count) };
}
function clearPwdFail(ws) {
  pwdAttempts.delete(getClientKey(ws));
}

function verifyPassword(ws, password) {
  const lock = checkPwdLock(ws);
  if (lock.locked) {
    return { ok: false, error: `密码错误次数过多，请 ${lock.secs} 秒后再试` };
  }
  const provided = String(password || '').trim();
  if (!provided) return { ok: false, error: '请输入密码' };
  if (provided.toUpperCase() !== ADMIN_PASSWORD.toUpperCase()) {
    const fail = recordPwdFail(ws);
    return {
      ok: false,
      error: fail.left > 0
        ? `密码错误（剩 ${fail.left} 次机会）`
        : '密码错误次数过多，请 5 分钟后再试',
    };
  }
  clearPwdFail(ws);
  return { ok: true };
}

let planReloadTimer = null;
function reloadPlans(reason) {
  if (planReloadTimer) return;
  planReloadTimer = setTimeout(() => {
    planReloadTimer = null;
    planLoadResult = loadPlans();
    if (planLoadResult.error) {
      /* 读取失败（比如 Excel 正在保存、文件被锁定）：沿用上次成功的数据，不清空 */
      console.warn('[Plan] 读取失败（' + planLoadResult.error + '），沿用上次 ' + Object.keys(PLANS).length + ' 条');
      return;
    }
    PLANS = planLoadResult.plans;
    const now = Date.now();
    Object.keys(PLANS).forEach(n => { PLANS[n].valid = now < PLANS[n].expireTime; });
    console.log('[Plan] 重新加载 (' + reason + '):', Object.keys(PLANS).length, '条');
    state.planVersion = Date.now();
    state.plans = PLANS;
    broadcastState();
    runEnforce(false);
  }, 400);
}

if (PLAN_FILE) {
  try {
    fs.watch(PLAN_FILE, { persistent: false }, () => reloadPlans('文件变化'));
    console.log('[Plan] 已监听文件变化');
  } catch (e) {
    console.warn('[Plan] 文件监听失败:', e.message);
  }
}
setInterval(() => reloadPlans('定时轮询'), PLAN_POLL_MS);

/* mtime 快检（每 2 秒）：Excel 一保存，2 秒内页面就更新。
   比 20 秒轮询快得多，也补上 Windows 下 fs.watch 对"文件被替换/独占保存"不可靠的短板。
   stat 很便宜，只有 mtime 变了才真正重读 xlsx */
let lastPlanMtime = 0;
try { if (PLAN_FILE) lastPlanMtime = fs.statSync(PLAN_FILE).mtimeMs; } catch {}
setInterval(() => {
  try {
    const f = (planLoadResult && planLoadResult.file) || PLAN_FILE;
    if (!f) return;
    const st = fs.statSync(f);
    if (st.mtimeMs !== lastPlanMtime) {
      lastPlanMtime = st.mtimeMs;
      reloadPlans('文件变化(mtime)');
    }
  } catch {}
}, 2000);

const deviceHistory = new Map();
const pendingUnblacklist = new Map();
const PENDING_UNBLACKLIST_TTL = 60 * 1000;

function markPendingUnblacklist(mac) {
  const k = normMac(mac);
  if (!k) return;
  pendingUnblacklist.set(k, Date.now() + PENDING_UNBLACKLIST_TTL);
}
function isPendingUnblacklist(mac) {
  const k = normMac(mac);
  const exp = pendingUnblacklist.get(k);
  if (!exp) return false;
  if (Date.now() > exp) { pendingUnblacklist.delete(k); return false; }
  return true;
}

function loadDeviceHistory() {
  try {
    if (!fs.existsSync(DEVICE_HISTORY_FILE)) return;
    const arr = JSON.parse(fs.readFileSync(DEVICE_HISTORY_FILE, 'utf8'));
    if (!Array.isArray(arr)) return;
    arr.forEach(d => {
      if (!d || !d.mac) return;
      const key = recKey(d.mac, d.hostname) || normMac(d.mac);
      if (!key) return;
      deviceHistory.set(key, {
        mac: d.mac,
        hostname: d.hostname || '未知设备',
        ip: d.ip || '',
        lastSeen: d.lastSeen || 0,
        inBlacklist: !!d.inBlacklist,
        online: false,
      });
    });
    console.log('[History] 已加载', deviceHistory.size, '台历史设备');
  } catch (e) {}
}

let historySaveTimer = null;
function saveDeviceHistory() {
  if (historySaveTimer) return;
  historySaveTimer = setTimeout(() => {
    historySaveTimer = null;
    try {
      const arr = Array.from(deviceHistory.values()).map(d => ({
        mac: d.mac,
        hostname: d.hostname,
        ip: d.ip,
        lastSeen: d.lastSeen,
        inBlacklist: d.inBlacklist,
      }));
      U.saveJSON(DEVICE_HISTORY_FILE, arr);
    } catch (e) {}
  }, 3000);
}

loadDeviceHistory();

let state = {
  enabled: false,
  mode: 'deny',
  persons: [],
  counts: { blacklist: 0, online: 0, offline: 0 },
  plans: {},
  planVersion: 0,
  lastUpdate: 0,
  bridgeOnline: false,
  dataReady: false,
  enforceRunning: false,
  autoRestore: !!CONFIG.autoRestore,
};

let lastBridgeSnapshot = {
  onlineDevices: [],
  blackList: [],
  blackListValid: true,
};
let lastReportSig = '';

function buildPersons(onlineDevices, blackList, options) {
  const opts = options || {};
  const blackListValid = opts.blackListValid !== false;
  const blackSet = new Set(blackList.map(it => normMac(it.mac)));
  const now = Date.now();

  onlineDevices.forEach(d => {
    const mac = normMac(d.mac);
    if (!mac) return;
    const hasRealName = isMergeableName(d.hostname);
    /* 名字相同 → 更新原记录；名字变了（换名/MAC 复用）→ 新建记录，旧记录保留为离线 */
    const key = hasRealName ? (mac + '|' + normName(d.hostname)) : null;
    let existing = key ? deviceHistory.get(key) : null;
    if (!existing && !hasRealName) existing = findMacEntry(mac).rec;
    if (existing) {
      existing.mac = d.mac;
      if (hasRealName) existing.hostname = d.hostname;
      if (d.ip) existing.ip = d.ip;
      existing.lastSeen = now;
    } else {
      deviceHistory.set(key || mac, {
        mac: d.mac,
        hostname: d.hostname || '未知设备',
        ip: d.ip || '',
        lastSeen: now,
        inBlacklist: false,
        online: true,
      });
    }
  });

  if (blackListValid) {
    blackList.forEach(it => {
      const mac = normMac(it.mac);
      if (!mac) return;
      if (isPendingUnblacklist(mac)) return;
      const key = recKey(it.mac, it.hostname) || findMacEntry(mac).key || mac;
      if (!deviceHistory.has(key)) {
        deviceHistory.set(key, {
          mac: it.mac,
          hostname: it.hostname || '未知设备',
          ip: it.ip || '',
          lastSeen: 0,
          inBlacklist: true,
          online: false,
        });
      }
    });
  }

  saveDeviceHistory();

  deviceHistory.forEach(d => {
    d.online = (now - d.lastSeen) < ONLINE_TIMEOUT_MS;
    if (blackListValid) d.inBlacklist = blackSet.has(normMac(d.mac));
  });

  const personMap = new Map();

  /* ★ 先按设备名合并：同名不同 MAC 的视为同一台设备（换 MAC 不再重复出现） */
  const nameGroups = new Map();
  const singleDevices = [];
  deviceHistory.forEach(d => {
    if (!isMergeableName(d.hostname)) { singleDevices.push(d); return; }
    const nk = normName(d.hostname);
    if (!nameGroups.has(nk)) nameGroups.set(nk, []);
    nameGroups.get(nk).push(d);
  });

  const allDevices = singleDevices.slice();
  nameGroups.forEach(members => {
    if (members.length === 1) { allDevices.push(members[0]); return; }
    /* 代表 MAC：优先在线的（lastSeen 最新），否则取 lastSeen 最新的 */
    let best = members[0];
    for (const m of members) {
      if (m.online !== best.online) { if (m.online) best = m; continue; }
      if (m.lastSeen > best.lastSeen) best = m;
    }
    const allMacs = members.map(m => m.mac);
    allDevices.push({
      mac: best.mac,
      hostname: best.hostname,
      ip: members.map(m => m.ip).find(Boolean) || '',
      online: members.some(m => m.online),
      lastSeen: Math.max.apply(null, members.map(m => m.lastSeen)),
      inBlacklist: best.inBlacklist,
      allMacs,
      aliasMacs: allMacs.filter(m => normMac(m) !== normMac(best.mac)),
    });
  });

  allDevices.forEach(d => {
    const matched = matchPerson(d.hostname);
    const person = matched || d.hostname || '未知设备';
    if (!personMap.has(person)) {
      personMap.set(person, { person, matched: !!matched, devices: [] });
    }
    personMap.get(person).devices.push({
      mac: d.mac,
      hostname: d.hostname,
      ip: d.ip,
      online: d.online,
      lastSeen: d.lastSeen,
      inBlacklist: d.inBlacklist,
      allMacs: d.allMacs || [d.mac],
      aliasMacs: d.aliasMacs || [],
    });
  });

  personMap.forEach(p => {
    p.devices.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.inBlacklist !== b.inBlacklist) return a.inBlacklist ? 1 : -1;
      return a.hostname.localeCompare(b.hostname);
    });
    p.onlineCount = p.devices.filter(d => d.online).length;
    p.offlineCount = p.devices.filter(d => !d.online).length;
    p.blackCount = p.devices.filter(d => d.inBlacklist).length;
  });

  const persons = Array.from(personMap.values());
  persons.sort((a, b) => {
    if (a.matched !== b.matched) return a.matched ? -1 : 1;
    return b.devices.length - a.devices.length;
  });
  return persons;
}

function rebuildState() {
  const snap = lastBridgeSnapshot;
  const persons = buildPersons(snap.onlineDevices, snap.blackList, {
    blackListValid: snap.blackListValid,
  });
  state.persons = persons;
  state.counts = {
    blacklist: persons.reduce((s, p) => s + p.blackCount, 0),
    online: persons.reduce((s, p) => s + p.onlineCount, 0),
    offline: persons.reduce((s, p) => s + p.offlineCount, 0),
  };
  state.lastUpdate = Date.now();
  broadcastState();
}

const frontClients = new Set();
const bridgeClients = new Set();

function sendToFront(payload) {
  frontClients.forEach(ws => { U.safeSend(ws, payload); });
}
function sendToBridge(payload) {
  bridgeClients.forEach(ws => { U.safeSend(ws, payload); });
}
function broadcastState() {
  const now = Date.now();
  Object.keys(PLANS).forEach(n => { PLANS[n].valid = now < PLANS[n].expireTime; });
  state.plans = PLANS;
  sendToFront({ type: 'state', data: state });
}

const server = http.createServer((req, res) => {
  /* 全站统一主题（跨页面同步） */
  const pathname = (req.url || '/').split('?')[0];
  if (pathname === '/api/theme' && req.method === 'GET') return U.sendJson(res, 200, { theme: U.getTheme() });
  if (pathname === '/api/theme' && req.method === 'POST') {
    return U.readJsonBody(req, b => { if (b && b.theme) U.setTheme(b.theme); U.sendJson(res, 200, { ok: true, theme: U.getTheme() }); });
  }
  fs.readFile(path.join(__dirname, '..', 'public', 'admin.html'), (err, data) => {
    if (err) { res.writeHead(500); return res.end('public/admin.html not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const p = (req.url || '/').split('?')[0];

  if (p === '/bridge') {
    bridgeClients.add(ws);
    state.bridgeOnline = true;
    console.log('[Bridge] 已连接');
    broadcastState();
    ws.send(JSON.stringify({ type: 'request_state' }));

    ws.on('message', raw => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (e) { return; }

      if (msg.type === 'state_report') {
        const d = msg.data || {};
        const onlineDevices = d.onlineDevices || [];
        const items = d.items || [];
        const blackListValid = d.blackListValid !== false;

        lastBridgeSnapshot = { onlineDevices, blackList: items, blackListValid };

        /* ★ 诊断：记录每份上报的设备清单（内容变化时才记录，便于排查路由器同名/换名异常） */
        const macNames = new Map();
        onlineDevices.forEach(x => {
          const mk = normMac(x.mac);
          if (!mk) return;
          if (!macNames.has(mk)) macNames.set(mk, []);
          macNames.get(mk).push(String(x.hostname || '(空)'));
        });
        const dupKeys = Array.from(macNames.entries()).filter(([, v]) => v.length > 1);
        const reportSig = Array.from(macNames.entries())
          .map(([k, v]) => k + '=' + v.join('/')).sort().join('|');
        if (reportSig !== lastReportSig) {
          lastReportSig = reportSig;
          console.log('[Report] ' + onlineDevices.length + ' 台: ' + reportSig);
          if (dupKeys.length) {
            console.log('[Report] ⚠ 单次上报内重复 MAC: ' +
              dupKeys.map(([k, v]) => k + '=' + v.join('/')).join('  '));
          }
        }

        const bridgeBlackSet = new Set(items.map(it => normMac(it.mac)));
        Array.from(pendingUnblacklist.keys()).forEach(macKey => {
          if (!bridgeBlackSet.has(macKey)) pendingUnblacklist.delete(macKey);
        });

        const persons = buildPersons(onlineDevices, items, {
          blackListValid,
          deviceListValid: d.deviceListValid,
        });
        const offlineCount = persons.reduce((s, p) => s + p.offlineCount, 0);

        state.enabled = !!d.enabled;
        state.mode = d.mode || 'deny';
        state.persons = persons;
        state.counts = {
          blacklist: persons.reduce((s, p) => s + p.blackCount, 0),
          online: persons.reduce((s, p) => s + p.onlineCount, 0),
          offline: offlineCount,
        };
        state.dataReady = !!d.dataReady;
        state.lastUpdate = Date.now();
        broadcastState();
      } else if (msg.type === 'action_result') {
        console.log('[Bridge]', msg.action, msg.ok ? '成功' : '失败', msg.mac || '');
        sendToFront({
          type: 'action_result', action: msg.action,
          ok: !!msg.ok, mac: msg.mac, error: msg.error || '',
        });
      } else if (msg.type === 'log') {
        sendToFront({ type: 'log', msg: msg.msg });
      }
    });

    ws.on('close', () => {
      bridgeClients.delete(ws);
      if (bridgeClients.size === 0) state.bridgeOnline = false;
      broadcastState();
    });
    return;
  }

  frontClients.add(ws);
  ws.send(JSON.stringify({ type: 'state', data: state }));

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }

    /* ★ 断开连接（需要密码） */
    if (msg.type === 'add') {
      const macKey = normMac(msg.mac);
      if (!macKey) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'add', ok: false,
          reason: 'invalid', mac: msg.mac || '', error: '缺少有效 MAC',
        }));
        return;
      }

      const v = verifyPassword(ws, msg.password);
      if (!v.ok) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'add', ok: false,
          reason: 'password', mac: msg.mac, error: v.error,
        }));
        console.warn('[Disconnect] 密码验证失败:', getClientKey(ws), msg.mac);
        return;
      }

      if (bridgeClients.size === 0) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'add', ok: false,
          reason: 'bridge', mac: msg.mac, error: '桥接未连接',
        }));
        return;
      }

      /* ★ 密码通过 + 桥接就绪 → 立即给前端一个"已转发"的中间回执，
         这样前端可以立即关掉密码框、打开"正在断开"进度弹窗 */
      /* ★ 先算出要拉黑的 MAC：扩展到同一设备名下的所有 MAC（防止换 MAC 规避断开），
         跳过正以别的名字在线的 MAC（旧身份，避免误断当前设备） */
      const recName0 = (findMacEntry(macKey).rec || {}).hostname || msg.hostname || '';
      const groupMacs = groupMacsFor(macKey);
      const targets = (groupMacs.length ? groupMacs : [msg.mac])
        .filter(m => !macOnlineUnderOtherName(m, recName0));
      if (!targets.length) {
        console.log('[Disconnect] 跳过:', msg.hostname || macKey, '（MAC 正以其它名字在线）');
        ws.send(JSON.stringify({
          type: 'action_result', action: 'add', ok: false,
          reason: 'bridge', mac: msg.mac,
          error: '已跳过：该设备的 MAC 正以其它设备名在线',
        }));
        return;
      }
      ws.send(JSON.stringify({
        type: 'action_result', action: 'add', ok: true,
        stage: 'forwarded', mac: msg.mac, hostname: msg.hostname || '',
      }));

      targets.forEach(m => {
        sendToBridge({
          type: 'action',
          action: 'add_to_blacklist',
          mac: m,
          hostname: msg.hostname || '',
        });
      });
      console.log('[Disconnect] 密码通过，已转发 bridge（' + targets.length + ' 个 MAC）:',
        msg.hostname, '(' + targets.map(normMac).join(',') + ')');
    }

    /* 恢复连接（需要密码） */
    else if (msg.type === 'remove') {
      const v = verifyPassword(ws, msg.password);
      if (!v.ok) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'remove', ok: false,
          reason: 'password', mac: msg.mac, error: v.error,
        }));
        console.warn('[Restore] 密码验证失败:', getClientKey(ws), msg.mac);
        return;
      }
      if (bridgeClients.size === 0) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'remove', ok: false,
          reason: 'bridge', mac: msg.mac, error: '桥接未连接',
        }));
        return;
      }
      /* ★ 密码通过 + 桥接就绪 → 立即回执，前端才能关掉密码框（与断开连接一致） */
      ws.send(JSON.stringify({
        type: 'action_result', action: 'remove', ok: true,
        stage: 'forwarded', mac: msg.mac, hostname: msg.hostname || '',
      }));

      const groupMacs = groupMacsFor(normMac(msg.mac));
      const allMacs = Array.from(new Set((groupMacs.length ? groupMacs : []).concat([msg.mac])));
      const bridgeBlack = new Set(lastBridgeSnapshot.blackList.map(it => normMac(it.mac)));
      const inBlack = allMacs.filter(m => bridgeBlack.has(normMac(m)));
      /* 只恢复当前在黑名单里的 MAC；若快照里查不到则按原 MAC 恢复（保持旧行为） */
      const targets = inBlack.length ? inBlack : [msg.mac];
      targets.forEach(m => {
        sendToBridge({
          type: 'action',
          action: 'remove_from_blacklist',
          mac: m,
          hostname: msg.hostname || '',
        });
      });
      console.log('[Restore] 密码通过，已转发 bridge（' + targets.length + ' 个 MAC）:', msg.hostname || '', '(' + targets.map(normMac).join(',') + ')');
    }

    else if (msg.type === 'refresh') {
      if (bridgeClients.size > 0) sendToBridge({ type: 'request_state' });
    }

    else if (msg.type === 'reload_plans') {
      reloadPlans('手动');
    }

    else if (msg.type === 'enforce_now') {
      runEnforce(true);
    }

    /* ★ 自动恢复联网开关（需要密码） */
    else if (msg.type === 'set_auto_restore') {
      const newVal = !!msg.value;
      const v = verifyPassword(ws, msg.password);
      if (!v.ok) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'set_auto_restore', ok: false,
          reason: 'password', value: newVal, error: v.error,
        }));
        return;
      }

      state.autoRestore = newVal;
      CONFIG.autoRestore = newVal;
      saveConfig(CONFIG);
      console.log('[Config] 自动恢复联网:', state.autoRestore ? '开启' : '关闭');

      broadcastState();
      ws.send(JSON.stringify({
        type: 'action_result', action: 'set_auto_restore', ok: true,
        value: state.autoRestore,
      }));
      sendToFront({
        type: 'log',
        msg: '自动恢复联网: ' + (state.autoRestore ? '已开启' : '已关闭'),
        cls: state.autoRestore ? 'ok' : 'info',
      });
    }

    /* ★ 删除设备（需要密码） */
    else if (msg.type === 'delete_device') {
      const rawMac = msg.mac;
      const macKey = normMac(rawMac);

      if (!macKey) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'delete_device',
          ok: false, mac: rawMac || '', error: '缺少有效 MAC',
        }));
        return;
      }

      const v = verifyPassword(ws, msg.password);
      if (!v.ok) {
        ws.send(JSON.stringify({
          type: 'action_result', action: 'delete_device',
          ok: false, reason: 'password', mac: rawMac, error: v.error,
        }));
        console.warn('[Delete] 密码验证失败:', getClientKey(ws), rawMac);
        return;
      }

      const existed = findMacEntry(macKey).rec;
      const hostname = (existed && existed.hostname) || msg.hostname || rawMac || '';

      /* ★ 删除同一设备名下的所有 MAC，并清掉这些 MAC 的全部历史记录
         （含不同名字的旧身份记录，避免残留后重新出现） */
      const toDelete = new Set([macKey]);
      groupMacsFor(macKey).forEach(m => toDelete.add(normMac(m)));
      Array.from(deviceHistory.keys()).forEach(k => {
        if (toDelete.has(normMac(deviceHistory.get(k).mac))) deviceHistory.delete(k);
      });
      saveDeviceHistory();

      /* 解除黑名单：只处理当前不在线的 MAC（避免影响该 MAC 当前的在线连接） */
      const onlineNow = new Set();
      deviceHistory.forEach(d => { if (d.online) onlineNow.add(normMac(d.mac)); });
      const inBridgeBlack = lastBridgeSnapshot.blackList.filter(
        it => toDelete.has(normMac(it.mac)) && !onlineNow.has(normMac(it.mac))
      );
      const needUnblacklist = inBridgeBlack.length > 0;
      if (needUnblacklist) {
        inBridgeBlack.forEach(it => markPendingUnblacklist(it.mac));
        if (bridgeClients.size > 0) {
          inBridgeBlack.forEach(it => {
            sendToBridge({
              type: 'action',
              action: 'remove_from_blacklist',
              mac: it.mac,
              hostname: it.hostname || hostname,
            });
          });
          console.log('[Delete] 已请求解除黑名单:', hostname, '(' + inBridgeBlack.length + ' 个 MAC)');
        }
      }

      rebuildState();

      ws.send(JSON.stringify({
        type: 'action_result', action: 'delete_device',
        ok: true, mac: rawMac, hostname, deletedMacs: toDelete.size,
      }));
      sendToFront({
        type: 'log',
        msg: '已删除设备记录: ' + (hostname || rawMac)
             + (toDelete.size > 1 ? '（连同 ' + toDelete.size + ' 个同设备 MAC 一并删除）' : '')
             + (needUnblacklist ? '（并请求解除黑名单）' : ''),
        cls: 'ok',
      });
      console.log('[Delete] 密码验证通过，已删除:', hostname,
        '(' + toDelete.size + ' 个 MAC)',
        needUnblacklist ? '+ 解除黑名单' : '');
    }
  });

  ws.on('close', () => frontClients.delete(ws));
});

let enforceRunning = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const taskDedup = new Map();

function taskKey(t) { return t.action + ':' + normMac(t.mac); }
function pruneTaskDedup() {
  const now = Date.now();
  Array.from(taskDedup.entries()).forEach(([k, ts]) => {
    if (now - ts > TASK_DEDUP_MS) taskDedup.delete(k);
  });
}

async function runEnforce(manual) {
  if (enforceRunning) {
    if (manual) sendToFront({ type: 'log', msg: '⚠ 上一轮还在执行' });
    return;
  }
  if (bridgeClients.size === 0) {
    if (manual) sendToFront({ type: 'log', msg: '⚠ 桥接未连接' });
    return;
  }
  if (!state.dataReady || state.persons.length === 0) {
    if (manual) sendToFront({ type: 'log', msg: '⚠ 尚无设备数据' });
    return;
  }

  const now = Date.now();
  Object.keys(PLANS).forEach(n => { PLANS[n].valid = now < PLANS[n].expireTime; });
  pruneTaskDedup();

  const tasks = [];
  /* ★ 以桥接当前黑名单为准，逐 MAC 判断（合并设备的每个历史 MAC 都要覆盖） */
  const enforceBlackSet = new Set(lastBridgeSnapshot.blackList.map(it => normMac(it.mac)));
  for (const p of state.persons) {
    const plan = PLANS[p.person];
    if (!plan) continue;
    const expired = !plan.valid;

    for (const d of p.devices) {
      const macs = (d.allMacs && d.allMacs.length) ? d.allMacs : [d.mac];
      for (const mac of macs) {
        const mk = normMac(mac);
        /* 该 MAC 正以别的名字在线（设备换了名）→ 旧身份只展示，跳过，避免误断当前设备 */
        if (macOnlineUnderOtherName(mac, d.hostname)) continue;
        let action = null;
        let reason = '';

        if (expired && !enforceBlackSet.has(mk)) {
          action = 'add'; reason = '套餐已过期';
        } else if (!expired && enforceBlackSet.has(mk)) {
          if (state.autoRestore) {
            action = 'remove'; reason = '套餐有效';
          }
        }
        if (!action) continue;

        const key = taskKey({ action, mac });
        const lastTs = taskDedup.get(key) || 0;
        if (now - lastTs < TASK_DEDUP_MS) continue;

        tasks.push({
          action, mac, hostname: d.hostname,
          person: p.person, reason, key,
        });
      }
    }
  }

  if (tasks.length === 0) {
    if (manual) sendToFront({ type: 'log', msg: '✅ 无需操作' });
    return;
  }

  enforceRunning = true;
  state.enforceRunning = true;
  broadcastState();

  console.log('[Enforce] 执行 ' + tasks.length + ' 个任务');
  sendToFront({ type: 'log', msg: '自动执行: ' + tasks.length + ' 个任务' });
  sendToFront({
    type: 'enforce_progress', phase: 'start', total: tasks.length,
    tasks: tasks.map(t => ({ hostname: t.hostname, action: t.action, mac: t.mac })),
  });

  try {
    let current = 0;
    for (const t of tasks) {
      current++;
      taskDedup.set(t.key, Date.now());
      const label = t.action === 'add' ? '断开连接' : '恢复连接';
      console.log('[Enforce]', label, t.hostname, '(' + t.person + ')', t.reason);
      sendToFront({
        type: 'log',
        msg: '自动' + label + ' ' + t.hostname + ' (' + t.person + ', ' + t.reason + ')',
      });
      sendToFront({
        type: 'enforce_progress', phase: 'task',
        current, total: tasks.length, hostname: t.hostname, action: t.action,
      });
      sendToBridge({
        type: 'action',
        action: t.action === 'add' ? 'add_to_blacklist' : 'remove_from_blacklist',
        mac: t.mac, hostname: t.hostname || '',
      });
      await sleep(ENFORCE_ACTION_GAP_MS);
    }
    sendToFront({ type: 'enforce_progress', phase: 'done', total: tasks.length });
    await sleep(1500);
  } finally {
    enforceRunning = false;
    state.enforceRunning = false;
    broadcastState();
  }
}

setInterval(() => { runEnforce(false); }, ENFORCE_INTERVAL_MS);

server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error('端口 ' + PORT + ' 已被占用，退出（hub 会自动重试并清理孤儿进程）'); process.exit(1); }
  throw err;
});
server.listen(PORT, () => {
  console.log('');
  console.log('════════════════════════════════════════════');
  console.log('  后台管理: http://localhost:' + PORT);
  console.log('  设备历史: ' + DEVICE_HISTORY_FILE);
  console.log('  套餐监听: ' + (PLAN_FILE ? '实时' : '未找到文件'));
  console.log('  自动检查: 每 ' + (ENFORCE_INTERVAL_MS / 1000) + ' 秒');
  console.log('  自动恢复: ' + (state.autoRestore ? '已开启（默认）' : '已关闭'));
  console.log('  敏感操作密码: 已启用（删除 / 断开连接 / 切换自动恢复）');
  console.log('════════════════════════════════════════════');
  console.log('');
});