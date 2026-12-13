/**
 * 秒哒登录辅助（普通浏览器模式，滑块可正常通过）
 *
 * 之前用 Playwright 直接启动浏览器，会带上自动化特征，滑块验证会被判成机器人。
 * 现在改成：用普通方式启动 Edge（不带任何自动化参数），只额外开一个本地调试端口，
 * 脚本通过这个端口读取登录状态，检测到登录成功后自动关闭窗口。
 *
 * 用法: node login.js
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const PROFILE_DIR = path.join(__dirname, 'profile');
const PORT = 9334;
const PAGE_URL = 'https://www.miaoda.cn/';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findEdge() {
  for (const p of EDGE_PATHS) if (fs.existsSync(p)) return p;
  return null;
}

// Edge 带调试端口启动后会写这个文件，里面有端口号；用来复用已经开着的窗口
function existingDebugPort() {
  try {
    const txt = fs.readFileSync(path.join(PROFILE_DIR, 'DevToolsActivePort'), 'utf8');
    const port = txt.split(/\r?\n/)[0].trim();
    return port ? `http://127.0.0.1:${port}` : null;
  } catch { return null; }
}

async function tryConnect() {
  const targets = [];
  const old = existingDebugPort();
  if (old) targets.push(old);
  targets.push(`http://127.0.0.1:${PORT}`);

  for (const url of targets) {
    try {
      return await chromium.connectOverCDP(url);
    } catch {}
  }
  return null;
}

(async () => {
  const edge = findEdge();
  if (!edge) {
    console.log('没找到 Microsoft Edge，请确认已安装。');
    process.exit(1);
  }

  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  let browser = await tryConnect();
  let child = null;

  if (!browser) {
    console.log('正在打开登录窗口（普通浏览器模式，滑块可以正常拖动）…');
    child = spawn(edge, [
      `--user-data-dir=${PROFILE_DIR}`,
      `--remote-debugging-port=${PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--start-maximized',
      PAGE_URL,
    ], { detached: false, stdio: 'ignore' });

    for (let i = 0; i < 40 && !browser; i++) {
      await sleep(500);
      browser = await tryConnect();
    }
  }

  if (!browser) {
    console.log('连不上浏览器的调试端口。');
    console.log('可能是之前的登录窗口还开着占用了配置目录：请先关掉那个 Edge 窗口，再重新运行 node login.js。');
    process.exit(1);
  }

  console.log('请在弹出的窗口里登录秒哒/百度账号（扫码 / 账号密码都行，滑块正常拖即可）。');
  console.log('登录成功后窗口会自动关闭，最多等待 10 分钟……');

  const ctx = browser.contexts()[0];
  if (!ctx) {
    console.log('无法获取浏览器上下文（窗口可能还没打开完），请关掉窗口后重试。');
    if (child) { try { child.kill(); } catch {} }
    process.exit(1);
  }
  const findPage = () => ctx.pages().find(p => (p.url() || '').includes('miaoda.cn'));

  let page = findPage();
  if (!page) {
    page = await ctx.newPage();
    await page.goto(PAGE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  }

  const deadline = Date.now() + 10 * 60 * 1000;
  let ok = false;
  let userName = '';
  while (Date.now() < deadline) {
    await sleep(3000);
    try {
      const p = findPage() || page;
      const res = await p.evaluate(async () => {
        try {
          const r = await fetch('/api/miaoda/access/user/bootstrap', { credentials: 'include' });
          if (r.status !== 200) return { ok: false };
          const j = await r.json();
          const u = j && j.data && j.data.user;
          return u && u.userId ? { ok: true, name: u.nickname || u.username } : { ok: false };
        } catch (e) { return { ok: false }; }
      });
      if (res.ok) {
        ok = true;
        userName = res.name;
        console.log(`登录成功: ${res.name}`);
        break;
      }
    } catch {}
  }

  if (ok) {
    // 关键：趁登录窗口还开着，把全部 cookie（含 HttpOnly 登录凭证）导出存档。
    // 秒哒的登录 cookie 是会话级的，浏览器一关就丢；like.js 之后用这份存档直接走 HTTP。
    try {
      const cookies = await ctx.cookies();
      const dataDir = path.join(__dirname, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(
        path.join(dataDir, 'cookies.json'),
        JSON.stringify({ savedAt: new Date().toISOString(), source: 'manual-login', cookies }, null, 2),
        'utf8'
      );
      fs.appendFileSync(
        path.join(dataDir, 'run.log'),
        `[${new Date().toLocaleString('zh-CN')}] 登录成功(${userName})，已导出 ${cookies.length} 条 cookie\r\n`,
        'utf8'
      );
      console.log(`已导出 ${cookies.length} 条 cookie 到 data\\cookies.json`);
    } catch (e) {
      console.log('cookie 导出失败: ' + e.message);
    }
  }

  await browser.close().catch(() => {});
  if (child) { try { child.kill(); } catch {} }

  if (!ok) {
    console.log('等待超时，未检测到登录。可以重新运行 node login.js。');
    process.exit(1);
  }
  console.log('登录 cookie 已存档，之后直接运行 node like.js 即可（无需再开浏览器登录）。');
})();