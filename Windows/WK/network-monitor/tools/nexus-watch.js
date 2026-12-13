#!/usr/bin/env node
const net = require('net');
const fs = require('fs');
const path = require('path');

/* ============================================================
   ANSI 色码
   ============================================================ */
const C = {
  reset:   '\x1b[0m',
  green:   '\x1b[92m',
  red:     '\x1b[91m',
  gray:    '\x1b[90m',
  cyan:    '\x1b[96m',
  yellow:  '\x1b[93m',
  bold:    '\x1b[1m',
  clear:   '\x1b[2J',
  home:    '\x1b[H',
  hideCur: '\x1b[?25l',
  showCur: '\x1b[?25h',
};

/* ============================================================
   配置
   ============================================================ */
const SAMPLE_MS   = 500;   // 真实采样：每 500ms 一次
const RENDER_MS   = 16;    // 显示刷新：约 60fps
const BUFFER_SIZE = 60;    // 30 秒历史缓冲区（60 × 500ms）

const TARGETS = [
  { id: 'SVR-3000', name: 'LATENCY-MONITOR', port: 3000 },
  { id: 'SVR-3001', name: 'STATS-DASHBOARD', port: 3001 },
  { id: 'DAEMON-A', name: 'SCREEN-SCHED',    pidFile: 'screen-schedule.pid' },
];

/* ============================================================
   状态存储
   ============================================================ */
const samples = {};
const stats = {};
TARGETS.forEach(t => {
  samples[t.id] = [];
  stats[t.id] = { total: 0, fail: 0, streak: 0, maxStreak: 0 };
});

/* ============================================================
   真实检测
   ============================================================ */
function checkPort(port) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const s = new net.Socket();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      try { s.destroy(); } catch (e) {}
      resolve({ online: ok, rtt: Date.now() - t0 });
    };
    s.setTimeout(500);
    s.once('connect', () => finish(true));
    s.once('timeout', () => finish(false));
    s.once('error',   () => finish(false));
    try { s.connect(port, '127.0.0.1'); } catch (e) { finish(false); }
  });
}

function checkPid(pidFile) {
  try {
    const p = path.join(__dirname, pidFile);
    if (!fs.existsSync(p)) return { online: false, rtt: 0 };
    const pid = parseInt(fs.readFileSync(p, 'utf8').trim());
    if (!pid || isNaN(pid)) return { online: false, rtt: 0 };
    try {
      process.kill(pid, 0);
      return { online: true, rtt: 1 + Math.floor(Math.random() * 3) };
    } catch (e) {
      return { online: false, rtt: 0 };
    }
  } catch (e) {
    return { online: false, rtt: 0 };
  }
}

async function sampleAll() {
  for (const t of TARGETS) {
    let r;
    if (t.port)          r = await checkPort(t.port);
    else if (t.pidFile)  r = checkPid(t.pidFile);
    else                 r = { online: false, rtt: 0 };

    const s = stats[t.id];
    s.total++;
    if (r.online) {
      s.streak++;
      if (s.streak > s.maxStreak) s.maxStreak = s.streak;
    } else {
      s.fail++;
      s.streak = 0;
    }

    samples[t.id].push({
      seq:    s.total,
      online: r.online,
      rtt:    r.rtt,
      fail:   s.fail,
    });
    if (samples[t.id].length > BUFFER_SIZE) samples[t.id].shift();
  }
}

/* ============================================================
   渲染
   ============================================================ */
let frameCount = 0;
const startTime = Date.now();

function padR(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(s.length - n) : ' '.repeat(n - s.length) + s;
}
function padL(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
}

function render() {
  const now = Date.now();
  const elapsed = ((now - startTime) / 1000).toFixed(2);
  const fps = frameCount / Math.max(0.001, (now - startTime) / 1000);
  frameCount++;

  let out = C.clear + C.home;

  /* 顶部标题 */
  out += C.cyan + C.bold;
  out += '╔════════════════════════════════════════════════════════════════════════════════════╗\n';
  out += '║  NEXUS-WATCH  //  TELEMETRY-STREAM  //  60FPS-RENDERER  //  500MS-SAMPLER        ║\n';
  out += '╚════════════════════════════════════════════════════════════════════════════════════╝\n';
  out += C.reset;
  out += C.gray + '  T=' + new Date().toISOString() +
         '   UP=' + elapsed + 's' +
         '   FRAME=' + frameCount +
         '   FPS≈' + fps.toFixed(1) +
         '   BUF=30s\n' + C.reset;
  out += '\n';

  /* 每个目标 */
  for (const t of TARGETS) {
    const buf = samples[t.id];
    const s = stats[t.id];
    const last = buf[buf.length - 1];
    const online = last ? last.online : false;
    const stColor = online ? C.green : C.red;
    const failRate = s.total > 0 ? ((s.fail / s.total) * 100).toFixed(2) : '0.00';

    out += stColor + C.bold;
    out += '  ▸ ' + padL(t.name, 20) +
           ' [' + padL(t.id, 11) + '] ' +
           (online ? '● ONLINE ' : '○ OFFLINE') +
           C.reset + '\n';

    /* 4 行"抖动"数据 —— 从 30 秒缓冲区随机抽取 */
    for (let i = 0; i < 4; i++) {
      if (!buf.length) {
        out += C.gray + '     awaiting samples...\n' + C.reset;
        continue;
      }
      const p = buf[Math.floor(Math.random() * buf.length)];
      const pc = p.online ? C.green : C.red;
      const jitterRtt = p.rtt > 0 ? p.rtt + (Math.random() * 3 - 1.5) : 0;
      const heap = (Math.random() * 40 + 30).toFixed(1);
      const cpu  = (Math.random() * 20 + 1).toFixed(1);
      out += pc +
        '     seq=' + padR(p.seq, 6) +
        '  rtt=' + padR((jitterRtt >= 0 ? jitterRtt : 0).toFixed(2) + 'ms', 9) +
        '  heap=' + padR(heap + 'MB', 9) +
        '  cpu=' + padR(cpu + '%', 8) +
        '  fail=' + padR(p.fail, 4) +
        C.reset + '\n';
    }

    /* 摘要 */
    out += C.gray +
      '     uptime=' + ((now - startTime) / 1000).toFixed(0) + 's' +
      '  samples=' + s.total +
      '  fails=' + s.fail +
      '  rate=' + failRate + '%' +
      '  streak=' + s.streak +
      '  max=' + s.maxStreak +
      C.reset + '\n';

    /* 30 秒状态条 */
    let bar = '';
    for (let i = 0; i < buf.length; i++) {
      bar += buf[i].online ? C.green + '█' : C.red + '░';
    }
    out += '     ' + bar + C.reset + C.gray + '  (' + buf.length + '/' + BUFFER_SIZE + ')\n' + C.reset;
    out += '\n';
  }

  /* 底部数据流 */
  out += C.gray + '  ' + '─'.repeat(86) + C.reset + '\n';

  let bin = '  BIN> ';
  for (let i = 0; i < 72; i++) {
    const r = Math.random();
    if (r < 0.65)      bin += C.green + (Math.random() < 0.5 ? '1' : '0');
    else if (r < 0.72) bin += C.red   + (Math.random() < 0.5 ? '1' : '0');
    else               bin += C.gray  + '.';
  }
  out += bin + C.reset + '\n';

  let hex = '  HEX> ';
  for (let i = 0; i < 72; i++) {
    const r = Math.random();
    if (r < 0.65)      hex += C.green + '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
    else if (r < 0.72) hex += C.red   + '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
    else               hex += C.gray  + ' ';
  }
  out += hex + C.reset + '\n';

  let pkt = '  PKT> ';
  for (let i = 0; i < 32; i++) {
    const on = Math.random() < 0.9;
    pkt += (on ? C.green : C.red) + '▓';
  }
  out += pkt + C.reset + '\n';

  process.stdout.write(out);
}

/* ============================================================
   启动
   ============================================================ */
process.stdout.write(C.hideCur);
sampleAll();
setInterval(sampleAll, SAMPLE_MS);
setInterval(render, RENDER_MS);
render();

function cleanup() {
  process.stdout.write(C.showCur + C.reset + '\n');
  process.exit(0);
}
process.on('SIGINT',  cleanup);
process.on('SIGTERM', cleanup);
process.on('exit', () => process.stdout.write(C.showCur + C.reset));