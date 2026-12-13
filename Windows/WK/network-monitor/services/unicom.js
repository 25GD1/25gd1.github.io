'use strict';

require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const http = require('http');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');

const { cfg, port: portOf } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('unicom') || 3003;
const ROOT = __dirname;
const DATA_DIR = U.ensureDataDir('unicom');

const INTERVAL_MS = Number(cfg.unicom.intervalMs) || 1000; // 每 1 秒探测一次
const RECENT_WINDOW = 60;       // 前端近 60 个点
const START_HOUR = Number(cfg.unicom.startHour) || 8;
const END_HOUR = Number(cfg.unicom.endHour) || 23;

const TCP_TIMEOUT = 1500;
const HTTP_TIMEOUT = 2000;

const TARGETS = cfg.unicom.targets;

/* ---------------- 工具 ---------------- */
const pad = n => String(n).padStart(2, '0');
const dateKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const inWindow = (d = new Date()) => d.getHours() >= START_HOUR && d.getHours() < END_HOUR;
const ensureDir = p => fs.mkdirSync(p, { recursive: true });
function atomicWrite(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/* ---------------- 探测 ---------------- */
function tcpProbe(host, port, timeoutMs) {
  return new Promise(resolve => {
    const t0 = performance.now();
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (ok, err) => {
      if (done) return;
      done = true;
      const ms = Math.round(performance.now() - t0);
      socket.destroy();
      resolve({ ok, ms: ok ? ms : null, err: err || null });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', e => finish(false, e.code || 'error'));
  });
}

function httpProbe(url, timeoutMs) {
  return new Promise(resolve => {
    const t0 = performance.now();
    let done = false;
    const finish = (ok, status, err) => {
      if (done) return;
      done = true;
      resolve({ ok, status: status || null, ms: Math.round(performance.now() - t0), err: err || null });
    };
    let req;
    try {
      req = https.request(url, {
        method: 'HEAD',
        agent: false,
        timeout: timeoutMs,
        headers: { 'User-Agent': 'ConnMonitor/1.0', 'Accept': '*/*' },
      }, res => {
        res.resume();
        finish(true, res.statusCode);
      });
      req.on('timeout', () => { req.destroy(); finish(false, null, 'timeout'); });
      req.on('error', e => finish(false, null, e.code || 'error'));
      req.end();
    } catch (e) {
      finish(false, null, e.code || 'error');
    }
  });
}

async function probeTarget(target) {
  const tcp = await tcpProbe(target.host, target.port, TCP_TIMEOUT);
  let http = { ok: false, status: null, ms: null, err: null };
  if (tcp.ok) {
    http = await httpProbe(target.url, HTTP_TIMEOUT);
  } else {
    http.err = tcp.err;
  }
  return {
    id: target.id,
    ok: tcp.ok && http.ok,
    ms: tcp.ok ? tcp.ms : null,
    tcpOk: tcp.ok,
    httpOk: http.ok,
    httpMs: http.ms,
    status: http.status,
    err: tcp.err || http.err,
  };
}

async function probeAll() {
  const now = Date.now();
  const results = await Promise.all(TARGETS.map(probeTarget));
  const r = {};
  for (const x of results) {
    r[x.id] = {
      ok: x.ok, ms: x.ms, tcpOk: x.tcpOk, httpOk: x.httpOk,
      httpMs: x.httpMs, status: x.status, err: x.err,
    };
  }
  return { t: now, r };
}

/* ---------------- 状态 ---------------- */
let summary = {};
let todayKey = dateKey();
let todayPoints = [];
let recentPoints = [];
let rawStream = null;
let busy = false;
let saveTimer = null;
let timer = null;
const sseClients = new Set();

/* ---------------- 持久化（永久保留） ---------------- */
function loadSummary() {
  const f = path.join(DATA_DIR, 'summary.json');
  try {
    if (fs.existsSync(f)) summary = JSON.parse(fs.readFileSync(f, 'utf8')) || {};
  } catch (e) {
    console.error('[summary] load failed:', e.message);
    summary = {};
  }
}

function saveSummary() {
  try {
    ensureDir(DATA_DIR);
    atomicWrite(path.join(DATA_DIR, 'summary.json'), JSON.stringify(summary));
  } catch (e) {
    console.error('[summary] save failed:', e.message);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveSummary(); }, 60000); /* 60 秒聚合落盘 */
}
/* 原始探测流缓冲：15 秒批量 append，停机时刷盘 */
let rawBuf = [];
let rawFlushTimer = null;
function scheduleRawFlush() {
  if (rawFlushTimer) return;
  rawFlushTimer = setTimeout(() => { rawFlushTimer = null; flushRawBuf(); }, 15000);
  rawFlushTimer.unref();
}
function flushRawBuf() {
  if (!rawBuf.length) return;
  const text = rawBuf.join('');
  rawBuf = [];
  if (rawStream) rawStream.write(text);
  else { try { ensureDir(DATA_DIR); fs.appendFileSync(rawFile(todayKey), text); } catch (e) {} }
}

const rawFile = date => path.join(DATA_DIR, 'raw-' + date + '.jsonl');

function openRawStream(date) {
  if (rawStream) { try { rawStream.end(); } catch (e) {} rawStream = null; }
  ensureDir(DATA_DIR);
  rawStream = fs.createWriteStream(rawFile(date), { flags: 'a' });
}

function loadPointsFromRaw(date) {
  const f = rawFile(date);
  if (!fs.existsSync(f)) return [];
  const pts = [];
  try {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      try { pts.push(JSON.parse(line)); } catch (e) {}
    }
  } catch (e) {}
  return pts;
}

/* ---------------- 聚合 ---------------- */
function aggregate(point) {
  const d = new Date(point.t);
  const date = dateKey(d);
  const h = d.getHours();
  if (!summary[date]) summary[date] = { date, hours: {} };
  const day = summary[date];
  if (!day.hours[h]) day.hours[h] = {};
  const hour = day.hours[h];
  for (const t of TARGETS) {
    const r = point.r[t.id];
    if (!r) continue;
    if (!hour[t.id]) hour[t.id] = { n: 0, ok: 0, fail: 0, sumMs: 0, msN: 0, avgMs: null, uptime: 0 };
    const s = hour[t.id];
    s.n++;
    if (r.ok) s.ok++; else s.fail++;
    if (r.ok && typeof r.ms === 'number') { s.sumMs += r.ms; s.msN++; }
    s.avgMs = s.msN ? Math.round(s.sumMs / s.msN) : null;
    s.uptime = s.n ? s.ok / s.n : 0;
  }
}

/* ---------------- SSE ---------------- */
function broadcast(obj) {
  const data = 'data: ' + JSON.stringify(obj) + '\n\n';
  for (const c of sseClients) {
    try { c.write(data); } catch (e) { sseClients.delete(c); }
  }
}

function handleSSE(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  sseClients.add(res);
  res.write('data: ' + JSON.stringify({
    type: 'init',
    targets: TARGETS,
    config: { intervalMs: INTERVAL_MS, recentWindow: RECENT_WINDOW, startHour: START_HOUR, endHour: END_HOUR },
    points: recentPoints.slice(),
  }) + '\n\n');
  const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 15000);
  req.on('close', () => { clearInterval(ka); sseClients.delete(res); });
}

/* ---------------- 点入 ---------------- */
function pushPoint(point) {
  const d = new Date(point.t);
  const key = dateKey(d);
  if (key !== todayKey) {
    /* 缓冲里可能还压着旧天最多 15 秒的点，先刷进旧天的流再切换，
       否则 15 秒批量写会把昨天时间戳的点 append 到新天的 raw 文件 */
    flushRawBuf();
    todayKey = key;
    todayPoints = [];
    openRawStream(key);
  }
  todayPoints.push(point);
  recentPoints.push(point);
  while (recentPoints.length > RECENT_WINDOW) recentPoints.shift();

  aggregate(point);
  rawBuf.push(JSON.stringify(point) + '\n');
  scheduleRawFlush();
  broadcast({ type: 'point', date: key, point });
  scheduleSave();
}

/* ---------------- 调度 ---------------- */
function scheduleNext() {
  clearTimeout(timer);
  const now = Date.now();
  const delay = Math.max(30, INTERVAL_MS - (now % INTERVAL_MS));
  timer = setTimeout(tick, delay);
}

async function tick() {
  scheduleNext();
  if (busy) return;
  busy = true;
  try {
    if (inWindow()) {
      const point = await probeAll();
      pushPoint(point);
    }
  } catch (e) {
    console.error('[tick]', e.message);
  } finally {
    busy = false;
  }
}

/* ---------------- HTTP ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let p = url.pathname;
  if (p === '/') p = '/unicom.html';
  const file = path.join(ROOT, '..', 'public', p);
  const root = path.join(ROOT, '..');
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not Found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

function handleSummary(req, res, url) {
  const keys = Object.keys(summary).sort();
  let out = keys.map(k => summary[k]);
  const daysParam = url.searchParams.get('days');
  if (daysParam && daysParam !== 'all') {
    const n = parseInt(daysParam, 10);
    if (Number.isFinite(n) && n > 0) out = out.slice(-n);
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ days: out, targets: TARGETS, total: keys.length }));
}

function handleHistory(req, res, url) {
  const date = url.searchParams.get('date') || todayKey;
  const limit = Math.max(1, Math.min(20000, parseInt(url.searchParams.get('limit') || '600', 10) || 600));
  const pts = (date === todayKey ? todayPoints : loadPointsFromRaw(date)).slice(-limit);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ date, points: pts }));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/stream') return handleSSE(req, res);
  if (url.pathname === '/api/summary') return handleSummary(req, res, url);
  if (url.pathname === '/api/history') return handleHistory(req, res, url);
  return serveStatic(req, res, url);
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用，请先关闭占用该端口的进程。');
    process.exit(1);
  }
  throw err;
});

/* ---------------- 启动 ---------------- */
function boot() {
  ensureDir(DATA_DIR);
  loadSummary();
  todayKey = dateKey();
  openRawStream(todayKey);
  todayPoints = loadPointsFromRaw(todayKey);
  recentPoints = todayPoints.slice(-RECENT_WINDOW);
  console.log('数据目录:', DATA_DIR);
  console.log('采集时段: ' + START_HOUR + ':00 - ' + END_HOUR + ':00，每 ' + INTERVAL_MS + 'ms 一次');
  console.log('历史数据永久保留，不会自动删除');
  scheduleNext();
  /* 只监听本机回环：联通线路面板不对局域网开放 */
  server.listen(PORT, '127.0.0.1', () => {
    console.log('监视面板: http://localhost:' + PORT);
  });
}

function gracefulExit() {
  console.log('\n正在退出…');
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  saveSummary();
  flushRawBuf();
  if (rawStream) { try { rawStream.end(); } catch (e) {} }
  process.exit(0);
}
process.on('NM_STOP', finish => { gracefulExit(); finish(); });
process.on('SIGINT', gracefulExit);
process.on('SIGTERM', gracefulExit);

boot();