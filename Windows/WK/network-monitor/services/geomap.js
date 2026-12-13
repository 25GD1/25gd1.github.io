require('../lib/parent'); // hub 托管

const http = require('http');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const { WebSocket } = require('ws');

const { port: portOf, DATA_DIR } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('geomap') || 3007;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const POLL_MS = 3000;          // 连接表轮询
const GEO_FLUSH_MS = 12000;    // 新 IP 归属地批量解析周期
const CACHE_FILE = path.join(DATA_DIR, 'geo-cache.json');
const HOME_FILE = path.join(DATA_DIR, 'geo-home.json');

/* ================= 归属地缓存 ================= */
let geoCache = {};
try { if (fs.existsSync(CACHE_FILE)) geoCache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) {}
let geoSaveTimer = null;
function saveCache() {
  if (geoSaveTimer) return;
  geoSaveTimer = setTimeout(() => {
    geoSaveTimer = null;
    try { U.writeFileAtomic(CACHE_FILE, JSON.stringify(geoCache)); } catch (e) {}
  }, 2000);
}

/* ================= 本机位置（宿舍所在城市） ================= */
let home = null;
try { if (fs.existsSync(HOME_FILE)) home = JSON.parse(fs.readFileSync(HOME_FILE, 'utf8')); } catch (e) {}
function lookupHome() {
  const req = http.get('http://ip-api.com/json/?lang=zh-CN&fields=status,country,lat,lon,city,regionName,isp,query', res => {    let b = '';
    res.on('data', c => b += c);
    res.on('end', () => {
      try {
        const j = JSON.parse(b);
        if (j.status === 'success') {
          home = { lat: j.lat, lon: j.lon, city: j.city, region: j.regionName, isp: j.isp, ip: j.query, country: j.country, at: Date.now() };
          try { U.writeFileAtomic(HOME_FILE, JSON.stringify(home)); } catch (e) {}
          console.log('[' + U.clock() + '] [Home] 本机位置:', home.region, home.city, home.ip);
        }
      } catch (e) {}
    });
  });
  req.on('error', () => {});
  req.setTimeout(8000, () => req.destroy());
}
if (!home) lookupHome();
setInterval(lookupHome, 6 * 3600 * 1000).unref();

/* ================= 连接采集（netstat） ================= */
const targets = new Map();   // ip -> {ip, first, last, count, processes:Set, geo}
let pidNames = new Map();    // pid -> 进程名
let pidTaskTimer = null;

function isPublicIp(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  const o = ip.split('.').map(Number);
  if (o[0] === 10 || o[0] === 127 || o[0] === 0 || o[0] >= 224) return false;
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return false;
  if (o[0] === 192 && o[1] === 168) return false;
  if (o[0] === 169 && o[1] === 254) return false;
  if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return false; // CGNAT
  return true;
}

function refreshPidNames(pids) {
  const need = pids.filter(p => p && !pidNames.has(p));
  if (!need.length) return;
  exec('tasklist /fo csv /nh', { windowsHide: true }, (err, out) => {
    if (err || !out) return;
    for (const line of out.split('\n')) {
      const m = line.match(/^"([^"]+)","(\d+)"/);
      if (m) pidNames.set(m[2], m[1].replace(/\.exe$/i, ''));
    }
  });
}

function pollConnections() {
  exec('netstat -ano -p TCP', { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
    if (err || !out) return;
    const now = Date.now();
    const active = new Set();   // 本轮活跃连接的目标 IP
    const pids = new Set();
    for (const line of out.split('\n')) {
      if (!line.includes('ESTABLISHED')) continue;
      const parts = line.trim().split(/\s+/);
      if (parts.length < 4) continue;
      const local = parts[1], remote = parts[2], pid = parts[4];
      const rip = remote.split(':')[0];
      if (!isPublicIp(rip)) continue;
      // 排除自身公网 IP（本机↔本机映射）
      if (home && rip === home.ip) continue;
      pids.add(pid);
      active.add(rip);
      let t = targets.get(rip);
      if (!t) {
        t = { ip: rip, first: now, last: now, count: 0, processes: new Set(), geo: geoCache[rip] || null };
        targets.set(rip, t);
        if (t.geo) onGeoResolved(t);
      }
      t.last = now;
      t.count++;
      const pn = pidNames.get(pid) || ('pid:' + pid);
      if (t.processes.size < 6) t.processes.add(pn);
    }
    refreshPidNames([...pids]);
    /* ★ 真实数据流：彗星数量/尺寸/速度全部由实际 WAN 吞吐量驱动 */
    const pooled = [...active].filter(ip => { const g = targets.get(ip); return g && g.geo; });
    if (!pooled.length) return;
    const rateDownKBps = Math.max(0, (wan.down || 0) / 1024);
    const rateUpKBps = Math.max(0, (wan.up || 0) / 1024);
    /* 每 24KB/s 下载 → 1 颗接收彗星；每 16KB/s 上传 → 1 颗发出彗星；各设上限 */
    const nDown = Math.min(28, Math.round(rateDownKBps / 24));
    const nUp = Math.min(14, Math.round(rateUpKBps / 16));
    const emit = (count, dir, totalRate) => {
      for (let i = 0; i < count; i++) {
        /* 按目标连接占比加权随机选中，连接多的目标更容易被选中 */
        const picked = pickWeighted(pooled, dir);
        if (!picked) break;
        const share = totalRate / Math.max(1, count);   // 单颗代表的真实 KB/s
        const msg = 'event: flow\ndata: ' + JSON.stringify({
          ip: picked, dir, rateKBps: Math.round(share * 10) / 10, ts: Date.now(),
        }) + '\n\n';
        for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }
      }
    };
    emit(nDown, 'in', rateDownKBps);
    emit(nUp, 'out', rateUpKBps);
    // 30 分钟无活动的目标淡出
    for (const [ip, t] of targets) {
      if (now - t.last > 30 * 60 * 1000) targets.delete(ip);
    }
    scheduleGeoFlush();
  });
}

/* ================= 归属地批量解析（ip-api batch，含经纬度） ================= */
const pendingGeo = new Set();
let geoBusy = false;
function scheduleGeoFlush() {
  for (const [ip, t] of targets) if (!t.geo || t.geo.fail || !t.geo.country) pendingGeo.add(ip);
}
setInterval(() => {
  scheduleGeoFlush();
  if (geoBusy || !pendingGeo.size) return;
  const batch = [...pendingGeo].slice(0, 90);
  if (!batch.length) return;
  geoBusy = true;
  const body = JSON.stringify(batch);
  const req = http.request({
    host: 'ip-api.com', path: '/batch?fields=status,message,country,lat,lon,regionName,city,isp,query&lang=zh-CN', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    timeout: 10000,
  }, res => {
    let b = '';
    res.on('data', c => b += c);
    res.on('end', () => {
      geoBusy = false;
      try {
        const list = JSON.parse(b);
        for (const j of list) {
          const ip = j.query;
          pendingGeo.delete(ip);
          if (j.status !== 'success') { geoCache[ip] = { fail: true }; continue; }
          geoCache[ip] = { country: j.country, region: j.regionName, city: j.city, isp: j.isp, lat: j.lat, lon: j.lon };
          const t = targets.get(ip);
          if (t) { t.geo = geoCache[ip]; onGeoResolved(t); }
        }
        saveCache();
      } catch (e) { geoBusy = false; }
    });
  });
  req.on('error', () => { geoBusy = false; });
  req.on('timeout', () => { req.destroy(); geoBusy = false; });
  req.write(body);
  req.end();
}, GEO_FLUSH_MS);

/* ================= 路由器 WAN 实时速率（接入 dashboard 流量推送） ================= */
let wan = { up: 0, down: 0, at: 0 };
function connectWan() {
  const ws = new WebSocket('ws://127.0.0.1:' + (portOf('dashboard') || 3000));
  ws.on('message', raw => {
    try {
      const m = JSON.parse(raw);
      if (m.type === 'traffic' && m.wan) wan = { up: m.wan.up || 0, down: m.wan.down || 0, at: Date.now() };
    } catch (e) {}
  });
  ws.on('open', () => console.log('[' + U.clock() + '] [WAN] 已接入 dashboard 实时流量'));
  ws.on('close', () => setTimeout(connectWan, 3000));
  ws.on('error', () => {});
}
connectWan();
setInterval(() => {
  const msg = 'event: wan\ndata: ' + JSON.stringify({ up: wan.up, down: wan.down, at: wan.at }) + '\n\n';
  for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }
}, 1000);

/* 按目标当前连接数加权随机挑选（连接越多越可能被选中） */
function pickWeighted(ips, dir) {
  if (!ips.length) return null;
  let total = 0;
  for (const ip of ips) total += (targets.get(ip) || {}).count || 1;
  let r = Math.random() * total;
  for (const ip of ips) {
    r -= (targets.get(ip) || {}).count || 1;
    if (r <= 0) return ip;
  }
  return ips[ips.length - 1];
}

/* ================= SSE 广播 ================= */
const sseClients = new Set();
function onGeoResolved(t) {
  const payload = JSON.stringify({
    type: 'target',
    ip: t.ip, country: t.geo.country, region: t.geo.region, city: t.geo.city, isp: t.geo.isp,
    lat: t.geo.lat, lon: t.geo.lon,
    processes: [...t.processes], count: t.count, first: t.first,
  });
  const msg = 'event: target\ndata: ' + payload + '\n\n';
  for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }
}

/* ================= HTTP ================= */
function snapshot() {
  const list = [];
  const now = Date.now();
  for (const t of targets.values()) {
    if (!t.geo || t.geo.fail) continue;
    if (now - t.last > 10 * 60 * 1000) continue; // 只推 10 分钟内活跃的
    list.push({
      ip: t.ip, country: t.geo.country, region: t.geo.region, city: t.geo.city, isp: t.geo.isp,
      lat: t.geo.lat, lon: t.geo.lon,
      processes: [...t.processes], count: t.count, first: t.first, last: t.last,
    });
  }
  list.sort((a, b) => b.last - a.last);
  return { ok: true, home, targets: list.slice(0, 200), total: list.length, wan };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (p === '/api/map') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(snapshot()));
  }
  if (p === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 15000);
    req.on('close', () => { clearInterval(ka); sseClients.delete(res); });
    return;
  }
  if (p === '/geo/china.json') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    return fs.createReadStream(path.join(PUBLIC_DIR, 'geo', 'china.json')).pipe(res);
  }
  // 静态页
  let file = p === '/' ? 'map.html' : p.slice(1);
  const fp = path.join(PUBLIC_DIR, file);
  if (!fp.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not Found'); }
    const ext = path.extname(fp).toLowerCase();
    res.writeHead(200, { 'Content-Type': (U.MIME[ext] || 'application/octet-stream') });
    res.end(data);
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error('[' + U.clock() + '] 端口 ' + PORT + ' 已被占用，退出（hub 会自动重试）'); process.exit(1); }
  throw err;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('[' + U.clock() + '] ✅ 连接地图服务: http://127.0.0.1:' + PORT);
  console.log('[' + U.clock() + ']    本机位置: ' + (home ? home.region + ' ' + home.city : '解析中…'));
  console.log('[' + U.clock() + ']    采集: netstat 每 ' + (POLL_MS / 1000) + 's · 归属地批量解析每 ' + (GEO_FLUSH_MS / 1000) + 's');
});
setInterval(pollConnections, POLL_MS);
pollConnections();
