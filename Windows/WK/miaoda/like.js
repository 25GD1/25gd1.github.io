/**
 * 秒哒每日点赞脚本
 *
 * 规则（官方 rewardList）：点赞他人应用 = 1 秒点/次，每日上限 20 秒点。
 *
 * 方式：用独立 Edge profile 直接调接口（秒哒登录没有魔搭那么严，profile 方式够用）。
 * 登录过期时运行 node login.js（普通浏览器窗口，滑块可正常通过）。
 *
 * 特性：
 *  - 只点 isLike=false 的项目，本地记录再兜一层，绝不重复点赞
 *  - 实时进度：控制台进度条 + data/progress.json
 *  - 随时停止：Ctrl+C 或 stop.bat
 *  - 结束时核对秒点余额，不足会补赞（最多 maxExtraLikes）
 *
 * 用法：
 *   node login.js     第一次 / 掉登录时，手动登录一次
 *   node like.js      每天运行
 *   node status.js    查看当前进度
 *   stop.bat          中途停止
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CONFIG = {
  dailyLikes: 20,        // 每天目标点赞数
  maxExtraLikes: 20,     // 秒点不够时最多再补这么多
  minPoints: 20,         // 完成后秒点余额目标（>= 20）
  pageSize: 50,          // 每页拉取数量（接口上限 50）
  pageRange: 20,         // 在前 20 页（约 1000 个项目）里挑
  delayMin: 3000,        // 两次点赞之间最小间隔(ms)
  delayMax: 7000,        // 最大间隔(ms)
  profileDir: path.join(__dirname, 'profile'),
  dataDir: path.join(__dirname, 'data'),
};

const STATE_FILE = path.join(CONFIG.dataDir, 'state.json');
const LOG_FILE = path.join(CONFIG.dataDir, 'run.log');
const PROGRESS_FILE = path.join(CONFIG.dataDir, 'progress.json');
const STOP_FILE = path.join(CONFIG.dataDir, 'stop.flag');
const LOCK_FILE = path.join(CONFIG.dataDir, 'like.lock');
const COOKIE_FILE = path.join(CONFIG.dataDir, 'cookies.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

// 目标数可以在 data/settings.json 里改（开机弹窗 boot-ask.js 也读这里，两边一致）
try {
  const st = JSON.parse(fs.readFileSync(path.join(CONFIG.dataDir, 'settings.json'), 'utf8'));
  for (const k of ['dailyLikes', 'maxExtraLikes', 'minPoints']) {
    if (Number.isFinite(st[k])) CONFIG[k] = st[k];
  }
} catch {}

/* 单实例锁：计划任务和手动双击并发时，第二个进程直接退出，
   避免它把第一个进程正在写的 progress.json 覆盖成 error */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return e.code === 'EPERM'; }
}

function acquireLock() {
  try {
    const old = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
    if (old && pidAlive(old.pid)) {
      console.log(`已有点赞进程在运行（pid ${old.pid}，启动于 ${old.at}）。`);
      console.log('想看进度请双击「查看秒哒进度.bat」；想停止请双击「停止秒哒点赞.bat」。');
      return false;
    }
  } catch {}
  try {
    fs.mkdirSync(CONFIG.dataDir, { recursive: true });
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), 'utf8');
  } catch (e) { console.log('⚠ 写锁文件失败（不影响运行）: ' + e.message); }
  return true;
}

function releaseLock() {
  try {
    const cur = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
    if (cur && cur.pid === process.pid) fs.unlinkSync(LOCK_FILE);
  } catch {}
}

let stopRequested = false;
// 演练模式：node like.js --dry-run 只走流程、显示进度，不会真的点赞
const DRY_RUN = process.argv.includes('--dry-run');

process.on('SIGINT', () => {
  stopRequested = true;
  console.log('\n收到停止信号(Ctrl+C)，正在安全退出……');
});

function checkStop() {
  if (!stopRequested && fs.existsSync(STOP_FILE)) {
    stopRequested = true;
    console.log('\n检测到 stop.bat 的停止标记，正在安全退出……');
  }
  return stopRequested;
}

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

// liked 只做本地去重（主去重靠服务端 isLike），只留最近 30 天，防止无限增长
function pruneLiked(state) {
  if (!state || !state.liked) return state;
  const cutoff = Date.now() - 30 * 86400000;
  for (const [id, ts] of Object.entries(state.liked)) {
    if (!ts || new Date(ts).getTime() < cutoff) delete state.liked[id];
  }
  return state;
}

function loadState() {
  try { return pruneLiked(JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); }
  catch (e) {
    if (fs.existsSync(STATE_FILE)) {
      const bak = STATE_FILE + '.bak-' + Date.now();
      try {
        fs.renameSync(STATE_FILE, bak);
        console.log('⚠ state.json 已损坏（可能是上次写入中途被打断），已移到 ' + path.basename(bak) + '，按空状态重建');
      } catch {}
    }
    return { liked: {}, daily: {} };
  }
}

function saveState(state) {
  writeJsonAtomic(STATE_FILE, state);
}

function log(msg) {
  const line = `[${new Date().toLocaleString('zh-CN')}] ${msg}`;
  fs.mkdirSync(CONFIG.dataDir, { recursive: true });
  fs.appendFileSync(LOG_FILE, line + '\r\n', 'utf8');
}

function writeProgress(p) {
  writeJsonAtomic(PROGRESS_FILE, { ...p, updatedAt: new Date().toISOString() });
  renderProgress(p);
}

let lastRenderLen = 0;
function barLine(p, suffix) {
  const width = 24;
  const ratio = Math.min(1, p.done / Math.max(1, p.target));
  const filled = Math.round(width * ratio);
  const bar = '█'.repeat(filled) + '░'.repeat(width - filled);
  const cur = p.currentProject ? ` 当前:${p.currentProject}` : '';
  const pts = p.pointsAfter != null ? ` 秒点:${p.pointsAfter}` : '';
  const tail = suffix ? ` | ${suffix}` : '';
  return `  ${bar} ${p.done}/${p.target} (${Math.round(ratio * 100)}%)${pts}${cur}${tail}`;
}

function renderLine(text) {
  process.stdout.write('\r' + text + ' '.repeat(Math.max(0, lastRenderLen - text.length)));
  lastRenderLen = text.length;
}

function renderProgress(p, suffix) {
  renderLine(barLine(p, suffix));
  if (p.done >= p.target || p.status === 'done' || p.status === 'stopped' || p.status === 'error') {
    process.stdout.write('\n');
    lastRenderLen = 0;
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// 分片等待：每 250ms 刷新一次倒计时，让窗口里始终能看到在动，同时检查停止指令
async function waitWithStop(ms, progress) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (checkStop()) { renderLine(''); return true; }
    if (progress) {
      const remain = Math.ceil((end - Date.now()) / 1000);
      renderLine(barLine(progress, `下一位 ${remain}s 后开始`));
    }
    await sleep(Math.min(250, end - Date.now()));
  }
  if (progress) renderLine(barLine(progress, ''));
  return false;
}
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
// 两次点赞之间的间隔（演练模式下缩短，方便快速看到进度效果）
const nextDelay = () => (DRY_RUN ? rand(700, 1200) : rand(CONFIG.delayMin, CONFIG.delayMax));
const shuffle = arr => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// ---- cookie 存档：秒哒登录 cookie 是会话级的，浏览器一关就丢，
//      登录时（login.js）导出存档，这里优先直接发 HTTP，不依赖浏览器 ----

function loadCookies() {
  try { return JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8')); }
  catch { return null; }
}

function saveCookies(cookies, source) {
  fs.mkdirSync(CONFIG.dataDir, { recursive: true });
  fs.writeFileSync(COOKIE_FILE, JSON.stringify({ savedAt: new Date().toISOString(), source, cookies }, null, 2), 'utf8');
}

function buildCookieHeader(cookies) {
  return (cookies || [])
    .filter(c => /(^|\.)miaoda\.cn$/i.test(c.domain || '') && c.value)
    .map(c => `${c.name}=${c.value}`)
    .join('; ');
}

/* 直接 HTTP 实现，接口与下面的浏览器版 page 函数一致 */
function makeHttpApi() {
  const saved = loadCookies();
  const hdr = buildCookieHeader(saved && saved.cookies);
  if (!hdr) return null;
  const H = { 'Cookie': hdr, 'User-Agent': UA, 'Referer': 'https://www.miaoda.cn/' };

  const call = async (url, opts) => {
    const r = await fetch(url, { ...opts, headers: { ...H, ...(opts && opts.headers) } });
    return { status: r.status, json: r.status === 200 ? await r.json().catch(() => null) : null };
  };

  return {
    _http: true,
    async whoAmI() {
      const { status, json } = await call('https://www.miaoda.cn/api/miaoda/access/user/bootstrap');
      const user = json && json.data && json.data.user;
      if (status !== 200 || !user || !user.userId) return { ok: false, status };
      return { ok: true, userId: user.userId, nickname: user.nickname || user.username };
    },
    async getPoints() {
      const { status, json } = await call('https://www.miaoda.cn/api/miaoda/score/query_recharge');
      const d = json && json.data;
      if (status !== 200 || !d) return { ok: false, status };
      return { ok: true, sumScore: Number(d.sumScore ?? 0), dayRemainingScore: Number(d.dayRemainingScore ?? 0) };
    },
    async fetchSquare(pageNo) {
      let j;
      try {
        const { status, json } = await call('https://www.miaoda.cn/api/miaoda/public/square/list', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            size: CONFIG.pageSize, allowCopy: null, category: '', activityType: '',
            filter: 'all', name: '', page: pageNo, source: 'web',
          }),
        });
        if (status !== 200) return { ok: false, error: 'HTTP ' + status, items: [] };
        j = json;
      } catch (e) { return { ok: false, error: '网络 ' + e.message, items: [] }; }
      if (!j || j.status !== 0 || !j.data) return { ok: false, error: (j && (j.msg || j.message) || 'status=' + (j && j.status)), items: [] };
      return { ok: true, items: j.data.items || [] };
    },
    async likeApp(appId) {
      const r = await fetch('https://www.miaoda.cn/api/miaoda/app/operation/likes', {
        method: 'POST',
        headers: { ...H, 'Content-Type': 'application/json', 'x-app-id': appId },
        body: JSON.stringify({ appid: appId, status: 1 }),
      });
      const j = r.status === 200 ? await r.json().catch(() => null) : null;
      return { httpStatus: r.status, status: j && j.status, msg: (j && (j.msg || j.message)) || '' };
    },
  };
}

async function whoAmI(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/miaoda/access/user/bootstrap', { credentials: 'include' });
    if (r.status !== 200) return { ok: false, status: r.status };
    const j = await r.json();
    const user = j && j.data && j.data.user;
    if (!user || !user.userId) return { ok: false, status: r.status };
    return { ok: true, userId: user.userId, nickname: user.nickname || user.username };
  });
}

async function getPoints(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/miaoda/score/query_recharge', { credentials: 'include' });
    if (r.status !== 200) return { ok: false, status: r.status };
    const j = await r.json();
    const d = j && j.data;
    if (!d) return { ok: false, status: r.status };
    return { ok: true, sumScore: Number(d.sumScore ?? 0), dayRemainingScore: Number(d.dayRemainingScore ?? 0) };
  });
}

async function fetchSquare(page, pageNo) {
  return page.evaluate(async ({ pageNo, pageSize }) => {
    let r;
    try {
      r = await fetch('/api/miaoda/public/square/list', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          size: pageSize, allowCopy: null, category: '', activityType: '',
          filter: 'all', name: '', page: pageNo, source: 'web',
        }),
      });
    } catch (e) { return { ok: false, error: '网络 ' + e.message, items: [] }; }
    if (r.status !== 200) return { ok: false, error: 'HTTP ' + r.status, items: [] };
    let j;
    try { j = await r.json(); } catch { return { ok: false, error: '响应不是 JSON', items: [] }; }
    if (j.status !== 0 || !j.data) return { ok: false, error: (j.msg || j.message || 'status=' + j.status), items: [] };
    return { ok: true, items: j.data.items || [] };
  }, { pageNo, pageSize: CONFIG.pageSize });
}

async function likeApp(page, appId) {
  return page.evaluate(async appId => {
    const r = await fetch('/api/miaoda/app/operation/likes', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'x-app-id': appId },
      body: JSON.stringify({ appid: appId, status: 1 }),
    });
    let j = null;
    try { j = await r.json(); } catch {}
    return { httpStatus: r.status, status: j && j.status, msg: (j && (j.msg || j.message)) || '' };
  }, appId);
}

(async () => {
  // 清掉上次残留的停止标记，避免误停止
  if (fs.existsSync(STOP_FILE)) fs.unlinkSync(STOP_FILE);

  // 单实例锁：已有实例在跑时直接退出，不碰它的 progress.json
  if (!acquireLock()) process.exit(1);

  console.log('秒哒每日点赞 —— 运行中可按 Ctrl+C，或双击「停止秒哒点赞.bat」随时停止');
  console.log('另开窗口双击「查看秒哒进度.bat」可看详细进度\n');

  const state = loadState();
  const day = today();
  const doneToday = DRY_RUN ? 0 : ((state.daily && state.daily[day]) || 0);

  if (!DRY_RUN && doneToday >= CONFIG.dailyLikes) {
    console.log(`今天(${day})已经点过 ${doneToday} 个，今日任务已完成，所以没有进度可跑。`);
    console.log('（现在想看看进度效果，可以运行: node like.js --dry-run，只演练不点赞）');
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8')); } catch {}
    writeProgress({
      status: 'done', date: day, done: doneToday, target: CONFIG.dailyLikes,
      currentProject: '', pointsAfter: prev.date === day ? prev.pointsAfter : null,
      message: '今日已完成',
    });
    releaseLock();
    return;
  }

  const progress = {
    status: 'running', date: day, startedAt: new Date().toISOString(),
    done: doneToday, target: CONFIG.dailyLikes, percent: 0,
    currentProject: '', pointsBefore: null, pointsAfter: null,
    earnedPoints: null, message: DRY_RUN ? '演练模式（不会真实点赞）' : '启动浏览器…',
  };
  writeProgress(progress);

  let exitCode = 0;
  let liked = 0;
  let ctx = null;
  let page = null;

  try {
    // ---- 先试 cookie 快速通道（不依赖浏览器），不行再开浏览器 ----
    let api = null;
    const httpApi = makeHttpApi();
    if (httpApi) {
      progress.message = '检查 cookie 存档…'; writeProgress(progress);
      const probe = await httpApi.whoAmI();
      if (probe.ok) {
        api = httpApi;
        log('cookie 快速通道 OK（账号 ' + probe.nickname + '），无需启动浏览器');
      }
    }
    if (!api) {
      console.log('[准备] 没有可用 cookie（未登录或已过期），改用浏览器（SSO 可能自动续期）…');
      ctx = await chromium.launchPersistentContext(CONFIG.profileDir, {
        channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 },
      });
      page = ctx.pages()[0] || await ctx.newPage();
      progress.message = '打开秒哒首页…'; writeProgress(progress);
      await page.goto('https://www.miaoda.cn/', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(1500);
      api = {
        whoAmI: () => whoAmI(page),
        getPoints: () => getPoints(page),
        fetchSquare: p => fetchSquare(page, p),
        likeApp: id => likeApp(page, id),
      };
    }

    const me = await api.whoAmI();
    if (!me.ok && !DRY_RUN) {
      log(`未登录或登录已过期（HTTP ${me.status}），请先双击「秒哒登录.bat」`);
      progress.status = 'error'; progress.message = '未登录，请先运行 秒哒登录.bat';
      writeProgress(progress);
      exitCode = 2;
      throw new Error('NOT_LOGGED_IN');
    }
    if (me.ok) log(`当前账号: ${me.nickname} (${me.userId})`);
    else log('演练模式：当前未登录，用演示项目跑一遍流程（不会请求点赞接口）');

    // 浏览器会话有效时重新导出 cookie，下次直接走快速通道
    if (me.ok && !api._http && page) {
      try {
        const cs = await page.context().cookies();
        saveCookies(cs, 'browser-run');
        log(`浏览器会话有效，已重新导出 ${cs.length} 条 cookie（下次将走快速通道）`);
      } catch {}
    }

    const points0 = DRY_RUN ? { ok: false } : await api.getPoints();
    progress.pointsBefore = points0.ok ? points0.sumScore : null;
    if (points0.ok) log(`当前秒点余额: ${points0.sumScore}`);

    // ---- 收集候选 ----
    progress.message = '收集候选项目中…'; writeProgress(progress);
    let candidates = [];
    if (DRY_RUN) {
      candidates = Array.from({ length: 60 }, (_, k) => ({
        appId: `demo-${k}`, name: `演示项目 ${k + 1}`, createdBy: '',
      }));
      log(`演练模式：使用 ${candidates.length} 个演示项目，仅用于展示进度`);
    } else {
      const pages = shuffle(Array.from({ length: CONFIG.pageRange }, (_, i) => i + 1));
      const seen = new Set();
      let scanned = 0, failedPages = 0, stopInScan = false;
      for (const pageNo of pages) {
        if (checkStop()) { stopInScan = true; break; }
        scanned++;
        process.stdout.write(`\r  扫描广场第 ${scanned}/${pages.length} 页，已找到 ${candidates.length} 个可点赞项目…   `);
        const res = await api.fetchSquare(pageNo);
        if (!res.ok) {
          failedPages++;
          process.stdout.write(`\r  扫描广场第 ${scanned}/${pages.length} 页失败（${res.error}），已找到 ${candidates.length} 个   `);
          continue;
        }
        for (const it of res.items) {
          if (!it || !it.appId) continue;
          if (it.isLike) continue;
          if (state.liked && state.liked[it.appId]) continue;
          if (String(it.createdBy) === String(me.userId)) continue;
          if (seen.has(it.appId)) continue;
          seen.add(it.appId);
          candidates.push(it);
        }
        if (candidates.length >= CONFIG.dailyLikes * 3) break;
      }
      process.stdout.write('\r' + ' '.repeat(60) + '\r');
      if (failedPages) log(`广场扫描：${failedPages}/${scanned} 页拉取失败`);
    }

    if (!candidates.length) {
      if (stopInScan) {
        log('扫描中被手动停止');
        progress.status = 'stopped';
        progress.message = `已停止，今日完成 ${progress.done}/${CONFIG.dailyLikes}`;
        writeProgress(progress);
        return;
      }
      if (scanned > 0 && failedPages === scanned) {
        // 接口整体失败（限流/网络/掉登录），不能当成「没有候选」报成功
        log('广场接口全部请求失败，无法收集候选（网络或接口问题，不是真的没有项目）');
        progress.status = 'error';
        progress.message = '广场接口连续失败，请稍后重试';
        writeProgress(progress);
        exitCode = 4;
        return;
      }
      log('没有找到可点赞的项目（可能都点过了）');
      progress.status = 'done'; progress.message = '没有可点赞的项目';
      writeProgress(progress);
      return;
    }

    log(`候选项目 ${candidates.length} 个，本次计划点 ${Math.min(CONFIG.dailyLikes - doneToday, candidates.length)} 个`);
    progress.message = '点赞中…';
    progress.currentProject = '';
    writeProgress(progress);

    // ---- 点赞循环 ----
    async function likeOne(it) {
      progress.currentProject = it.name;
      writeProgress(progress);

      if (DRY_RUN) {
        await sleep(900);
        liked++;
        progress.done = doneToday + liked;
        progress.percent = Math.round(progress.done / progress.target * 100);
        log(`[演练] #${progress.done} ${it.name} (${it.appId})`);
        return true;
      }

      let res = await api.likeApp(it.appId);
      if (res.httpStatus !== 200 || res.status !== 0) {
        await sleep(5000);
        res = await api.likeApp(it.appId);
      }
      if (res.httpStatus === 200 && res.status === 0) {
        liked++;
        state.liked = state.liked || {};
        state.liked[it.appId] = new Date().toISOString();
        state.daily = state.daily || {};
        state.daily[day] = doneToday + liked;
        saveState(state);
        progress.done = doneToday + liked;
        progress.percent = Math.round(progress.done / progress.target * 100);
        log(`赞 #${progress.done} 成功: ${it.name} (${it.appId})`);
        return true;
      }
      log(`赞失败: ${it.name} (${it.appId}) -> HTTP ${res.httpStatus} ${res.msg}`);
      return false;
    }

    let i = 0;
    while (i < candidates.length && doneToday + liked < CONFIG.dailyLikes) {
      if (checkStop()) break;
      const ok = await likeOne(candidates[i]);
      i++;
      writeProgress(progress);
      if (ok && doneToday + liked < CONFIG.dailyLikes) await waitWithStop(nextDelay(), progress);
    }

    // ---- 补赞：确认秒点达标 ----
    if (!checkStop() && !DRY_RUN) {
      progress.message = '核对秒点中…'; writeProgress(progress);
      const p1 = await api.getPoints();
      if (p1.ok) progress.pointsAfter = p1.sumScore;
      const earned = p1.ok && progress.pointsBefore != null ? p1.sumScore - progress.pointsBefore : null;
      progress.earnedPoints = earned;
      log(`点赞 ${liked} 个，秒点 ${progress.pointsBefore} -> ${progress.pointsAfter}（本次获得 ${earned}）`);

      const needMore = p1.ok && (earned < CONFIG.minPoints) && (p1.sumScore < CONFIG.minPoints);
      if (needMore) {
        log(`秒点未达标（当前 ${p1.sumScore} < ${CONFIG.minPoints}），开始补赞，最多补 ${CONFIG.maxExtraLikes} 个…`);
        let extra = 0;
        while (extra < CONFIG.maxExtraLikes && i < candidates.length) {
          if (checkStop()) break;
          await likeOne(candidates[i]); i++; extra++;
          const p2 = await api.getPoints();
          if (p2.ok) {
            progress.pointsAfter = p2.sumScore;
            writeProgress(progress);
            if (p2.sumScore >= CONFIG.minPoints) { log(`秒点已达标: ${p2.sumScore}`); break; }
          }
          await waitWithStop(nextDelay(), progress);
        }
      }
    }

    progress.done = doneToday + liked;
    if (!DRY_RUN) {
      progress.pointsAfter = progress.pointsAfter != null
        ? progress.pointsAfter
        : (await api.getPoints().then(p => (p.ok ? p.sumScore : null)).catch(() => null));
    }

    const targetOk = progress.pointsAfter != null && progress.pointsAfter >= CONFIG.minPoints;
    if (DRY_RUN) {
      progress.status = 'done';
      progress.message = `演练完成：${progress.done} 个（未真实点赞，也没写记录）`;
      log(progress.message);
    } else if (checkStop()) {
      progress.status = 'stopped';
      progress.message = `已停止，今日完成 ${progress.done}/${CONFIG.dailyLikes}，秒点 ${progress.pointsAfter}`;
      log(`已手动停止，今日累计 ${progress.done} 个，秒点 ${progress.pointsAfter}`);
    } else {
      progress.status = 'done';
      progress.message = targetOk
        ? `完成，今日 ${progress.done} 个，秒点 ${progress.pointsAfter}`
        : `完成但秒点不足 ${CONFIG.minPoints}（当前 ${progress.pointsAfter}）`;
      log(progress.message);
      if (!targetOk) exitCode = 3;
    }
    writeProgress(progress);
  } catch (e) {
    if (e.message !== 'NOT_LOGGED_IN') {
      log('运行出错: ' + e.message);
      progress.status = 'error';
      progress.message = '出错: ' + e.message;
      writeProgress(progress);
      exitCode = exitCode || 1;
    }
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    releaseLock();
  }

  process.exitCode = exitCode;
})();