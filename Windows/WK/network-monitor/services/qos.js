require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');

const { cfg, port: portOf, DATA_DIR, PUBLIC_DIR } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('qos') || 3004;
const QOS_DATA_DIR = U.ensureDataDir('qos');
const SCHEDULE_FILE = path.join(QOS_DATA_DIR, 'schedules.json');
const PLAN_FILE = path.join(QOS_DATA_DIR, 'plans.json');
const MANUAL_FILE = path.join(QOS_DATA_DIR, 'manual.json');
const CONFIG_FILE = path.join(QOS_DATA_DIR, 'config.json');
const GAME_SESSION_FILE = path.join(QOS_DATA_DIR, 'game-sessions.json');

const WATCHDOG_IDLE_MS = 120 * 1000;
const WATCHDOG_INTERVAL_MS = 20 * 1000;

const KBPS_PER_MBPS = 128; // 腾达固件 KB 单位为 1024 进制（固件 translateSpeed 以 1024 做 KB→MB），1 Mbps = 1024/8 = 128 KB/s
function mbpsToKbps(m) { return Math.round(Number(m || 0) * KBPS_PER_MBPS); }

function ts() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) +
         '.' + String(d.getMilliseconds()).padStart(3, '0');
}

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

let bridge = null;
let lastBridgeMessageAt = 0;
let lastBridgeDisconnectAt = 0;
let lastState = null;
let schedules = [];
let plans = [];
let manual = {};
let gameSessions = [];
let config = { quickDown: [5, 10, 20, 50, 80, 100], quickUp: [5, 10, 20, 50, 80, 100] };
let lastReconciledAt = 0;

/* ★ 连接抖动检测 */
let lastNewConnAt = 0;
let connBurstCount = 0;
let connBurstResetTimer = null;

const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function normMac(m) { return String(m || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }
function displayMac(m) {
  const s = normMac(m);
  if (s.length !== 12) return String(m || '').toLowerCase();
  return s.match(/.{2}/g).join(':');
}
function fmtClock(t) {
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function loadJSON(file, def) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.warn(`[${ts()}] 加载 ${file} 失败:`, e.message); }
  return def;
}
function saveJSON(file, data) {
  U.saveJSON(file, data); /* 原子写（tmp+rename），崩溃不留半截 JSON */
}
function sanitizeWeekdays(w) {
  if (!Array.isArray(w) || !w.length) return ALL_WEEKDAYS.slice();
  const set = new Set(w.map(Number).filter(n => n >= 1 && n <= 7));
  return set.size ? [...set].sort((a, b) => a - b) : ALL_WEEKDAYS.slice();
}
function isActive(startTime, endTime, weekdays, now = new Date()) {
  if (!startTime || !endTime) return false;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  const s = sh * 60 + sm, e = eh * 60 + em;
  const allowed = sanitizeWeekdays(weekdays);
  const jsDay = now.getDay();
  const today = jsDay === 0 ? 7 : jsDay;
  const yesterday = today === 1 ? 7 : today - 1;
  if (s === e) return allowed.includes(today);
  if (s < e) {
    if (!allowed.includes(today)) return false;
    return nowMin >= s && nowMin < e;
  }
  if (nowMin >= s) return allowed.includes(today);
  if (nowMin < e) return allowed.includes(yesterday);
  return false;
}
function isInDateRange(startDate, endDate, now = new Date()) {
  const today = U.localDate(now);
  if (startDate && today < startDate) return false;
  if (endDate && today > endDate) return false;
  return true;
}

/* 设备名 → 人名匹配（人名本身与设备关键字都算命中） */
function matchPersonByHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return null;
  for (const rule of (cfg.people || [])) {
    if (h.includes(String(rule.person).toLowerCase())) return rule.person;
    for (const key of rule.devices || []) {
      if (h.includes(String(key).toLowerCase())) return rule.person;
    }
  }
  return null;
}

function loadAll() {
  const c = loadJSON(CONFIG_FILE, null);
  if (c) {
    if (Array.isArray(c.quickDown) && c.quickDown.length) config.quickDown = c.quickDown.map(Number).filter(n => n > 0);
    if (Array.isArray(c.quickUp) && c.quickUp.length) config.quickUp = c.quickUp.map(Number).filter(n => n > 0);
  }
  const rawSched = loadJSON(SCHEDULE_FILE, []);
  if (Array.isArray(rawSched)) {
    schedules = rawSched.map(s => {
      const x = { ...s };
      if (x.name === undefined) x.name = '';
      if (x.global === undefined) x.global = false;
      if (!Array.isArray(x.devices)) x.devices = x.mac ? [{ mac: x.mac, hostname: x.hostname || '' }] : [];
      x.weekdays = sanitizeWeekdays(x.weekdays);
      return x;
    }).filter(s => s.global || s.devices.length > 0);
  }
  const rawPlans = loadJSON(PLAN_FILE, []);
  if (Array.isArray(rawPlans)) plans = rawPlans;
  const rawManual = loadJSON(MANUAL_FILE, {});
  if (rawManual && typeof rawManual === 'object' && !Array.isArray(rawManual)) manual = rawManual;

  const rawGame = loadJSON(GAME_SESSION_FILE, []);
  if (Array.isArray(rawGame)) {
    gameSessions = rawGame
      .filter(g => g && g.startTs && g.endTs && Array.isArray(g.devices) && g.devices.length)
      .map(g => ({
        id: g.id || ('game_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
        person: g.person || '',
        devices: g.devices.map(d => ({
          mac: displayMac(normMac(d.mac)),
          hostname: d.hostname || '',
        })),
        type: Number(g.type) || 1,
        down: Number(g.down) || 80,
        up: Number(g.up) || 18,
        startTs: Number(g.startTs),
        endTs: Number(g.endTs),
        name: g.name || '游戏时段',
        enabled: g.enabled !== false,
        createdAt: g.createdAt || new Date().toISOString(),
      }));
  }
}
function saveSchedules() { saveJSON(SCHEDULE_FILE, schedules); }
function savePlans() { saveJSON(PLAN_FILE, plans); }
function saveManual() { saveJSON(MANUAL_FILE, manual); }
function saveConfig() { saveJSON(CONFIG_FILE, config); }
function saveGameSessions() { saveJSON(GAME_SESSION_FILE, gameSessions); }

loadAll();
app.use(express.json());
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'qos.html')));
app.use(express.static(PUBLIC_DIR));

/* 全站统一主题（跨页面同步） */
app.get('/api/theme', (req, res) => res.json({ ok: true, theme: U.getTheme() }));
app.post('/api/theme', (req, res) => {
  if (req.body && req.body.theme) U.setTheme(req.body.theme);
  res.json({ ok: true, theme: U.getTheme() });
});

function collectActiveSources(mac) {
  const sources = [];
  const now = new Date();
  const nowTs = now.getTime();
  const nm = normMac(mac);

  const m = manual[displayMac(nm)];
  if (m && (m.down > 0 || m.up > 0)) {
    sources.push({ type: 'manual', down: m.down, up: m.up, name: '手动限速', setAt: m.setAt });
  }

  schedules.forEach(s => {
    if (!s.enabled) return;
    const matched = s.global ? true : (s.devices || []).some(d => normMac(d.mac) === nm);
    if (!matched) return;
    if (!isActive(s.startTime, s.endTime, s.weekdays, now)) return;
    sources.push({
      type: 'schedule', id: s.id, down: s.down, up: s.up,
      name: s.name || `定时 ${s.startTime}-${s.endTime}`,
      timeRange: `${s.startTime}-${s.endTime}`,
      weekdays: s.weekdays, global: !!s.global,
    });
  });

  plans.forEach(p => {
    if (!p.enabled) return;
    if (!isInDateRange(p.startDate, p.endDate, now)) return;
    /* ★ 按人套餐：设备名匹配到该人即生效（自动覆盖其名下所有设备，含未来新增） */
    if (p.person) {
      const dev = (lastState?.onlineDevices || []).find(x => normMac(x.mac) === nm);
      const hostname = dev ? (dev.hostname || '') : '';
      if (!hostname || matchPersonByHostname(hostname) !== p.person) return;
      sources.push({
        type: 'plan', id: p.id, down: p.down, up: p.up,
        name: p.name || '套餐',
        person: p.person,
        dateRange: `${p.startDate || '—'} ~ ${p.endDate || '—'}`,
      });
      return;
    }
    if (!(p.devices || []).some(d => normMac(d.mac) === nm)) return;
    sources.push({
      type: 'plan', id: p.id, down: p.down, up: p.up,
      name: p.name || '套餐',
      dateRange: `${p.startDate || '—'} ~ ${p.endDate || '—'}`,
    });
  });

  gameSessions.forEach(g => {
    if (!g.enabled) return;
    if (nowTs < g.startTs || nowTs >= g.endTs) return;
    sources.push({
      type: 'gameSession',
      id: g.id,
      down: mbpsToKbps(g.down),
      up: mbpsToKbps(g.up),
      name: g.name || '游戏时段·全网限速',
      person: g.person || '',
      timeRange: `${fmtClock(g.startTs)}-${fmtClock(g.endTs)}`,
    });
  });

  return sources;
}

function computeResult(sources) {
  const downs = sources.map(s => s.down).filter(v => v > 0);
  const ups = sources.map(s => s.up).filter(v => v > 0);
  return { down: downs.length ? Math.min(...downs) : 0, up: ups.length ? Math.min(...ups) : 0 };
}
function getCurrentOnRouter(mac) {
  if (!lastState || !Array.isArray(lastState.qosList)) return { down: 0, up: 0 };
  const nm = normMac(mac);
  const q = lastState.qosList.find(x => normMac(x.mac) === nm);
  return q ? { down: q.downLimit || 0, up: q.upLimit || 0 } : { down: 0, up: 0 };
}
function sendToBridge(obj) {
  if (bridge && bridge.readyState === bridge.OPEN) {
    try { bridge.send(JSON.stringify(obj)); return true; } catch { return false; }
  }
  return false;
}

/* 下发失败退避：路由器页面接口未就绪时，每个仲裁周期都重发 = 无效 POST + 日志刷屏。
   失败后指数退避（30s → 1m → 2m … 封顶 10m），页面恢复后 action_result ✓ 立即清除。 */
const actionFailBackoff = new Map(); // mac(12位) -> { count, until }
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 10 * 60 * 1000;
function recordActionResult(msg) {
  const key = normMac(msg.mac);
  if (!key) return;
  if (msg.ok) {
    if (actionFailBackoff.delete(key)) console.log(`[${ts()}] [仲裁] ${msg.mac} 下发恢复，退避清除`);
    return;
  }
  const f = actionFailBackoff.get(key) || { count: 0 };
  f.count++;
  f.until = Date.now() + Math.min(BACKOFF_BASE_MS * 2 ** (f.count - 1), BACKOFF_MAX_MS);
  actionFailBackoff.set(key, f);
  console.log(`[${ts()}] [仲裁] ${msg.mac} 下发失败（连续 ${f.count} 次），${Math.round((f.until - Date.now()) / 1000)} 秒内不再重发`);
}

async function reconcileDevice(mac, options = {}) {
  const nm = normMac(mac);
  if (!nm) return { mac, changed: false, error: '无效 MAC' };
  const sources = collectActiveSources(nm);
  const computed = computeResult(sources);
  const current = getCurrentOnRouter(nm);
  const macDisp = displayMac(nm);
  const downDiff = Math.abs(current.down - computed.down) >= 1;
  const upDiff = Math.abs(current.up - computed.up) >= 1;
  if (!downDiff && !upDiff && !options.force) {
    return { mac: macDisp, changed: false, current, computed, sources };
  }
  if (!bridge) {
    return { mac: macDisp, changed: false, error: '桥接未连接', current, computed, sources };
  }
  const bf = actionFailBackoff.get(nm);
  if (bf && bf.until > Date.now() && !options.force) {
    return { mac: macDisp, changed: false, current, computed, sources }; /* 退避中：不再重发 */
  }
  if (computed.down === 0 && computed.up === 0) {
    sendToBridge({ type: 'action', action: 'qos_clear', mac: macDisp });
  } else {
    sendToBridge({ type: 'action', action: 'qos_limit', mac: macDisp, down: computed.down, up: computed.up });
  }
  return { mac: macDisp, changed: true, from: current, to: computed, sources };
}

function allTrackedMacs() {
  const macs = new Set();
  (lastState?.onlineDevices || []).forEach(d => macs.add(normMac(d.mac)));
  Object.keys(manual).forEach(m => macs.add(normMac(m)));
  schedules.forEach(s => { if (!s.global) (s.devices || []).forEach(d => macs.add(normMac(d.mac))); });
  plans.forEach(p => (p.devices || []).forEach(d => macs.add(normMac(d.mac))));
  gameSessions.forEach(g => (g.devices || []).forEach(d => macs.add(normMac(d.mac))));
  return macs;
}

async function reconcileAll(options = {}) {
  if (!bridge) return [];
  const macs = allTrackedMacs();
  const results = [];
  for (const mac of macs) {
    try {
      const r = await reconcileDevice(mac, options);
      if (r.changed || r.error) results.push(r);
    } catch (e) { results.push({ mac, error: e.message }); }
    await sleep(100);
  }
  lastReconciledAt = Date.now();
  if (results.length) {
    console.log(`[${ts()}] [仲裁] ${results.length} 台设备有变化`);
    results.forEach(r => {
      if (r.changed) console.log(`[${ts()}]   ${r.mac}: ${JSON.stringify(r.from)} → ${JSON.stringify(r.to)}`);
      else if (r.error) console.log(`[${ts()}]   ${r.mac}: ${r.error}`);
    });
  }
  return results;
}

/* ============ WebSocket ============ */
wss.on('connection', (ws, req) => {
  const p = (req.url || '/').split('?')[0];
  if (p !== '/bridge') { ws.close(); return; }

  const now = Date.now();
  const sinceLast = now - lastNewConnAt;
  lastNewConnAt = now;

  /* ★ 抖动检测：3 秒内连续新连接 → 观察模式 */
  if (sinceLast < 3000) {
    connBurstCount++;
  } else {
    connBurstCount = 1;
  }

  if (connBurstResetTimer) clearTimeout(connBurstResetTimer);
  connBurstResetTimer = setTimeout(() => {
    connBurstCount = 0;
    connBurstResetTimer = null;
  }, 10000);

  const isBurst = connBurstCount >= 2;
  const connId = 'c' + (now % 100000);

  if (bridge && bridge !== ws) {
    if (isBurst) {
      /* ★ 抖动模式：不 terminate，让旧连接自然 close，避免加剧抖动 */
      console.log(`[${ts()}] [Bridge] 检测到连接抖动（${connBurstCount}次/3秒），跳过 terminate`);
    } else {
      console.log(`[${ts()}] [Bridge] 检测到新连接，主动关闭旧连接`);
      try { bridge.terminate(); } catch {}
    }
  }

  ws._connId = connId;
  ws._connectedAt = now;

  bridge = ws;
  lastBridgeMessageAt = now;

  const reconnectGap = lastBridgeDisconnectAt
    ? Math.round((now - lastBridgeDisconnectAt) / 1000)
    : 0;
  lastBridgeDisconnectAt = 0;

  console.log(`[${ts()}] [Bridge] 已连接 (${connId})${reconnectGap > 0 ? `（断开 ${reconnectGap} 秒后重连）` : ''}${isBurst ? ` [抖动 ${connBurstCount}]` : ''}`);

  sendToBridge({ type: 'request_state' });

  setTimeout(() => {
    if (bridge !== ws) return;
    console.log(`[${ts()}] [Bridge] 开始全量仲裁（基于最新上报的数据）`);
    reconcileAll({ force: false }).catch(() => {});
  }, 1000);

  ws.on('message', raw => {
    lastBridgeMessageAt = Date.now();
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    try { ws.send(JSON.stringify({ type: 'pong', t: Date.now() })); } catch {}

    if (msg.type === 'state_report') {
      lastState = msg.data || {};
    } else if (msg.type === 'action_result') {
      console.log(`[${ts()}] [Bridge] ${msg.action} ${msg.ok ? '✓' : '✗'} ${msg.mac || ''} ${msg.error || ''}`);
      recordActionResult(msg);
    } else if (msg.type === 'log') {
      console.log(`[${ts()}] [Bridge日志] ${msg.msg}`);
    }
  });

  ws.on('close', (code, reason) => {
    const lifetime = Date.now() - ws._connectedAt;
    if (bridge === ws) {
      bridge = null;
      lastBridgeMessageAt = 0;
      lastBridgeDisconnectAt = Date.now();
      console.log(`[${ts()}] [Bridge] ${connId} 已断开（存活 ${lifetime}ms, code=${code}, reason=${reason || '无'}）`);
    } else {
      console.log(`[${ts()}] [Bridge] ${connId} 旧连接关闭（存活 ${lifetime}ms, code=${code}），已忽略`);
    }
  });

  ws.on('error', (err) => {
    console.log(`[${ts()}] [Bridge] ${connId} 连接错误: ${err.message || err}`);
    try { ws.close(); } catch {}
  });
});

setInterval(() => {
  if (!bridge) return;
  const idle = Date.now() - lastBridgeMessageAt;
  if (idle > WATCHDOG_IDLE_MS) {
    console.log(`[${ts()}] [Watchdog] 桥接 ${Math.round(idle / 1000)} 秒无消息，主动断开`);
    try { bridge.terminate(); } catch {}
    bridge = null;
    lastBridgeMessageAt = 0;
    lastBridgeDisconnectAt = Date.now();
    return;
  }
  sendToBridge({ type: 'ping', t: Date.now() });
}, WATCHDOG_INTERVAL_MS);

/* ============ API ============ */
app.get('/api/status', (req, res) => {
  const now = Date.now();
  const activeGames = gameSessions.filter(g => g.enabled && now >= g.startTs && now < g.endTs).length;
  res.json({
    ok: true,
    bridgeOnline: !!bridge,
    bridgeIdleSec: lastBridgeMessageAt ? Math.round((Date.now() - lastBridgeMessageAt) / 1000) : null,
    disconnectSec: (!bridge && lastBridgeDisconnectAt) ? Math.round((Date.now() - lastBridgeDisconnectAt) / 1000) : null,
    hasState: !!lastState,
    deviceCount: (lastState?.onlineDevices || []).length,
    qosCount: (lastState?.qosList || []).filter(q => q.downLimit > 0 || q.upLimit > 0).length,
    scheduleCount: schedules.length,
    planCount: plans.length,
    manualCount: Object.keys(manual).length,
    gameSessionCount: gameSessions.length,
    gameActiveCount: activeGames,
    lastReconciledAt,
  });
});

app.get('/api/devices', (req, res) => {
  if (!lastState) {
    return res.status(503).json({ ok: false, error: bridge ? '等待桥接上报数据' : '桥接未连接' });
  }
  const deviceMap = new Map();
  (lastState.onlineDevices || []).forEach(d => {
    const nm = normMac(d.mac);
    deviceMap.set(nm, {
      mac: displayMac(nm),
      hostname: d.hostname || d.ip || '未知设备',
      ip: d.ip || '',
      online: true,
    });
  });
  Object.keys(manual).forEach(key => {
    const nm = normMac(key);
    if (!nm || deviceMap.has(nm)) return;
    deviceMap.set(nm, {
      mac: displayMac(nm),
      hostname: manual[key].deviceName || '未知设备',
      ip: '',
      online: false,
    });
  });
  const devices = [];
  for (const [nm, info] of deviceMap) {
    const sources = collectActiveSources(nm);
    const computed = computeResult(sources);
    const current = getCurrentOnRouter(nm);
    devices.push({
      ...info,
      downLimit: current.down, upLimit: current.up,
      computedDown: computed.down, computedUp: computed.up,
      sources, limited: current.down > 0 || current.up > 0,
    });
  }
  res.json({ ok: true, devices, bridgeOnline: !!bridge, snapshotAt: lastBridgeMessageAt });
});

app.post('/api/manual/limit', async (req, res) => {
  const { mac, down, up } = req.body;
  if (!mac) return res.status(400).json({ ok: false, error: '缺少 MAC' });
  const d = Number(down) || 0, u = Number(up) || 0;
  if (d === 0 && u === 0) return res.status(400).json({ ok: false, error: '上下行不能都为 0' });
  const nm = normMac(mac);
  const dev = (lastState?.onlineDevices || []).find(x => normMac(x.mac) === nm);
  manual[displayMac(nm)] = {
    down: d, up: u,
    setAt: new Date().toISOString(),
    deviceName: dev?.hostname || manual[displayMac(nm)]?.deviceName || '',
  };
  saveManual();
  try {
    const r = await reconcileDevice(nm, { force: true });
    const warning = !bridge ? '桥接断开，指令已记录，桥接重连后立即应用' : null;
    res.json({ ok: true, result: r, warning });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/manual/clear', async (req, res) => {
  const { mac } = req.body;
  if (!mac) return res.status(400).json({ ok: false, error: '缺少 MAC' });
  const nm = normMac(mac);
  const key = displayMac(nm);
  if (manual[key]) { delete manual[key]; saveManual(); }
  try {
    const r = await reconcileDevice(nm, { force: true });
    res.json({ ok: true, result: r });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/reconcile', async (req, res) => {
  try {
    const results = await reconcileAll({ force: !!req.body?.force });
    res.json({ ok: true, results, at: lastReconciledAt });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/api/config', (req, res) => res.json({ ok: true, config }));
app.put('/api/config', (req, res) => {
  const b = req.body || {};
  if (Array.isArray(b.quickDown)) config.quickDown = b.quickDown.map(Number).filter(n => n > 0).sort((a, b) => a - b);
  if (Array.isArray(b.quickUp)) config.quickUp = b.quickUp.map(Number).filter(n => n > 0).sort((a, b) => a - b);
  saveConfig();
  res.json({ ok: true, config });
});

function cronOf(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${m} ${h} * * *`;
}
function shouldRunAt(now, s, isStart) {
  const allowed = sanitizeWeekdays(s.weekdays);
  const jsDay = now.getDay();
  const today = jsDay === 0 ? 7 : jsDay;
  if (isStart) return allowed.includes(today);
  const [sh, sm] = s.startTime.split(':').map(Number);
  const [eh, em] = s.endTime.split(':').map(Number);
  const isCross = (sh * 60 + sm) > (eh * 60 + em);
  const relevantDay = isCross ? (today === 1 ? 7 : today - 1) : today;
  return allowed.includes(relevantDay);
}

const tasks = {};
function rebuildCron() {
  Object.values(tasks).forEach(t => {
    try { t.start && t.start.stop(); } catch {}
    try { t.stop && t.stop.stop(); } catch {}
  });
  Object.keys(tasks).forEach(k => delete tasks[k]);

  schedules.forEach(s => {
    if (!s.enabled) return;
    if (!s.global && (!s.devices || !s.devices.length)) return;

    const startTask = cron.schedule(cronOf(s.startTime), () => {
      if (!shouldRunAt(new Date(), s, true)) {
        console.log(`[${ts()}] [定时] ${s.name || s.id} 今日非开始生效日，跳过`);
        return;
      }
      const macList = s.global ? (lastState?.onlineDevices || []).map(d => d.mac) : s.devices.map(d => d.mac);
      console.log(`[${ts()}] [定时] ${s.name || s.id} 开始 (${s.startTime})，${macList.length} 台`);
      macList.forEach(mac => reconcileDevice(mac, { force: true }).catch(() => {}));
    });

    const stopTask = cron.schedule(cronOf(s.endTime), () => {
      if (!shouldRunAt(new Date(), s, false)) {
        console.log(`[${ts()}] [定时] ${s.name || s.id} 今日非结束对应生效日，跳过`);
        return;
      }
      const macList = s.global ? (lastState?.onlineDevices || []).map(d => d.mac) : s.devices.map(d => d.mac);
      console.log(`[${ts()}] [定时] ${s.name || s.id} 结束 (${s.endTime})，${macList.length} 台`);
      macList.forEach(mac => reconcileDevice(mac, { force: true }).catch(() => {}));
    });

    tasks[s.id] = { start: startTask, stop: stopTask };
  });
  console.log(`[${ts()}] [定时] 已加载 ${Object.keys(tasks).length} 条策略`);
}
rebuildCron();

app.get('/api/schedules', (req, res) => res.json({ ok: true, schedules }));
app.post('/api/schedules', async (req, res) => {
  const { name, devices, down, up, startTime, endTime, enabled, weekdays, global } = req.body;
  const isGlobal = !!global;
  if (!isGlobal && (!Array.isArray(devices) || !devices.length)) {
    return res.status(400).json({ ok: false, error: '需要至少一台设备或开启全局' });
  }
  if (!startTime || !endTime) return res.status(400).json({ ok: false, error: '缺少起止时间' });
  if ((Number(down) || 0) <= 0 && (Number(up) || 0) <= 0) {
    return res.status(400).json({ ok: false, error: '上下行不能都为 0' });
  }
  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(name || '').trim(),
    global: isGlobal,
    devices: isGlobal ? [] : devices.map(d => ({ mac: displayMac(normMac(d.mac)), hostname: d.hostname || '' })),
    down: Number(down) || 0, up: Number(up) || 0,
    startTime, endTime,
    weekdays: sanitizeWeekdays(weekdays),
    enabled: enabled !== false,
    createdAt: new Date().toISOString(),
  };
  schedules.push(item);
  saveSchedules(); rebuildCron();
  reconcileAll().catch(() => {});
  res.json({ ok: true, schedule: item });
});
app.put('/api/schedules/:id', (req, res) => {
  const idx = schedules.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, error: '策略不存在' });
  const s = schedules[idx];
  const b = req.body || {};
  if (b.name !== undefined) s.name = String(b.name || '').trim();
  if (b.global !== undefined) s.global = !!b.global;
  if (Array.isArray(b.devices) && b.devices.length) {
    s.devices = b.devices.map(d => ({ mac: displayMac(normMac(d.mac)), hostname: d.hostname || '' }));
  }
  if (b.down !== undefined) s.down = Number(b.down) || 0;
  if (b.up !== undefined) s.up = Number(b.up) || 0;
  if (b.startTime) s.startTime = b.startTime;
  if (b.endTime) s.endTime = b.endTime;
  if (b.weekdays !== undefined) s.weekdays = sanitizeWeekdays(b.weekdays);
  if (b.enabled !== undefined) s.enabled = !!b.enabled;
  if (s.global) s.devices = [];
  saveSchedules(); rebuildCron();
  reconcileAll().catch(() => {});
  res.json({ ok: true, schedule: s });
});
app.delete('/api/schedules/:id', (req, res) => {
  const idx = schedules.findIndex(s => s.id === req.params.id);
  if (idx < 0) return res.status(404).json({ ok: false, error: '策略不存在' });
  schedules.splice(idx, 1);
  saveSchedules(); rebuildCron();
  reconcileAll().catch(() => {});
  res.json({ ok: true });
});

app.get('/api/plans', (req, res) => res.json({ ok: true, plans }));
/* 人员清单（供前端按人设置套餐） */
app.get('/api/people', (req, res) => res.json({ ok: true, people: (cfg.people || []).map(r => r.person) }));
app.post('/api/plans', async (req, res) => {
  const { name, devices, person, down, up, startDate, endDate, enabled } = req.body;
  const personName = String(person || '').trim();
  const hasDevices = Array.isArray(devices) && devices.length > 0;
  if (!personName && !hasDevices) {
    return res.status(400).json({ ok: false, error: '按人套餐需填人员，按设备套餐需至少一台设备' });
  }
  if ((Number(down) || 0) <= 0 && (Number(up) || 0) <= 0) {
    return res.status(400).json({ ok: false, error: '上下行不能都为 0' });
  }
  const item = {
    id: 'plan_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(name || '').trim(),
    person: personName,
    devices: hasDevices ? devices.map(d => ({ mac: displayMac(normMac(d.mac)), hostname: d.hostname || '' })) : [],
    down: Number(down) || 0, up: Number(up) || 0,
    startDate: startDate || '', endDate: endDate || '',
    enabled: enabled !== false,
    createdAt: new Date().toISOString(),
  };
  plans.push(item); savePlans();
  console.log(`[${ts()}] [Plan] 新增${personName ? '（按人：' + personName + '）' : ''}: ${item.name || '未命名'}`);
  reconcileAll().catch(() => {});
  res.json({ ok: true, plan: item });
});
app.put('/api/plans/:id', (req, res) => {
  const idx = plans.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, error: '套餐不存在' });
  const p = plans[idx];
  const b = req.body || {};
  if (b.name !== undefined) p.name = String(b.name || '').trim();
  /* ★ 模式切换：person 非空 → 按人；person 为空串 + 有设备 → 按设备 */
  if (b.person !== undefined) {
    const personName = String(b.person || '').trim();
    const hasDevices = Array.isArray(b.devices) && b.devices.length > 0;
    if (!personName && !hasDevices && b.devices !== undefined) {
      return res.status(400).json({ ok: false, error: '按人套餐需填人员，按设备套餐需至少一台设备' });
    }
    p.person = personName;
  }
  if (Array.isArray(b.devices) && b.devices.length) {
    p.devices = b.devices.map(d => ({ mac: displayMac(normMac(d.mac)), hostname: d.hostname || '' }));
  }
  if (b.down !== undefined) p.down = Number(b.down) || 0;
  if (b.up !== undefined) p.up = Number(b.up) || 0;
  if (b.startDate !== undefined) p.startDate = b.startDate;
  if (b.endDate !== undefined) p.endDate = b.endDate;
  if (b.enabled !== undefined) p.enabled = !!b.enabled;
  savePlans();
  console.log(`[${ts()}] [Plan] 更新${p.person ? '（按人：' + p.person + '）' : ''}: ${p.name || p.id}`);
  reconcileAll().catch(() => {});
  res.json({ ok: true, plan: p });
});
app.delete('/api/plans/:id', (req, res) => {
  const idx = plans.findIndex(p => p.id === req.params.id);
  if (idx < 0) return res.status(404).json({ ok: false, error: '套餐不存在' });
  plans.splice(idx, 1);
  savePlans();
  reconcileAll().catch(() => {});
  res.json({ ok: true });
});

/* ============================================================
   ★ 游戏时段
   ============================================================ */
app.get('/api/game/sessions', (req, res) => {
  const now = Date.now();
  const list = gameSessions
    .filter(g => g.endTs > now - 60000)
    .sort((a, b) => a.startTs - b.startTs);
  res.json({
    ok: true,
    now,
    sessions: list.map(g => ({
      ...g,
      active: g.enabled && now >= g.startTs && now < g.endTs,
      pending: g.enabled && now < g.startTs,
    })),
  });
});

app.post('/api/game/sessions', async (req, res) => {
  const { person, devices, type, startTs, endTs, name } = req.body || {};

  if (!Array.isArray(devices) || !devices.length) {
    return res.status(400).json({ ok: false, error: '缺少申请人设备' });
  }
  if (type !== 1 && type !== 2) {
    return res.status(400).json({ ok: false, error: '无效的加速类型' });
  }
  const startNum = Number(startTs);
  const endNum = Number(endTs);
  if (!startNum || !endNum || endNum <= startNum) {
    return res.status(400).json({ ok: false, error: '时间无效' });
  }
  if (endNum - startNum > 2 * 3600 * 1000) {
    return res.status(400).json({ ok: false, error: '单次最长 2 小时' });
  }

  /* 限速值取自 config.game.types（单一事实源），改配置即生效；兜底 80/18、70/15 */
  const gt = (cfg.game && cfg.game.types) || {};
  const down = Number(gt[type] && gt[type].down) || (type === 1 ? 80 : 70);
  const up   = Number(gt[type] && gt[type].up) || (type === 1 ? 18 : 15);

  const item = {
    id: 'game_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    person: String(person || ''),
    devices: devices.map(d => ({
      mac: displayMac(normMac(d.mac)),
      hostname: d.hostname || '',
    })),
    type, down, up,
    startTs: startNum,
    endTs: endNum,
    name: String(name || (type === 2 ? '尊享游戏加速' : '会员游戏加速')),
    enabled: true,
    createdAt: new Date().toISOString(),
  };

  gameSessions.push(item);
  saveGameSessions();

  console.log(`[${ts()}] [GameSession] 新增: ${item.person} ${item.name} ` +
    `${fmtClock(item.startTs)}-${fmtClock(item.endTs)} ` +
    `(${item.devices.length} 台) → 全网限 ${item.down}/${item.up} Mbps`);

  reconcileAll().catch(() => {});

  res.json({ ok: true, session: item });
});

app.delete('/api/game/sessions/:id', async (req, res) => {
  const idx = gameSessions.findIndex(g => g.id === req.params.id);
  if (idx < 0) return res.status(404).json({ ok: false, error: '不存在' });
  const removed = gameSessions.splice(idx, 1)[0];
  saveGameSessions();
  console.log(`[${ts()}] [GameSession] 删除: ${removed.person} ${removed.name}`);
  reconcileAll().catch(() => {});
  res.json({ ok: true });
});

/* ★ 撤回接口：供 3000 调用，返回被删 session 让 3000 回退配额 */
app.post('/api/game/revoke/:id', async (req, res) => {
  const idx = gameSessions.findIndex(g => g.id === req.params.id);
  if (idx < 0) return res.status(404).json({ ok: false, error: '不存在' });
  const removed = gameSessions.splice(idx, 1)[0];
  saveGameSessions();
  console.log(`[${ts()}] [GameSession] 撤回: ${removed.person} ${removed.name} ` +
    `${fmtClock(removed.startTs)}-${fmtClock(removed.endTs)}`);
  reconcileAll().catch(() => {});
  res.json({ ok: true, session: removed });
});

/* 每分钟清理过期 session */
setInterval(() => {
  const now = Date.now();
  const before = gameSessions.length;
  gameSessions = gameSessions.filter(g => now < g.endTs + 60 * 1000);
  if (gameSessions.length !== before) {
    saveGameSessions();
    console.log(`[${ts()}] [GameSession] 清理 ${before - gameSessions.length} 条过期记录`);
    reconcileAll().catch(() => {});
  }
}, 60 * 1000);

/* 定时全量仲裁 */
setInterval(() => {
  if (bridge) reconcileAll().catch(e => console.warn(`[${ts()}] [定时仲裁] 失败:`, e.message));
}, 10 * 1000);

/* 只监听本机回环：QoS 仲裁服务不对局域网开放 */
server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error(`[${ts()}] 端口 ${PORT} 已被占用，退出（hub 会自动重试）`); process.exit(1); }
  throw err;
});
server.listen(PORT, '127.0.0.1', () => {
  const now = Date.now();
  const activeGames = gameSessions.filter(g => g.enabled && now >= g.startTs && now < g.endTs).length;
  const pendingGames = gameSessions.filter(g => g.enabled && now < g.startTs).length;

  console.log(`[${ts()}] ✅ QOS 管理服务已启动：http://localhost:${PORT}`);
  console.log(`[${ts()}]    定时 ${schedules.length} 条 | 套餐 ${plans.length} 条 | 手动 ${Object.keys(manual).length} 台`);
  console.log(`[${ts()}]    游戏时段 ${gameSessions.length} 条 (进行中 ${activeGames}, 待生效 ${pendingGames})`);
  console.log(`[${ts()}]    单位换算: 1 Mbps = ${KBPS_PER_MBPS} KB/s`);
});