/**
 * 魔搭每日签到（彻底版）
 *
 * 登录凭证是 HttpOnly 的 session cookie，浏览器一关就丢，
 * 所以改为：
 *   1. 优先用 data/cookies.json 里存档的 cookie 直接发 HTTP 请求（快、无浏览器、无风控特征）
 *   2. cookie 失效时再开浏览器（profile 里可能还有 SSO 会话，可自动续期），
 *      成功后把最新 cookie 重新导出存档
 *
 * 成功标准：魔粒（magicubes）>= 250。
 *
 * 用法：
 *   node visit.js     每天运行
 *   node login.js     第一次 / 掉登录时，手动登录一次（登录成功后自动导出 cookie）
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CONFIG = {
  minBalance: 250, // 魔粒达标线
  profileDir: path.join(__dirname, 'profile'),
  dataDir: path.join(__dirname, 'data'),
};

const STATE_FILE = path.join(CONFIG.dataDir, 'state.json');
const LOG_FILE = path.join(CONFIG.dataDir, 'run.log');
const PROGRESS_FILE = path.join(CONFIG.dataDir, 'progress.json');
const COOKIE_FILE = path.join(CONFIG.dataDir, 'cookies.json');
const OVERVIEW_URL = 'https://modelscope.cn/my/overview';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// tmp + rename 原子写：进程写到一半被杀不会留下半截 JSON
function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch {
    if (fs.existsSync(STATE_FILE)) {
      const bak = STATE_FILE + '.bak-' + Date.now();
      try { fs.renameSync(STATE_FILE, bak); console.log('⚠ state.json 已损坏，已移到 ' + path.basename(bak) + '，按空状态重建'); } catch {}
    }
    return { daily: {} };
  }
}

function saveState(state) {
  writeJsonAtomic(STATE_FILE, state);
}

function log(msg) {
  const line = `[${new Date().toLocaleString('zh-CN')}] ${msg}`;
  fs.mkdirSync(CONFIG.dataDir, { recursive: true });
  fs.appendFileSync(LOG_FILE, line + '\r\n', 'utf8');
  console.log(line);
}

function saveProgress(p) {
  writeJsonAtomic(PROGRESS_FILE, { ...p, updatedAt: new Date().toISOString() });
}

// ---- cookie 存档 ----

function loadCookies() {
  try { return JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8')); }
  catch { return null; }
}

function saveCookies(cookies, source) {
  writeJsonAtomic(COOKIE_FILE, { savedAt: new Date().toISOString(), source, cookies });
}

function buildCookieHeader(cookies) {
  return (cookies || [])
    .filter(c => /(^|\.)modelscope\.cn$/i.test(c.domain || '') && c.value)
    .map(c => `${c.name}=${c.value}`)
    .join('; ');
}

const apiHeaders = hdr => ({ 'Cookie': hdr, 'User-Agent': UA, 'Referer': OVERVIEW_URL });

// ---- 直接 HTTP（无需浏览器）----

async function directCheck() {
  const saved = loadCookies();
  if (!saved || !Array.isArray(saved.cookies) || !saved.cookies.length) return { ok: false, reason: '没有存档的 cookie' };
  const hdr = buildCookieHeader(saved.cookies);
  if (!hdr) return { ok: false, reason: '没有存档的 cookie' };

  try {
    // 10 秒超时：网络挂起时快速失败走浏览器兜底，而不是无限挂住
    const sig = () => AbortSignal.timeout(10000);
    const r1 = await fetch('https://modelscope.cn/api/v1/users/info', { headers: apiHeaders(hdr), signal: sig() });
    const j1 = r1.status === 200 ? await r1.json().catch(() => null) : null;
    const d1 = (j1 && j1.Data) || null;
    if (!d1 || !d1.user_id) return { ok: false, reason: `cookie 失效（users/info ${r1.status}）` };
    const me = { userId: String(d1.user_id), userName: d1.user_name || '' };

    const r2 = await fetch('https://modelscope.cn/openapi/v1/magicubes/balance', { headers: apiHeaders(hdr), signal: sig() });
    const j2 = r2.status === 200 ? await r2.json().catch(() => null) : null;
    const d2 = (j2 && j2.data) || null;
    if (!d2 || typeof d2.total_balance !== 'number') return { ok: false, reason: `魔粒查询失败（balance ${r2.status}）`, me };
    return { ok: true, via: 'direct', me, bal: { total: d2.total_balance, available: d2.available_balance, frozen: d2.frozen_amount } };
  } catch (e) {
    return { ok: false, reason: '网络错误: ' + e.message };
  }
}

// ---- 浏览器路径（SSO 续期 + cookie 重导出）----

async function browserCheck(progress) {
  const ctx = await chromium.launchPersistentContext(CONFIG.profileDir, {
    channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 },
  });
  try {
    const page = ctx.pages()[0] || await ctx.newPage();
    progress.message = '打开概览页（SSO 续期中）…'; saveProgress(progress);
    await page.goto(OVERVIEW_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2500);

    progress.message = '检查登录状态…'; saveProgress(progress);
    const res = await page.evaluate(async () => {
      try {
        const r1 = await fetch('/api/v1/users/info', { credentials: 'include' });
        const j1 = r1.status === 200 ? await r1.json().catch(() => null) : null;
        const d1 = (j1 && j1.Data) || null;
        if (!d1 || !d1.user_id) return { ok: false };
        const r2 = await fetch('/openapi/v1/magicubes/balance', { credentials: 'include' });
        const j2 = r2.status === 200 ? await r2.json().catch(() => null) : null;
        const d2 = (j2 && j2.data) || null;
        if (!d2 || typeof d2.total_balance !== 'number') return { ok: false, me: { userId: String(d1.user_id), userName: d1.user_name || '' } };
        return { ok: true, me: { userId: String(d1.user_id), userName: d1.user_name || '' }, bal: { total: d2.total_balance, available: d2.available_balance, frozen: d2.frozen_amount } };
      } catch (e) { return { ok: false, err: e.message }; }
    });

    if (!res.ok) {
      if (res.me) return { ok: false, reason: `已登录（${res.me.userName}）但魔粒查询失败`, me: res.me };
      return { ok: false, reason: res.err || '浏览器中也是未登录' };
    }

    // 续期成功：重新导出 cookie，让之后的检查走快速通道
    const cookies = await ctx.cookies();
    saveCookies(cookies, 'browser-self-heal');
    log(`SSO 续期成功，已重新导出 ${cookies.length} 条 cookie`);
    return { ok: true, via: 'browser', me: res.me, bal: res.bal };
  } finally {
    await ctx.close().catch(() => {});
  }
}

// ---- 主流程 ----

(async () => {
  const day = today();
  const progress = {
    status: 'running', date: day, startedAt: new Date().toISOString(),
    balance: null, minBalance: CONFIG.minBalance, ok: null, message: '检查 cookie 存档…',
  };
  saveProgress(progress);

  try {
    console.log('魔搭每日签到 —— 访问即视为登录，检查魔粒余额');
    console.log(`达标线：魔粒 >= ${CONFIG.minBalance}\n`);

    let result = await directCheck();

    if (!result.ok) {
      if (result.reason && result.reason.includes('没有存档')) {
        console.log('[1/3] 没有存档的 cookie，走浏览器路径…');
      } else {
        console.log(`[1/3] cookie 快速通道失败（${result.reason}），尝试浏览器 SSO 续期…`);
      }
      result = await browserCheck(progress);
    } else {
      console.log(`[1/3] cookie 快速通道 OK：${result.me.userName} (${result.me.userId})`);
    }

    if (!result.ok) {
      if (result.me) {
        // 已登录但魔粒接口失败：别误报成「未登录」（cookie 还有效，不需要重新登录）
        log(`已登录（${result.me.userName}）但魔粒查询失败（${result.reason}）`);
        progress.status = 'error';
        progress.message = `已登录但魔粒查询失败: ${result.reason}`;
        saveProgress(progress);
        process.exitCode = 3;
      } else {
        log(`未登录或登录已过期（${result.reason}），请先双击「魔搭登录.bat」`);
        progress.status = 'error';
        progress.message = '未登录，请先运行 魔搭登录.bat';
        saveProgress(progress);
        process.exitCode = 2;
      }
      return;
    }

    console.log(`[2/3] 查询魔粒…（${result.via === 'direct' ? '直接 HTTP' : '浏览器续期'}）`);
    const bal = result.bal;
    console.log(`[3/3] 魔粒：${bal.total}（可用 ${bal.available}，冻结 ${bal.frozen}）`);
    console.log('');

    const ok = bal.total >= CONFIG.minBalance;
    const state = loadState();
    state.daily = state.daily || {};
    const rec = { balance: bal.total, ok, visited: true, at: new Date().toISOString() };
    const old = state.daily[day];
    // 当天首次达标即锁定：之后重跑（余额被消耗掉线）不能把它翻成「未达标」
    state.daily[day] = (old && old.ok) ? Object.assign({}, old, { visited: true }) : rec;
    state.last = rec;
    // 只留最近 7 天，防止 daily 无限增长
    const days = Object.keys(state.daily).sort();
    while (days.length > 7) delete state.daily[days.shift()];
    saveState(state);

    progress.status = 'done';
    progress.balance = bal.total;
    progress.ok = ok;

    if (ok) {
      progress.message = `完成：魔粒 ${bal.total} >= ${CONFIG.minBalance}`;
      log(`✅ 签到完成：魔粒 ${bal.total} >= ${CONFIG.minBalance}`);
    } else {
      progress.message = `魔粒不足：${bal.total} < ${CONFIG.minBalance}`;
      log(`⚠️ 魔粒不足：${bal.total} < ${CONFIG.minBalance}，请检查账号状态`);
      process.exitCode = 3;
    }
    saveProgress(progress);
  } catch (e) {
    // 顶层兜底：之前任何异常（profile 被占用 / 页面超时 / 浏览器崩溃）都是裸崩，
    // progress.json 永远卡在 running、run.log 无记录
    console.log('运行出错: ' + e.message);
    log('运行出错: ' + (e.stack || e.message));
    progress.status = 'error';
    progress.message = '出错: ' + e.message;
    saveProgress(progress);
    process.exitCode = process.exitCode || 1;
  }
})();