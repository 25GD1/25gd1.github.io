#!/usr/bin/env node
/* 网络监控中心 · 秒开启动器
 *
 * 为什么快：
 *   1. 不经过 PowerShell（PowerShell 5.1 进程启动本身就要 ~900ms）
 *   2. 不盲等固定秒数，只等「真实端口可连」——40ms 轮询，就绪即走
 *   3. 面板/大屏一旦就绪立刻开浏览器，坏服务的修复放到开页面之后
 *
 * 与原 start-monitor.ps1 行为一致：
 *   - hub 不在 → 后台拉起；已在 → 不动它
 *   - 只重启「真的没起来」的服务（用真实 TCP 探测判断，不看缓存状态）
 *   - 打开 3006 面板 / 3000 大屏 / 路由器管理页（已开则跳过）
 */
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const http = require('http');
const { exec, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');          // network-monitor 目录
const T0 = Date.now();

function stamp() { return String(Date.now() - T0).padStart(4) + 'ms'; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ── 配置 ───────────────────────────────────────────── */
let CFG = {};
try { CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')); } catch (e) {}
const HUB_PORT = Number(CFG.hubPort) || 3006;
const ADMIN = CFG.adminPassword || 'FX666';
const DASH_PORT = Number((CFG.services && CFG.services.dashboard && CFG.services.dashboard.port)) || 3000;
const HUB_URL = 'http://127.0.0.1:' + HUB_PORT;
const DASH_URL = 'http://127.0.0.1:' + DASH_PORT;
const ROUTER_URL = 'http://192.168.0.1';

/* ── 真实端口探测（本地回环，失败 <1ms） ───────────── */
function tcpOpen(port, timeout = 120) {
  return new Promise(resolve => {
    if (!port) return resolve(false);
    const sock = net.connect({ host: '127.0.0.1', port });
    let done = false;
    const fin = ok => { if (done) return; done = true; try { sock.destroy(); } catch (e) {} resolve(ok); };
    sock.setTimeout(timeout, () => fin(false));
    sock.once('connect', () => fin(true));
    sock.once('error', () => fin(false));
  });
}

async function waitPort(port, maxMs, step = 40) {
  const start = Date.now();
  for (;;) {
    if (await tcpOpen(port)) return Date.now() - start;
    if (Date.now() - start >= maxMs) return -1;
    await sleep(step);
  }
}

/* ── hub 接口 ──────────────────────────────────────── */
function getStatus(timeout = 2000) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port: HUB_PORT, path: '/api/status', timeout }, res => {
      let b = '';
      res.setEncoding('utf8');
      res.on('data', c => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

function postControl(body, timeout = 3000) {
  return new Promise(resolve => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port: HUB_PORT, path: '/api/control', method: 'POST', timeout,
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length },
    }, res => { res.resume(); res.on('end', () => resolve(true)); });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
    req.end(data);
  });
}

/* ── 开浏览器（交给系统默认浏览器，不阻塞） ────────── */
function openUrl(url) {
  if (process.env.NETMON_NO_OPEN === '1') return Promise.resolve();   // 自检用：只启动不开页面
  return new Promise(resolve => {
    let settled = false;
    const fin = () => { if (!settled) { settled = true; resolve(); } };
    const cmd = process.platform === 'win32'
      ? 'cmd /c start "" "' + url + '"'
      : (process.platform === 'darwin' ? 'open "' + url + '"' : 'xdg-open "' + url + '"');
    try { exec(cmd, { windowsHide: true }, fin); } catch (e) { fin(); }
    setTimeout(fin, 400);   // 兜底：绝不为开页面卡流程
  });
}

/* ── 等宽排版（中文算 2 列） ───────────────────────── */
function width(s) {
  let n = 0;
  for (const ch of String(s)) n += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1;
  return n;
}
function pad(s, n) { s = String(s == null ? '' : s); const d = n - width(s); return s + ' '.repeat(d > 0 ? d : 0); }

/* ── 主流程 ───────────────────────────────────────── */
(async () => {
  console.log('════════════════════════════════════════════');
  console.log('  网络监控中心 · 一键启动');
  console.log('════════════════════════════════════════════');

  /* 1) hub 在不在 */
  const hubWasUp = await tcpOpen(HUB_PORT);
  if (hubWasUp) {
    console.log('[OK] 中心枢纽已在运行 ' + stamp());
  } else {
    console.log('[启动] 正在后台拉起中心枢纽 ...');
    const child = spawn(process.execPath, ['hub.js', '--no-open'], {
      cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.unref();
    if ((await waitPort(HUB_PORT, 10000, 40)) < 0) {
      console.log('[失败] hub 10 秒内未就绪，请检查 Node 环境与目录完整性');
      process.exit(1);
    }
    console.log('[OK] 中心枢纽已就绪 ' + stamp());
  }

  /* 2) 面板立刻开；大屏一就绪就开 */
  await openUrl(HUB_URL);
  console.log('[打开] 面板 ' + HUB_URL + ' ' + stamp());

  if ((await waitPort(DASH_PORT, 3000, 40)) >= 0) {
    await openUrl(DASH_URL);
    console.log('[打开] 大屏 ' + DASH_URL + ' ' + stamp());
  } else {
    await openUrl(DASH_URL);
    console.log('[注意] 大屏端口 ' + DASH_PORT + ' 尚未就绪，页面稍后自动可用');
  }

  /* 3) 路由器管理页（桥接在线且数据源已是路由器页 → 跳过，避免重复开） */
  let st = await getStatus(2000);
  const routerOpened = !!(st && st.bridge && st.bridge.connected &&
    st.bridge.info && /192\.168\.0\.1/.test(String(st.bridge.info.page || '')));
  if (routerOpened) {
    console.log('[i] 路由器管理页已在浏览器中打开（桥接在线），跳过');
  } else {
    await openUrl(ROUTER_URL);
    console.log('[i] 已打开路由器管理页（桥接脚本会自动重连）');
  }

  /* 4) 等服务真实就绪（最多 4s），只把真死的拉起来 */
  const enabled = ((st && st.services) || []).filter(s => s.enabled);
  const deadline = Date.now() + 4000;
  const closed = [];
  while (Date.now() < deadline) {
    closed.length = 0;
    for (const s of enabled) {
      if (!s.port) continue;
      if (!(await tcpOpen(s.port))) closed.push(s);
    }
    if (!closed.length) break;
    await sleep(80);
  }

  const fixed = [];
  if (closed.length) {
    /* 重启前先刷新一次状态，避免用 4s 前的旧快照误判 */
    const fresh = (await getStatus(1500)) || st;
    const byId = new Map(((fresh && fresh.services) || []).map(x => [x.id, x]));
    for (const s of closed) {
      if (await tcpOpen(s.port)) continue;      /* 再确认一次，避免刚好在这一瞬起来 */
      const cur = byId.get(s.id) || s;
      if (cur.state === 'starting') { console.log('[等待] ' + s.name + ' 正在启动中，交由 hub 自行处理'); continue; }
      console.log('[修复] ' + s.name + '（' + cur.state + '）→ 单独重启');
      await postControl({ id: s.id, action: 'restart', password: ADMIN });
      fixed.push(s);
    }
  }
  /* 被修复的给一点启动时间（最多 3s，端口一开就走） */
  if (fixed.length) {
    const end = Date.now() + 3000;
    while (Date.now() < end) {
      let pending = false;
      for (const s of fixed) if (!(await tcpOpen(s.port))) { pending = true; break; }
      if (!pending) break;
      await sleep(100);
    }
  }

  /* 5) 最终状态（以真实端口探测为准，不依赖 hub 的 2s 轮询缓存） */
  st = (await getStatus(2000)) || st || { services: [] };
  console.log('');
  console.log('── 服务状态 ──────────────────────────────');
  let allOk = true;
  for (const s of st.services) {
    if (!s.enabled) {
      console.log('  ○ ' + pad(s.name, 8) + ' 端口 ' + pad(s.port || '-', 5) + ' 已禁用（config.json）');
      continue;
    }
    const portOk = s.port ? await tcpOpen(s.port) : null;
    let mark = '●';
    let state = s.state;
    if (s.port) {
      if (portOk) state = 'running';          /* 端口通了就是 running，hub 的 2s 轮询缓存可能滞后 */
      else if (s.state === 'stopped') { mark = '○'; allOk = false; }
      else { mark = '◐'; allOk = false; }
    } else if (s.state === 'stopped') { mark = '○'; allOk = false; }
    console.log('  ' + mark + ' ' + pad(s.name, 8) + ' 端口 ' + pad(s.port || '-', 5) + ' ' + state);
  }
  console.log('  桥接脚本: ' + (st.bridge && st.bridge.connected ? '已连接' : '未连接'));
  if (fixed.length) console.log('  本轮修复: ' + fixed.map(s => s.name).join('、'));
  console.log('');
  console.log((allOk ? '[完成] 全部服务正常，页面已打开 ' : '[警告] 仍有服务未就绪，可稍等或查看 hub 面板 ') + stamp());

  process.exit(allOk ? 0 : 1);
})().catch(e => {
  console.log('[异常] ' + (e && e.message ? e.message : e));
  process.exit(1);
});
