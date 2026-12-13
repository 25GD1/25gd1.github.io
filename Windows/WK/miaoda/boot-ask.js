/**
 * 开机签到询问（秒哒 + 魔搭 合并版）
 *
 * 每次登录进桌面（开机且非锁屏）后自动运行：
 *   - 两个项目今天都完成了 → 不弹窗，静默退出
 *   - 否则弹一个置顶窗口，问是否执行今天的签到
 *       是 → 打开「启动每日签到.bat」，两个项目依次跑（已完成的会自动跳过）
 *       否 / 120 秒不点 → 今天跳过
 *
 * 由「每日签到设定.bat」的菜单开启/关闭（开启 = 启动文件夹里放 开机签到.vbs）。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// 本文件在 WK\miaoda 下，根目录是上一级
const MIAODA = __dirname;
const WK = path.join(MIAODA, '..');
const MIAODA_STATE = path.join(MIAODA, 'data', 'state.json');
const MS_STATE = path.join(WK, 'moda', 'data', 'state.json');
const LAUNCHER = path.join(WK, '启动每日签到.bat');
const LOG_FILE = path.join(MIAODA, 'data', 'boot-ask.log');
const POPUP_TIMEOUT_SEC = 120;
let MIAODA_TARGET = 20;
try {
  const st = JSON.parse(fs.readFileSync(path.join(MIAODA, 'data', 'settings.json'), 'utf8'));
  if (Number.isFinite(st.dailyLikes)) MIAODA_TARGET = st.dailyLikes;
} catch {}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function log(msg) {
  try {
    fs.mkdirSync(MIAODA, { recursive: true });
    fs.appendFileSync(LOG_FILE, `[${new Date().toLocaleString('zh-CN')}] ${msg}\r\n`, 'utf8');
  } catch {}
}

function miaodaStatus(day) {
  const s = readJson(MIAODA_STATE);
  const n = (s && s.daily && s.daily[day]) || 0;
  return { done: n >= MIAODA_TARGET, detail: `今日 ${n}/${MIAODA_TARGET}` };
}

function modelscopeStatus(day) {
  const s = readJson(MS_STATE);
  const rec = (s && s.daily && s.daily[day]) || null;
  if (!rec) return { done: false, detail: '今日未访问' };
  // 当天访问成功即锁定为已完成（余额只作首次签到判断，之后会消耗、会波动，不再用来判完成）
  return { done: true, detail: `魔粒 ${rec.balance}${rec.ok ? '' : '（当时未达标，访问已记录）'}` };
}

const day = today();
const m = miaodaStatus(day);
const ms = modelscopeStatus(day);

if (m.done && ms.done) {
  log('开机询问：两项今日均已完成，不弹窗');
  return;
}

const lines = [
  '是否执行今天的签到？',
  '',
  `· 秒哒：${m.done ? '已完成' : `待完成（点赞 20 个，约 2 分钟）`}${m.done ? `（${m.detail}）` : ''}`,
  `· 魔搭：${ms.done ? '已完成' : '待完成（访问概览页，确认魔粒 >= 250）'}${ms.done ? `（${ms.detail}）` : ''}`,
  '',
  '【是】立即开始（已完成的会自动跳过）',
  '【否】今天先不跑',
].join('\n');

function ask() {
  const ps = `$s = New-Object -ComObject WScript.Shell; ` +
    `$r = $s.Popup('${lines.replace(/'/g, "''")}', ${POPUP_TIMEOUT_SEC}, '每日签到', 4 + 32 + 262144); ` +
    `exit $r`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
    windowsHide: true,
    timeout: (POPUP_TIMEOUT_SEC + 30) * 1000,
  });
  return r.status === 6; // 6=是, 7=否, -1=超时
}

log(`开机询问：弹出（秒哒 ${m.done ? '已完成' : '待完成'}，魔搭 ${ms.done ? '已完成' : '待完成'}）`);

if (process.argv.includes('--dry')) {
  console.log('--- dry run ---');
  console.log(lines);
  console.log(`秒哒: ${m.detail} / 魔搭: ${ms.detail}`);
  return;
}

const yes = ask();

if (yes) {
  log('开机询问：选择执行，打开每日签到窗口');
  spawnSync('cmd.exe', ['/c', 'start', '', LAUNCHER], { windowsHide: true });
} else {
  log('开机询问：选择跳过');
}