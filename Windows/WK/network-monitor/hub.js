'use strict';

/* ============================================================
   中心枢纽 hub
   ------------------------------------------------------------
   1. 一条命令拉起 / 守护全部服务（崩溃自动重启）
   2. 本地端口面板：每个服务的端口、链接、状态、日志
   3. 统一桥接入口 ws://127.0.0.1:<hubPort>/bridge
      油猴脚本只连这一个地址，hub 按消息类型分发给各服务
   ============================================================ */

const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, execFile } = require('child_process');
const { exec } = require('child_process');
const { WebSocketServer, WebSocket } = require('ws');

const { cfg, ROOT, DATA_DIR, PUBLIC_DIR, CONFIG_FILE, ensureDataDir } = require('./lib/config');
const U = require('./lib/util');

const HUB_PORT = Number(cfg.hubPort) || 3006;

/* 停止 / 重启类操作需要密码（与后台管理 3002 同一套：不区分大小写，连错 5 次锁 5 分钟） */
const ADMIN_PASSWORD = String(cfg.adminPassword || 'FX666').trim();
const PROTECTED_ACTIONS = { stop: 1, restart: 1, shutdown: 1 };
const PWD_FAIL_MAX = 5;
const PWD_LOCK_MS = 5 * 60 * 1000;
const pwdAttempts = new Map();
function verifyPassword(clientKey, password) {
  const r = pwdAttempts.get(clientKey);
  if (r && r.lockUntil) {
    if (Date.now() < r.lockUntil) {
      return { ok: false, error: '密码错误次数过多，请 ' + Math.ceil((r.lockUntil - Date.now()) / 1000) + ' 秒后再试' };
    }
    pwdAttempts.delete(clientKey);
  }
  const provided = String(password || '').trim();
  if (!provided) return { ok: false, error: '请输入密码' };
  if (provided.toUpperCase() !== ADMIN_PASSWORD.toUpperCase()) {
    let rec = r || { count: 0, lockUntil: 0 };
    pwdAttempts.set(clientKey, rec);
    rec.count++;
    if (rec.count >= PWD_FAIL_MAX) rec.lockUntil = Date.now() + PWD_LOCK_MS;
    const left = Math.max(0, PWD_FAIL_MAX - rec.count);
    return { ok: false, error: left > 0 ? '密码错误（剩 ' + left + ' 次机会）' : '密码错误次数过多，请 5 分钟后再试' };
  }
  pwdAttempts.delete(clientKey);
  return { ok: true };
}

const FILE = {
  dashboard: 'services/dashboard.js',
  stats: 'services/stats.js',
  admin: 'services/admin.js',
  unicom: 'services/unicom.js',
  qos: 'services/qos.js',
  usage: 'services/usage.js',
  geomap: 'services/geomap.js',
  screen: 'services/screen.js',
};
/* 桥接消息要转发到的服务（端口取自 config） */
const BRIDGE_UPSTREAMS = ['dashboard', 'admin', 'qos'];
const QOS_ACTIONS = { qos_limit: 'qos', qos_clear: 'qos', add_to_blacklist: 'admin', remove_from_blacklist: 'admin' };

const LOG_RING = 500;
const startedAt = Date.now();
let shuttingDown = false;

const log = msg => console.log('[' + U.clock() + '] ' + msg);

/* ============================================================
   服务注册表
   ============================================================ */
const services = new Map();
for (const id of Object.keys(FILE)) {
  const c = cfg.services[id] || {};
  services.set(id, {
    id, name: c.name || id, desc: c.desc || '', port: Number(c.port) || 0,
    enabled: c.enabled !== false, file: FILE[id],
    proc: null, state: 'stopped', startedAt: 0, restarts: 0,
    lastExit: null, backoff: 3000, restartTimer: null, stopTimer: null,
    portOpen: false, portRtt: null, logs: [],
  });
}

/* ============================================================
   日志：内存环形缓冲 + 按天文件
   写盘策略：缓冲 3 秒批量 append（减少高频小写入对 SSD 的 syscall 压力）
   ============================================================ */
const sseClients = new Set();
function broadcast(event, data) {
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of sseClients) { try { res.write(payload); } catch (e) { sseClients.delete(res); } }
}

function pruneLogs() {
  const dir = path.join(DATA_DIR, 'logs');
  const cutoff = Date.now() - 14 * 86400000;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) continue;
      if (new Date(name + 'T00:00:00').getTime() < cutoff) {
        fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      }
    }
  } catch (e) {}
}

/* 日志写缓冲：按服务聚合，3 秒一次批量追加 */
const logBuffers = new Map();
let logFlushTimer = null;
function scheduleLogFlush() {
  if (logFlushTimer) return;
  logFlushTimer = setTimeout(() => {
    logFlushTimer = null;
    flushAllLogs(false);
  }, 3000);
  logFlushTimer.unref();
}
function flushAllLogs(sync) {
  for (const [id, lines] of logBuffers) {
    if (!lines.length) continue;
    logBuffers.set(id, []);
    const dir = U.ensureDataDir('logs', U.localDate());
    const text = lines.join('');
    if (sync) { try { fs.appendFileSync(path.join(dir, id + '.log'), text); } catch (e) {} }
    else fs.appendFile(path.join(dir, id + '.log'), text, () => {});
  }
}
function pushLog(id, stream, line) {
  const s = services.get(id);
  if (!s) return;
  const text = String(line).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
  if (!text.trim()) return;
  const entry = { t: Date.now(), s: stream, line: text };
  s.logs.push(entry);
  if (s.logs.length > LOG_RING) s.logs.shift();
  broadcast('log', { id, ...entry });
  let buf = logBuffers.get(id);
  if (!buf) { buf = []; logBuffers.set(id, buf); }
  buf.push('[' + U.clock() + '] ' + text + '\n');
  scheduleLogFlush();
}

function attachOutput(id, proc) {
  for (const [stream, src] of [['o', proc.stdout], ['e', proc.stderr]]) {
    let buf = '';
    src.setEncoding('utf8');
    src.on('data', chunk => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        pushLog(id, stream, buf.slice(0, idx));
        buf = buf.slice(idx + 1);
      }
    });
    src.on('end', () => { if (buf) pushLog(id, stream, buf); });
  }
}

/* ============================================================
   进程管理
   ============================================================ */
async function startService(id, reason) {
  const s = services.get(id);
  if (!s || !s.enabled) return;
  if (s.proc) return;
  if (s.state === 'starting') return; // 孤儿清理等待期间防重入
  if (s.restartTimer) { clearTimeout(s.restartTimer); s.restartTimer = null; }

  s.state = 'starting';
  log('启动 ' + s.name + (reason ? '（' + reason + '）' : ''));
  pushLog(id, 'o', '── hub 启动服务 ──');

  /* 启动前先检查端口：被本服务的孤儿进程占着就先清理，避免 EADDRINUSE 死循环 */
  if (s.port && (await checkPort(s.port)).open) {
    await reclaimPort(id, s.port, s.file);
  }

  const proc = fork(path.join(ROOT, s.file), [], {
    cwd: ROOT, silent: true, windowsHide: true,
    env: Object.assign({}, process.env, { NETMON_SERVICE: id }),
  });
  s.proc = proc;
  s.startedAt = Date.now();
  s.portOpen = false;

  attachOutput(id, proc);

  /* 稳定运行 60 秒后清零退避和重启计数 */
  const stableTimer = setTimeout(() => { s.backoff = 3000; s.restarts = 0; }, 60000);
  stableTimer.unref();

  proc.on('exit', (code, signal) => {
    clearTimeout(stableTimer);
    s.proc = null;
    s.portOpen = false;
    s.lastExit = { code, signal, at: Date.now() };
    const stopped = s.state === 'stopping';
    s.state = 'stopped';
    if (stopped || shuttingDown) {
      log(s.name + ' 已停止');
      return;
    }
    s.restarts++;
    log('⚠ ' + s.name + ' 意外退出（code=' + code + (signal ? ' signal=' + signal : '') + '），' +
        Math.round(s.backoff / 1000) + ' 秒后第 ' + s.restarts + ' 次重启');
    pushLog(id, 'e', '⚠ 进程意外退出（code=' + code + '），' + Math.round(s.backoff / 1000) + ' 秒后重启');
    s.restartTimer = setTimeout(() => { s.restartTimer = null; startService(id, '自动重启'); }, s.backoff);
    s.backoff = Math.min(s.backoff * 2, 60000);
  });
}

function stopService(id) {
  const s = services.get(id);
  if (!s || !s.proc) return;
  if (s.restartTimer) { clearTimeout(s.restartTimer); s.restartTimer = null; }
  s.state = 'stopping';
  pushLog(id, 'o', '── hub 停止服务 ──');
  try { s.proc.send({ type: 'stop' }); } catch (e) {}
  /* 3 秒内没自己退出就强杀 */
  const proc = s.proc;
  s.stopTimer = setTimeout(() => { try { proc.kill(); } catch (e) {} }, 3000);
  proc.on('exit', () => { if (s.stopTimer) { clearTimeout(s.stopTimer); s.stopTimer = null; } });
}

function control(id, action) {
  if (id === '__hub') {
    if (action === 'shutdown') { setTimeout(shutdown, 100); return { ok: true }; }
    if (action === 'restart') { relaunchHub(); return { ok: true }; }
    return { ok: false, error: '未知操作' };
  }
  const s = services.get(id);
  if (!s) return { ok: false, error: '未知服务: ' + id };
  if (!s.enabled && action !== 'start') return { ok: false, error: '该服务已在 config.json 里禁用' };
  if (action === 'start') {
    if (s.proc) return { ok: false, error: '已在运行' };
    startService(id, '手动');
  } else if (action === 'stop') {
    if (!s.proc) return { ok: false, error: '未在运行' };
    stopService(id);
  } else if (action === 'restart') {
    if (s.proc) stopService(id);
    let waited = 0;
    const wait = setInterval(() => {
      waited += 200;
      if (!s.proc) { clearInterval(wait); startService(id, '手动重启'); }
      else if (waited >= 30000) { clearInterval(wait); log('⚠ 重启超时：' + s.name + ' 旧进程 30 秒未退出，放弃自动拉起，请手动检查'); }
    }, 200);
  } else return { ok: false, error: '未知操作' };
  return { ok: true };
}

/* 重启 hub 自身：先安排一个独立的延迟拉起进程（等旧进程释放端口后再启动），
   再走 shutdown —— 否则新旧进程抢端口，新 hub 直接 EADDRINUSE 退出 */
function relaunchHub() {
  shutdown();
  const cmd = `powershell -NoProfile -Command "Start-Sleep 6; Start-Process node -ArgumentList 'hub.js','--no-open' -WorkingDirectory '${ROOT}' -WindowStyle Hidden"`;
  exec(cmd, { detached: true, windowsHide: true }).unref();
  log('将在 6 秒后自动重启 hub');
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('正在停止全部服务…');
  closeUpstreams();
  flushAllLogs(true); // 停机前把日志缓冲同步落盘
  for (const id of services.keys()) stopService(id);
  setTimeout(() => {
    flushAllLogs(true);
    for (const s of services.values()) {
      if (s.proc) { try { s.proc.kill(); } catch (e) {} }
    }
    process.exit(0);
  }, 3500).unref();
}

/* ============================================================
   端口健康检查
   ============================================================ */
/* 端口被"同一服务的孤儿进程"占用时清理掉，否则新实例必然 EADDRINUSE 崩溃、
   陷入无限重启（状态永远显示"已停止"，而页面其实是孤儿在提供服务）。
   只杀命令行里包含本服务文件名的进程，绝不碰无关进程。 */
function psQuery(cmd) {
  return new Promise(resolve => {
    execFile('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true }, (err, stdout) => {
      resolve(stdout ? String(stdout).trim() : '');
    });
  });
}

async function reclaimPort(id, port, serviceFile) {
  const s = services.get(id);
  const out = await psQuery(
    `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess) | Sort-Object -Unique`
  );
  const pids = [...new Set(out.split(/[\r\n,]+/).map(x => Number(x.trim())).filter(n => n > 0 && n !== process.pid))];
  for (const pid of pids) {
    if (s && s.proc && s.proc.pid === pid) continue;
    const cl = await psQuery(
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty CommandLine) -join ' '`
    );
    if (!cl || !cl.includes(path.basename(serviceFile))) {
      log('端口 ' + port + ' 被无关进程 PID ' + pid + ' 占用，不处理');
      return;
    }
    log('端口 ' + port + ' 被孤儿进程 PID ' + pid + '（上次遗留的 ' + path.basename(serviceFile) + '）占用，清理中…');
    pushLog(id, 'e', '⚠ 端口被孤儿进程 PID ' + pid + ' 占用，hub 已清理');
    try { process.kill(pid, 'SIGKILL'); }
    catch (e) { exec('taskkill /PID ' + pid + ' /T /F', { windowsHide: true }, () => {}); }
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 200));
      if (!(await checkPort(port)).open) { log('端口 ' + port + ' 已释放'); return; }
    }
    log('端口 ' + port + ' 等待释放超时，本次启动可能仍会失败');
  }
}

function checkPort(port) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const sock = new net.Socket();
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve({ open: ok, rtt: ok ? Date.now() - t0 : null });
    };
    sock.setTimeout(800);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    try { sock.connect(port, '127.0.0.1'); } catch (e) { finish(false); }
  });
}

let probing = false;
async function probePorts() {
  if (probing) return;
  probing = true;
  try {
    await Promise.all(Array.from(services.values()).map(async s => {
      if (!s.port) { s.portOpen = false; s.portRtt = null; return; }
      const r = await checkPort(s.port);
      s.portOpen = r.open;
      s.portRtt = r.rtt;
    }));
  } finally { probing = false; }
}

/* ============================================================
   统一桥接入口
   ============================================================ */
const bridge = {
  client: null,            // 当前生效的那条脚本连接（多条并存时取最新，断开后自动回落到其余连接）
  clients: new Set(),
  connectedAt: 0,
  lastSeen: 0,
  info: null,
  rx: 0, tx: 0,
  lastReport: 0,           // 最近一次收到 tenda_raw / state_report 的时刻（真正拿到路由器数据）
  lastNudgeAt: 0,          // 最近一次向脚本发 request_state 自救指令的时刻
  login: { state: 'none', label: '未接入', detail: '等待桥接脚本连接' },
  upstreams: new Map(),    // 服务 id -> { ws, timer, retries }
  graceTimer: null,
};

/* ============================================================
   路由器后台在线检测：管理页是否真正登录上了
   ------------------------------------------------------------
   桥接 WS 连着 ≠ 已登录（脚本停在登录页时照样连 hub）。
   判定依据两条：
     1. 哥哥科技脚本的面板里有没有设备数据（脚本心跳里的 info.gege）
     2. 桥接脚本最近 LOGIN_STALE_MS 内有没有采集到路由器数据（lastReport）
   ============================================================ */
const LOGIN_STALE_MS = 10 * 1000;
const LOGIN_GRACE_MS = 5 * 1000;
const BEAT_STALE_MS = 15 * 1000;   // 心跳（5s 一次）超过 15 秒没来 → 标签页可能被冻结
const NUDGE_INTERVAL_MS = 30 * 1000; // 数据中断时向脚本发 request_state 的最小间隔

function evalRouterLogin(now) {
  if (!bridge.client) return { state: 'none', label: '未接入', detail: '等待桥接脚本连接' };
  const info = bridge.info || {};
  const gege = info.gege;
  let gegeTxt = '';
  if (gege) {
    if (gege.devices > 0) gegeTxt = '哥哥科技 ' + gege.devices + ' 台设备';
    else if (!gege.installed) gegeTxt = '未装脚本';
    else if (!gege.panel) gegeTxt = '面板未打开';
    else gegeTxt = '脚本无数据';
  }
  const fresh = bridge.lastReport && now - bridge.lastReport < LOGIN_STALE_MS;
  if (fresh) {
    return { state: 'online', label: '已登录', detail: gegeTxt ? gegeTxt + ' · 采集正常' : '采集正常' };
  }
  if (!bridge.lastReport && bridge.connectedAt && now - bridge.connectedAt < LOGIN_GRACE_MS) {
    return { state: 'checking', label: '检测中', detail: gegeTxt || '等待首次采集' };
  }
  if (!bridge.lastSeen) {
    return { state: 'checking', label: '检测中', detail: '等待首次心跳' };
  }
  const why = info.onLoginPage ? '停在登录页' : (info.loggedIn === false ? '管理页会话失效' : '无数据上报');
  /* 心跳活着 + 脚本自认已登录 + 数据停 = 采集管道卡死（不是未登录）。
     单独给一个 stale 态，避免误报"未登录"，并提示自动恢复中 */
  const beatAlive = bridge.lastSeen && now - bridge.lastSeen < BEAT_STALE_MS;
  if (beatAlive && !info.onLoginPage && info.loggedIn !== false) {
    const age = bridge.lastReport ? Math.round((now - bridge.lastReport) / 1000) : Math.round((now - bridge.connectedAt) / 1000);
    let d = '数据中断 ' + age + 's · 自动重采中，持续未恢复请刷新路由器页面';
    if (info.lastError) d += '（' + String(info.lastError).slice(0, 40) + '）';
    else if (gegeTxt) d += ' · ' + gegeTxt;
    return { state: 'stale', label: '数据中断', detail: d };
  }
  if (!beatAlive && !info.onLoginPage && info.loggedIn !== false) {
    return { state: 'offline', label: '未登录', detail: '心跳丢失，路由器页面可能被冻结' + (gegeTxt ? ' · ' + gegeTxt : '') };
  }
  return { state: 'offline', label: '未登录', detail: gegeTxt ? why + ' · ' + gegeTxt : why };
}

function checkRouterLogin() {
  const now = Date.now();
  const next = evalRouterLogin(now);
  const prev = bridge.login;
  if (next.state !== prev.state) {
    if (next.state === 'online') log('✅ 路由器后台已登录（' + next.detail + '）');
    else if (next.state === 'stale') log('⚠ 路由器数据中断：' + next.detail);
    else if (next.state === 'offline') log('⚠ 路由器后台未登录：' + next.detail);
    else if (next.state === 'none') log('路由器后台检测停止：桥接脚本未接入');
  }
  /* 数据中断自救：让脚本强制重泵一次（脚本侧 pump(true) 绕过 busy 锁），
     30 秒一次，避免对页面接口施加压力 */
  if (next.state === 'stale' && bridge.client && now - bridge.lastNudgeAt > NUDGE_INTERVAL_MS) {
    bridge.lastNudgeAt = now;
    if (U.safeSend(bridge.client, { type: 'request_state' })) bridge.tx++;
  }
  bridge.login = next;
}

function sendUpstream(id, msg) {
  const up = bridge.upstreams.get(id);
  if (up && up.ws && up.ws.readyState === WebSocket.OPEN && U.safeSend(up.ws, msg)) { bridge.tx++; return true; }
  const st = up && up.ws ? ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'][up.ws.readyState] : 'no-ws';
  console.log('[' + U.clock() + '] [hub] sendUpstream(' + id + ') 失败 msg=' + msg.type + ' ws=' + st);
  /* 连接已死却还挂在 map 里 → 丢掉这条消息，并触发重连 */
  if (up && (!up.ws || up.ws.readyState > WebSocket.CONNECTING)) {
    if (up.timer) clearTimeout(up.timer);
    if (up.ws) { try { up.ws.terminate(); } catch (e) {} }
    bridge.upstreams.delete(id);
    const s = services.get(id);
    if (s && s.enabled && s.port) {
      const up2 = { ws: null, timer: null, retries: 0 };
      bridge.upstreams.set(id, up2);
      connectUpstream(id, up2);
    }
  }
  return false;
}

function connectUpstream(id, up) {
  const s = services.get(id);
  const connect = () => {
    if (bridge.upstreams.get(id) !== up) return;
    if (!services.get(id).proc) { up.timer = setTimeout(connect, 2000); return; }
    const ws = new WebSocket('ws://127.0.0.1:' + s.port + '/bridge');
    up.ws = ws;
    ws.on('open', () => {
      up.retries = 0;
      console.log('[' + U.clock() + '] [hub] 上游已连接 ' + s.name + ':' + s.port);
      pushLog(id, 'o', '[hub] 桥接已接入 ' + s.name);
    });
    ws.on('message', raw => {
      /* 服务 → 脚本：request_state / ping / action 原样转发 */
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
      if (U.safeSend(bridge.client, msg)) bridge.tx++;
    });
    ws.on('close', () => {
      up.ws = null;
      if (bridge.upstreams.get(id) !== up) return;
      up.retries++;
      up.timer = setTimeout(connect, 2000);
    });
    ws.on('error', () => { try { ws.terminate(); } catch (e) {} });
  };
  connect();
}

function openUpstreams() {
  if (bridge.graceTimer) { clearTimeout(bridge.graceTimer); bridge.graceTimer = null; }
  /* 清掉上一轮留下的死连接条目，让每个上游都能重建 */
  for (const [id, up] of Array.from(bridge.upstreams)) {
    if (!up.ws || up.ws.readyState > WebSocket.CONNECTING) {
      if (up.timer) clearTimeout(up.timer);
      bridge.upstreams.delete(id);
    }
  }
  for (const id of BRIDGE_UPSTREAMS) {
    const s = services.get(id);
    if (!s.enabled || !s.port) continue;
    if (bridge.upstreams.has(id)) continue;
    const up = { ws: null, timer: null, retries: 0 };
    bridge.upstreams.set(id, up);
    connectUpstream(id, up);
  }
}

function closeUpstreams() {
  for (const [, up] of bridge.upstreams) {
    if (up.timer) clearTimeout(up.timer);
    if (up.ws) { try { up.ws.terminate(); } catch (e) {} }
  }
  bridge.upstreams.clear();
}

function routeFromScript(msg) {
  const d = msg.data;
  if (msg.type === 'tenda_raw') { bridge.lastReport = Date.now(); sendUpstream('dashboard', msg); return; }
  if (msg.type === 'state_report') {
    bridge.lastReport = Date.now();
    if (Array.isArray(d && d.qosList)) sendUpstream('qos', msg);
    if (d && (Array.isArray(d.items) || 'enabled' in d)) sendUpstream('admin', msg);
    return;
  }
  if (msg.type === 'pong') { sendUpstream('qos', msg); return; }
  if (msg.type === 'action_result' || msg.type === 'log') {
    const target = QOS_ACTIONS[msg.action];
    if (target) { sendUpstream(target, msg); return; }
    sendUpstream('admin', msg);
    sendUpstream('qos', msg);
    return;
  }
  if (msg.type === 'hello') {
    bridge.info = msg.info || {};
    bridge.connectedAt = Date.now();
    bridge.lastReport = 0;
    log('✅ 桥接脚本已连接' + (bridge.info.router ? '（' + bridge.info.router + '）' : ''));
    return;
  }
  if (msg.type === 'bridge_heartbeat') { bridge.info = msg.info || bridge.info; return; }
}
/* 每条连接各自记一份脚本信息，当前连接断开回落到其它连接时用 */
function rememberInfo(ws, msg) {
  if (msg.type === 'hello' || msg.type === 'bridge_heartbeat') ws._nmInfo = msg.info || ws._nmInfo;
}

function handleBridge(ws) {
  bridge.clients.add(ws);
  bridge.client = ws;
  bridge.lastReport = 0;
  openUpstreams();
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    bridge.lastSeen = Date.now();
    bridge.rx++;
    /* 桥接消息处理绝不能把 hub 带崩：这里出错只记日志 */
    try {
      if (msg.type === 'hello') ws._nmConnectedAt = Date.now();
      rememberInfo(ws, msg);
      routeFromScript(msg);
    } catch (e) { log('⚠ 桥接消息处理异常: ' + (e && e.message)); }
  });
  ws.on('close', () => {
    bridge.clients.delete(ws);
    if (bridge.client !== ws) return;
    const next = bridge.clients.values().next().value;
    if (next) {
      /* 还有别的脚本连接（比如另一个路由器标签页）→ 直接切过去，不停桥接 */
      bridge.client = next;
      bridge.connectedAt = next._nmConnectedAt || Date.now();
      bridge.info = next._nmInfo || bridge.info;
      bridge.lastReport = 0;   // 新连接是否已登录由它自己接下来的上报决定
      log('桥接脚本已切换到另一条连接');
      return;
    }
    bridge.client = null;
    log('⚠ 桥接脚本已断开');
    /* 留 5 秒缓冲：脚本快速重连时不折腾各服务的桥接状态 */
    bridge.graceTimer = setTimeout(() => {
      bridge.graceTimer = null;
      if (!bridge.client) closeUpstreams();
    }, 5000);
  });
  ws.on('error', () => { try { ws.terminate(); } catch (e) {} });
}

/* ============================================================
   HTTP
   ============================================================ */
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const it of list || []) if (it.family === 'IPv4' && !it.internal) out.push(it.address);
  }
  return out;
}

function snapshot() {
  const now = Date.now();
  return {
    hub: { port: HUB_PORT, startedAt, uptimeSec: Math.round((now - startedAt) / 1000), pid: process.pid, version: require('./package.json').version },
    config: CONFIG_FILE,
    lan: lanAddresses(),
    bridge: {
      connected: !!bridge.client,
      connectedSec: bridge.client && bridge.connectedAt ? Math.round((now - bridge.connectedAt) / 1000) : 0,
      lastSeenAgoSec: bridge.lastSeen ? Math.round((now - bridge.lastSeen) / 1000) : null,
      info: bridge.info, rx: bridge.rx, tx: bridge.tx,
      lastReportAgoSec: bridge.lastReport ? Math.round((now - bridge.lastReport) / 1000) : null,
      login: bridge.login,
      upstreams: Array.from(bridge.upstreams.keys()).map(id => {
        const up = bridge.upstreams.get(id);
        return { id, name: services.get(id).name, connected: !!(up.ws && up.ws.readyState === WebSocket.OPEN) };
      }),
    },
    services: Array.from(services.values()).map(s => ({
      id: s.id, name: s.name, desc: s.desc, port: s.port, enabled: s.enabled,
      state: s.proc ? (s.port && !s.portOpen ? 'starting' : 'running') : 'stopped',
      pid: s.proc ? s.proc.pid : null,
      uptimeSec: s.proc ? Math.round((now - s.startedAt) / 1000) : 0,
      restarts: s.restarts, lastExit: s.lastExit,
      portOpen: s.port ? s.portOpen : null, portRtt: s.portRtt,
    })),
  };
}

function serveFile(res, file, headers) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 Not Found'); }
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }, headers || {}));
    res.end(data);
  });
}

function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  sseClients.add(res);
  res.write('event: status\ndata: ' + JSON.stringify(snapshot()) + '\n\n');
  const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 15000);
  req.on('close', () => { clearInterval(ka); sseClients.delete(res); });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (p === '/' ) return serveFile(res, path.join(PUBLIC_DIR, 'hub.html'));
  if (/^\/tampermonkey\/[\w.\-]+\.user\.js$/.test(p)) {
    const file = path.join(ROOT, 'tampermonkey', p.slice('/tampermonkey/'.length));
    return serveFile(res, file, { 'Content-Type': 'text/javascript; charset=utf-8' });
  }
  if (p === '/api/status' && req.method === 'GET') return U.sendJson(res, 200, snapshot());
  if (p === '/api/theme' && req.method === 'GET') return U.sendJson(res, 200, { ok: true, theme: U.getTheme() });
  if (p === '/api/theme' && req.method === 'POST') {
    return U.readJsonBody(req, b => { if (b && b.theme) U.setTheme(b.theme); U.sendJson(res, 200, { ok: true, theme: U.getTheme() }); });
  }
  if (p === '/api/logs' && req.method === 'GET') {
    const s = services.get(url.searchParams.get('id'));
    if (!s) return U.sendJson(res, 404, { ok: false, error: '未知服务' });
    const n = Math.min(LOG_RING, Math.max(1, parseInt(url.searchParams.get('lines') || '200', 10) || 200));
    return U.sendJson(res, 200, { ok: true, id: s.id, logs: s.logs.slice(-n) });
  }
  if (p === '/api/events') return handleEvents(req, res);
  if (p === '/api/control' && req.method === 'POST') {
    return U.readJsonBody(req, body => {
      const id = String((body && body.id) || '');
      const action = String((body && body.action) || '');
      if (PROTECTED_ACTIONS[action]) {
        const v = verifyPassword(req.socket.remoteAddress || 'unknown', body && body.password);
        if (!v.ok) {
          log('⚠ 控制操作被拒绝（密码验证失败）: ' + id + ' ' + action + ' ← ' + (req.socket.remoteAddress || ''));
          return U.sendJson(res, 403, { ok: false, reason: 'password', error: v.error });
        }
      }
      const r = body ? control(id, action) : { ok: false, error: '请求体无效' };
      setTimeout(() => broadcast('status', snapshot()), 300);
      U.sendJson(res, r.ok ? 200 : 400, r);
    });
  }
  U.sendJson(res, 404, { ok: false, error: 'not found' });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if ((req.url || '/').split('?')[0] === '/bridge') return wss.handleUpgrade(req, socket, head, ws => handleBridge(ws));
  socket.destroy();
});

/* ============================================================
   启动
   ============================================================ */
function hubRequest(pathname, body) {
  return new Promise(resolve => {
    const data = JSON.stringify(body || {});
    const req = http.request({ host: '127.0.0.1', port: HUB_PORT, path: pathname, method: 'POST', timeout: 3000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve({ ok: true }); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end(data);
  });
}

function openBrowser() {
  const url = 'http://127.0.0.1:' + HUB_PORT;
  log('本地端口面板: ' + url);
  if (process.platform === 'win32') exec('cmd /c start "" "' + url + '"', { windowsHide: true });
  else if (process.platform === 'darwin') exec('open "' + url + '"');
  else exec('xdg-open "' + url + '"');
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--stop')) {
    /* 停止 / 重启需要密码：命令行直接带上 config.json 里的 adminPassword */
    const r = await hubRequest('/api/control', { id: '__hub', action: 'shutdown', password: ADMIN_PASSWORD });
    log(!r ? '没有运行中的 hub' : r.ok ? '已通知运行中的 hub 停止' : 'hub 拒绝停止：' + (r.error || '未知错误'));
    return;
  }
  if (args.includes('--restart')) {
    const r = await hubRequest('/api/control', { id: '__hub', action: 'restart', password: ADMIN_PASSWORD });
    if (r && r.ok === false) { log('hub 拒绝重启：' + (r.error || '未知错误')); return; }
    log(r ? '已通知运行中的 hub 重启' : '没有运行中的 hub，改为直接启动');
    if (r) return;
  }
  if (args.includes('--status')) {
    const st = await new Promise(resolve => {
      http.get({ host: '127.0.0.1', port: HUB_PORT, path: '/api/status', timeout: 3000 }, res => {
        let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } });
      }).on('error', () => resolve(null));
    });
    if (!st) { log('hub 未运行'); return; }
    for (const s of st.services) {
      console.log((s.state === 'running' ? '● ' : s.state === 'starting' ? '◐ ' : '○ ') + s.name.padEnd(8, '　') +
        (s.port ? (s.port + '  ') : '   -   ') + s.state + (s.pid ? '  pid=' + s.pid : ''));
    }
    console.log('桥接: ' + (st.bridge.connected ? '已连接' : '未连接') + '   路由器后台: ' +
      (st.bridge.login ? st.bridge.login.label + '（' + st.bridge.login.detail + '）' : '未知') +
      '   面板: http://127.0.0.1:' + HUB_PORT);
    return;
  }

  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      log('端口 ' + HUB_PORT + ' 已被占用');
      if (args.includes('--open') || cfg.openBrowserOnStart) openBrowser();
      process.exit(1);
    }
    throw err;
  });

  ensureDataDir('logs');
  pruneLogs();
  setInterval(pruneLogs, 6 * 3600 * 1000).unref();

  /* 只监听本机回环：hub 面板与桥接入口不对局域网开放（手机仅访问 3000/3001/3002/3005） */
  await new Promise(resolve => server.listen(HUB_PORT, '127.0.0.1', () => resolve()));
  log('════════════════════════════════════════════');
  log('  网络监控中心已启动  pid=' + process.pid);
  log('  本地端口面板: http://127.0.0.1:' + HUB_PORT);
  log('  桥接入口:     ws://127.0.0.1:' + HUB_PORT + '/bridge');
  log('  油猴脚本:     http://127.0.0.1:' + HUB_PORT + '/tampermonkey/tenda-bridge.user.js');
  log('  配置文件:     ' + CONFIG_FILE);
  log('════════════════════════════════════════════');

  for (const id of services.keys()) {
    const s = services.get(id);
    if (s.enabled) startService(id);
    else log('跳过 ' + s.name + '（已在 config.json 禁用）');
  }

  setInterval(probePorts, 2000);
  setInterval(checkRouterLogin, 2000);
  setInterval(() => broadcast('status', snapshot()), 2000);
  /* 1Hz tick 驱动桥接脚本的数据泵：
     路由器管理页常挂在后台标签页，Chrome 会把后台页的 setInterval 修约到每分钟一次，
     但 WebSocket 消息不受定时器修约、后台实时到达 —— hub 每秒发一个 tick，
     脚本在 onmessage 里触发 pump，后台标签也能维持 1Hz 采样（否则退化成 ~1 次/分钟） */
  setInterval(() => { if (bridge.client && U.safeSend(bridge.client, { type: 'tick' })) bridge.tx++; }, 1000);

  if (args.includes('--open') || (cfg.openBrowserOnStart && !args.includes('--no-open'))) openBrowser();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
main().catch(e => { console.error(e); process.exit(1); });
