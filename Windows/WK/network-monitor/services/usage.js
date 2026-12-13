require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');

const { port: portOf, PUBLIC_DIR } = require('../lib/config');
const U = require('../lib/util');

const PORT = portOf('usage') || 3005;
const DATA_DIR = U.ensureDataDir('usage-data');
const SOURCE_HOST = 'localhost';
const SOURCE_PORT = portOf('dashboard') || 3000;

/* ============ 工具 ============ */
function ts() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
function formatDate(d) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}
function macToFile(mac) {
  return String(mac || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
}
function fileToMac(name) {
  const s = String(name || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
  if (s.length !== 12) return name;
  return s.match(/.{2}/g).join(':');
}
function emptyDay(mac, name, date) {
  return {
    mac: mac,
    name: name || '',
    date: date,
    up: new Array(1440).fill(0),
    down: new Array(1440).fill(0),
    /* 每分钟均速：仅用于流量总量统计，界面展示用上面的峰值数组 */
    upAvg: new Array(1440).fill(0),
    downAvg: new Array(1440).fill(0),
    online: new Array(1440).fill(0),
    samples: new Array(1440).fill(0)
  };
}

/* ============ 分钟缓冲 ============ */
const buffers = new Map();
const lastSampleMinute = new Map(); // mac -> 最后一次采样的分钟（用于回填短暂断流的在线标记）

/* 短空洞回填：分钟间 ≤3 分钟的采样空洞标记为在线（短暂断流 ≠ 离线） */
function patchOnlineGap(mac, date, from, to) {
  if (to - from > 3 || to <= from) return;
  try {
    const dayDir = path.join(DATA_DIR, date);
    const file = path.join(dayDir, macToFile(mac) + '.json');
    if (!fs.existsSync(file)) return;
    const dayData = JSON.parse(fs.readFileSync(file, 'utf8'));
    let changed = false;
    for (let m = from; m <= to; m++) {
      if (m < 0 || m > 1439) continue;
      if (!dayData.online[m]) { dayData.online[m] = 1; changed = true; }
    }
    if (changed) U.writeFileAtomic(file, JSON.stringify(dayData));
  } catch (e) {}
}

function recordTraffic(devices) {
  if (!Array.isArray(devices)) return;
  const now = new Date();
  const currentDate = formatDate(now);
  const currentMinute = now.getHours() * 60 + now.getMinutes();

  devices.forEach(function (d) {
    if (!d || !d.mac) return;
    const mac = String(d.mac).toLowerCase();
    const key = currentDate + '|' + mac;
    const prev = lastSampleMinute.get(key);
    if (prev !== undefined && currentMinute > prev && currentMinute - prev <= 4) {
      patchOnlineGap(mac, currentDate, prev + 1, currentMinute - 1);
    }
    lastSampleMinute.set(key, currentMinute);
    let buf = buffers.get(key);

    if (buf && buf.minute !== currentMinute) {
      flushBuffer(key);
      buf = null;
    }

    if (!buf) {
      buf = {
        date: currentDate,
        mac: mac,
        name: d.name || '',
        minute: currentMinute,
        upSum: 0,
        downSum: 0,
        upMax: 0,
        downMax: 0,
        upCount: 0,
        downCount: 0,
        onlineCount: 0,
        sampleCount: 0
      };
      buffers.set(key, buf);
    }

    buf.name = d.name || buf.name;
    if (d.online !== false) {
      const upVal = Number(d.up) || 0;
      const downVal = Number(d.down) || 0;
      buf.upSum += upVal;
      buf.downSum += downVal;
      /* 每分钟取峰值速率（不再取平均） */
      if (upVal > buf.upMax) buf.upMax = upVal;
      if (downVal > buf.downMax) buf.downMax = downVal;
      buf.upCount++;
      buf.downCount++;
      buf.onlineCount++;
    }
    buf.sampleCount++;
  });
}

function flushBuffer(key) {
  const buf = buffers.get(key);
  if (!buf) return;
  buffers.delete(key);

  const dayDir = path.join(DATA_DIR, buf.date);
  if (!fs.existsSync(dayDir)) fs.mkdirSync(dayDir, { recursive: true });

  const file = path.join(dayDir, macToFile(buf.mac) + '.json');
  let dayData = null;
  try {
    if (fs.existsSync(file)) dayData = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    dayData = null;
  }
  if (!dayData) dayData = emptyDay(buf.mac, buf.name, buf.date);

  dayData.name = buf.name || dayData.name;
  const onlineRatio = buf.sampleCount > 0 ? buf.onlineCount / buf.sampleCount : 0;

  /* 该分钟的峰值速率（样本中的最大值） */
  dayData.up[buf.minute] = Math.round(buf.upMax || 0);
  dayData.down[buf.minute] = Math.round(buf.downMax || 0);
  /* 均速另存一份，供流量总量换算，避免用峰值把总量算大。
     老文件没有这一列时，用原值回填（旧数据本身存的就是均速），保证历史分钟的总量不丢 */
  if (!Array.isArray(dayData.upAvg)) dayData.upAvg = (dayData.up || []).slice();
  if (!Array.isArray(dayData.downAvg)) dayData.downAvg = (dayData.down || []).slice();
  /* 自愈：老格式/被补零的分钟，均速为 0 但峰值有值 → 用峰值回填（旧数据本身存的就是均速） */
  const upArr = dayData.up || [], downArr = dayData.down || [];
  for (let m = 0; m < 1440; m++) {
    if (!dayData.upAvg[m] && upArr[m]) dayData.upAvg[m] = upArr[m];
    if (!dayData.downAvg[m] && downArr[m]) dayData.downAvg[m] = downArr[m];
  }
  dayData.upAvg[buf.minute] = Math.round(buf.upCount > 0 ? buf.upSum / buf.upCount : 0);
  dayData.downAvg[buf.minute] = Math.round(buf.downCount > 0 ? buf.downSum / buf.downCount : 0);
  dayData.online[buf.minute] = onlineRatio > 0.5 ? 1 : 0;
  dayData.samples[buf.minute] = buf.sampleCount;

  try {
    U.writeFileAtomic(file, JSON.stringify(dayData));
  } catch (e) {
    console.warn('[' + ts() + '] 保存失败:', e.message);
  }
}

setInterval(function () {
  const now = new Date();
  const currentDate = formatDate(now);
  const currentMinute = now.getHours() * 60 + now.getMinutes();
  Array.from(buffers.keys()).forEach(function (key) {
    const buf = buffers.get(key);
    if (buf && (buf.date !== currentDate || buf.minute !== currentMinute)) {
      flushBuffer(key);
    }
  });
}, 3000);

function flushAll() {
  Array.from(buffers.keys()).forEach(flushBuffer);
}
process.on('SIGINT', function () {
  flushAll();
  console.log('[' + ts() + '] 已保存并退出');
  process.exit(0);
});
process.on('SIGTERM', function () {
  flushAll();
  process.exit(0);
});
/* hub 托管停机：parent.js 发 NM_STOP 后最多等 2 秒强退 —— 这里必须把分钟缓冲刷盘，
   否则 hub 停止时内存里最多 1 分钟/设备的数据会丢 */
process.on('NM_STOP', function (finish) {
  flushAll();
  console.log('[' + ts() + '] 缓冲已刷盘（hub 停机）');
  finish();
});

/* ============================================================
   零依赖 WebSocket 客户端（连 3000）
   ============================================================ */
let wsSocket = null;
let wsReconnectTimer = null;

function connectSource() {
  const key = crypto.randomBytes(16).toString('base64');
  const req =
    'GET / HTTP/1.1\r\n' +
    'Host: ' + SOURCE_HOST + ':' + SOURCE_PORT + '\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Key: ' + key + '\r\n' +
    'Sec-WebSocket-Version: 13\r\n' +
    '\r\n';

  const sock = net.connect(SOURCE_PORT, SOURCE_HOST);
  wsSocket = sock;

  let upgraded = false;
  let buffer = Buffer.alloc(0);

  sock.on('connect', function () {
    sock.write(req);
  });

  sock.on('data', function (data) {
    buffer = Buffer.concat([buffer, data]);

    if (!upgraded) {
      const idx = buffer.indexOf('\r\n\r\n');
      if (idx === -1) return;
      const header = buffer.slice(0, idx).toString();
      if (!/ 101 /.test(header)) {
        console.log('[' + ts() + '] ⚠ 3000 握手失败，2 秒后重试');
        sock.destroy();
        return;
      }
      upgraded = true;
      console.log('[' + ts() + '] ✅ 已连接数据源 ws://' + SOURCE_HOST + ':' + SOURCE_PORT);
      buffer = buffer.slice(idx + 4);
    }

    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        const hi = buffer.readUInt32BE(2);
        const lo = buffer.readUInt32BE(6);
        len = hi * 0x100000000 + lo;
        offset = 10;
      }

      if (masked) offset += 4;
      if (buffer.length < offset + len) return;

      const payload = buffer.slice(offset, offset + len);
      buffer = buffer.slice(offset + len);

      if (opcode === 0x1) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.type === 'traffic' && Array.isArray(msg.devices)) {
            recordTraffic(msg.devices);
          }
        } catch (e) {}
      } else if (opcode === 0x8) {
        sock.destroy();
        return;
      } else if (opcode === 0x9) {
        const pong = Buffer.alloc(2 + len);
        pong[0] = 0x8a;
        pong[1] = len;
        payload.copy(pong, 2);
        try { sock.write(pong); } catch (e) {}
      }
    }
  });

  sock.on('close', function () {
    console.log('[' + ts() + '] ⚠ 3000 断开，2 秒后重连');
    scheduleReconnect();
  });

  sock.on('error', function () {
    try { sock.destroy(); } catch (e) {}
  });
}

function scheduleReconnect() {
  if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
  wsReconnectTimer = setTimeout(connectSource, 2000);
}

/* ============================================================
   HTTP 服务
   ============================================================ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

function sendJson(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

let devicesCache = null;
let devicesCacheAt = 0;

function handleDevices(req, res) {
  const now = Date.now();
  if (devicesCache && now - devicesCacheAt < 60000) {
    return sendJson(res, 200, { ok: true, devices: devicesCache });
  }
  const devices = new Map();
  try {
    const dateDirs = fs.readdirSync(DATA_DIR)
      .filter(function (f) { return /^\d{4}-\d{2}-\d{2}$/.test(f); })
      .sort()
      .reverse();
    for (let i = 0; i < dateDirs.length; i++) {
      const date = dateDirs[i];
      const dayDir = path.join(DATA_DIR, date);
      try {
        const files = fs.readdirSync(dayDir).filter(function (f) { return f.endsWith('.json'); });
        files.forEach(function (f) {
          const mac = fileToMac(f.replace('.json', ''));
          if (devices.has(mac)) return;
          try {
            const data = JSON.parse(fs.readFileSync(path.join(dayDir, f), 'utf8'));
            devices.set(mac, { mac: mac, name: data.name || mac });
          } catch (e) {}
        });
      } catch (e) {}
    }
  } catch (e) {}
  buffers.forEach(function (buf) {
    if (!devices.has(buf.mac)) devices.set(buf.mac, { mac: buf.mac, name: buf.name });
  });
  devicesCache = Array.from(devices.values());
  devicesCacheAt = now;
  return sendJson(res, 200, { ok: true, devices: devicesCache });
}

function handleTimeline(req, res, urlObj) {
  const mac = urlObj.searchParams.get('mac');
  const date = urlObj.searchParams.get('date');
  if (!mac || !date) return sendJson(res, 400, { ok: false, error: '缺少参数' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(res, 400, { ok: false, error: '日期格式错误' });

  const file = path.join(DATA_DIR, date, macToFile(mac) + '.json');
  if (!fs.existsSync(file)) {
    return sendJson(res, 200, {
      ok: true,
      empty: true,
      date: date,
      mac: mac,
      up: new Array(1440).fill(0),
      down: new Array(1440).fill(0),
      online: new Array(1440).fill(0)
    });
  }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const merged = Object.assign({ ok: true }, data);
    return sendJson(res, 200, merged);
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: '读取失败' });
  }
}

function handleHeatmap(req, res, urlObj) {
  const mac = urlObj.searchParams.get('mac');
  const days = Math.min(90, Math.max(7, Number(urlObj.searchParams.get('days')) || 30));
  if (!mac) return sendJson(res, 400, { ok: false, error: '缺少 mac' });

  const result = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = formatDate(d);
    const file = path.join(DATA_DIR, dateStr, macToFile(mac) + '.json');
    const cell = { date: dateStr, hours: new Array(24).fill(0) };
    if (fs.existsSync(file)) {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (let h = 0; h < 24; h++) {
          let sum = 0;
          for (let m = 0; m < 60; m++) {
            const idx = h * 60 + m;
            /* 优先用均速算流量（老数据没有 upAvg 时回退到原字段） */
            sum += (data.downAvg ? (data.downAvg[idx] || 0) : (data.down[idx] || 0))
                 + (data.upAvg ? (data.upAvg[idx] || 0) : (data.up[idx] || 0));
          }
          cell.hours[h] = sum;
        }
      } catch (e) {}
    }
    result.push(cell);
  }
  return sendJson(res, 200, { ok: true, mac: mac, days: days, data: result });
}

function handleSummary(req, res, urlObj) {
  const mac = urlObj.searchParams.get('mac');
  const date = urlObj.searchParams.get('date');
  if (!mac || !date) return sendJson(res, 400, { ok: false, error: '缺少参数' });

  const file = path.join(DATA_DIR, date, macToFile(mac) + '.json');
  if (!fs.existsSync(file)) return sendJson(res, 200, { ok: true, empty: true });

  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    let totalUp = 0, totalDown = 0, activeMinutes = 0;
    const hourly = new Array(24).fill(0);
    for (let m = 0; m < 1440; m++) {
      const du = (data.upAvg ? (data.upAvg[m] || 0) : (data.up[m] || 0));
      const dd = (data.downAvg ? (data.downAvg[m] || 0) : (data.down[m] || 0));
      totalUp += du * 60;
      totalDown += dd * 60;
      if (data.online[m]) activeMinutes++;
      hourly[Math.floor(m / 60)] += du + dd;
    }
    let peakHour = -1, peakVal = 0;
    hourly.forEach(function (v, i) {
      if (v > peakVal) { peakVal = v; peakHour = i; }
    });
    return sendJson(res, 200, {
      ok: true,
      name: data.name,
      date: date,
      totalUp: totalUp,
      totalDown: totalDown,
      activeMinutes: activeMinutes,
      peakHour: peakHour,
      hourly: hourly
    });
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: '读取失败' });
  }
}

function handleLive(req, res) {
  const snapshot = {};
  buffers.forEach(function (buf) {
    snapshot[buf.mac] = {
      up: buf.upMax || 0,
      down: buf.downMax || 0,
      online: buf.onlineCount > 0,
      minute: buf.minute
    };
  });
  return sendJson(res, 200, { ok: true, data: snapshot });
}

function serveStatic(req, res, pathname) {
  let targetPath = pathname;

  if (targetPath === '/') targetPath = '/usage.html';

  const filePath = path.join(PUBLIC_DIR, targetPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

/* ============================================================
   启动 HTTP
   ============================================================ */
const server = http.createServer(function (req, res) {
  const urlObj = new URL(req.url, 'http://localhost');
  const pathname = urlObj.pathname;

  if (pathname === '/api/devices') return handleDevices(req, res);
  if (pathname === '/api/timeline') return handleTimeline(req, res, urlObj);
  if (pathname === '/api/heatmap') return handleHeatmap(req, res, urlObj);
  if (pathname === '/api/summary') return handleSummary(req, res, urlObj);
  if (pathname === '/api/live') return handleLive(req, res);

  /* 全站统一主题（跨页面同步） */
  if (pathname === '/api/theme' && req.method === 'GET') return sendJson(res, 200, { theme: U.getTheme() });
  if (pathname === '/api/theme' && req.method === 'POST') {
    return U.readJsonBody(req, b => { if (b && b.theme) U.setTheme(b.theme); sendJson(res, 200, { ok: true, theme: U.getTheme() }); });
  }

  return serveStatic(req, res, pathname);
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.error('[' + ts() + '] 端口 ' + PORT + ' 已被占用，退出（hub 会自动重试）'); process.exit(1); }
  throw err;
});
server.listen(PORT, function () {
  console.log('[' + ts() + '] ✅ 用网记录服务已启动：http://localhost:' + PORT);
  console.log('[' + ts() + ']    数据源: ws://' + SOURCE_HOST + ':' + SOURCE_PORT);
  console.log('[' + ts() + ']    数据目录: ' + DATA_DIR);
  console.log('[' + ts() + ']    存储格式: usage-data/YYYY-MM-DD/设备MAC.json');
  connectSource();
});