/**
 * 每日签到（秒哒 + 魔搭）定时器设定（Windows 计划任务）
 *
 * 用法（在 WK\miaoda 目录下，或直接双击 WK\每日签到设定.bat）：
 *   node schedule.js            交互式菜单
 *   node schedule.js 09:30      直接设定每天 09:30
 *   node schedule.js --show     查看当前设定
 *   node schedule.js --delete   删除定时
 *   node schedule.js --boot-on    开启开机检测（登录进桌面后弹窗询问是否签到）
 *   node schedule.js --boot-off   关闭开机检测
 *
 * 说明：计划任务默认「仅在用户登录时运行」，到点会打开 WK 下的启动脚本窗口。
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const TASK_NAME = '每日签到（秒哒+魔搭）';
const LEGACY_TASK = '秒哒每日点赞';
const LAUNCHER = path.join(__dirname, '..', '启动每日签到.bat');
const DATA_DIR = path.join(__dirname, 'data');
const SCHEDULE_FILE = path.join(DATA_DIR, 'schedule.json');

// 开机检测：登录后自动触发 WK\boot-ask.bat → miaoda\boot-ask.js（隐藏窗口弹框询问，秒哒+魔搭合并）
// 注意：bat 和 vbs 都必须保持纯 ASCII（vbs 内容不能有中文/BOM），
// 否则 wscript 按 GBK 解析会语法错误或路径乱码，静默失败
const BOOT_ASK_BAT = path.join(__dirname, '..', 'boot-ask.bat');
const STARTUP_DIR = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const BOOT_VBS = path.join(STARTUP_DIR, '开机签到.vbs');
const LEGACY_VBS = path.join(STARTUP_DIR, '秒哒开机签到.vbs');

function bootEnabled() {
  return fs.existsSync(BOOT_VBS);
}

function setBoot(on) {
  fs.mkdirSync(STARTUP_DIR, { recursive: true });
  // 清理旧版（只问秒哒的）vbs
  try { fs.unlinkSync(LEGACY_VBS); } catch {}
  if (on) {
    // 纯 ASCII 内容，不写 BOM（wscript 只认 ANSI/UTF-16，UTF-8 BOM 会导致语法错误）
    const vbs = 'Set sh = CreateObject("WScript.Shell")\r\n' +
      `sh.Run """${BOOT_ASK_BAT}""", 0, False\r\n`;
    fs.writeFileSync(BOOT_VBS, vbs, 'utf8');
    return true;
  }
  try { fs.unlinkSync(BOOT_VBS); } catch {}
  return true;
}

function readSchedule() {
  try { return JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8')); } catch { return null; }
}
function writeSchedule(obj) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(obj, null, 2), 'utf8');
}
function clearSchedule() {
  try { fs.unlinkSync(SCHEDULE_FILE); } catch {}
}

function taskExists(name = TASK_NAME) {
  const r = spawnSync('schtasks', ['/query', '/tn', name], { windowsHide: true });
  return r.status === 0;
}

function createTask(time) {
  const r = spawnSync('schtasks', [
    '/create', '/tn', TASK_NAME,
    '/tr', `"${LAUNCHER}"`,
    '/sc', 'DAILY', '/st', time, '/f',
  ], { windowsHide: true });
  // 旧的"只跑秒哒"任务删掉，避免一天跑两次
  if (taskExists(LEGACY_TASK)) {
    spawnSync('schtasks', ['/delete', '/tn', LEGACY_TASK, '/f'], { windowsHide: true });
  }
  return r.status === 0;
}

function deleteTask() {
  const r = spawnSync('schtasks', ['/delete', '/tn', TASK_NAME, '/f'], { windowsHide: true });
  if (taskExists(LEGACY_TASK)) {
    spawnSync('schtasks', ['/delete', '/tn', LEGACY_TASK, '/f'], { windowsHide: true });
  }
  return r.status === 0;
}

// 读旧任务（秒哒每日点赞）的触发时间，返回 "HH:MM" 或 null
function legacyTime() {
  if (!taskExists(LEGACY_TASK)) return null;
  const ps = `try { $t = (Get-ScheduledTask -TaskName '${LEGACY_TASK}').Triggers[0].StartBoundary; if ($t) { Write-Output $t } } catch {}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true });
  const m = String(r.stdout || '').trim().match(/T(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

// 把旧任务的时间迁移到新任务（菜单启动时自动做一次）
function migrateLegacy() {
  if (!taskExists(LEGACY_TASK)) return;
  if (taskExists(TASK_NAME)) {
    spawnSync('schtasks', ['/delete', '/tn', LEGACY_TASK, '/f'], { windowsHide: true });
    console.log(`  已清理旧任务「${LEGACY_TASK}」（新任务「${TASK_NAME}」已在运行）。`);
    return;
  }
  const t = legacyTime();
  if (t && createTask(t)) {
    writeSchedule({ taskName: TASK_NAME, time: t, launcher: LAUNCHER, createdAt: new Date().toLocaleString('zh-CN') });
    console.log(`  已把旧的秒哒定时（每天 ${t}）升级为「${TASK_NAME}」，现在会一次跑秒哒 + 魔搭。`);
  } else {
    console.log('  检测到旧任务「秒哒每日点赞」，请在菜单里重新设定一次时间以完成合并。');
  }
}

function isValidTime(t) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(t);
}

function show() {
  const s = readSchedule();
  const exists = taskExists();
  console.log('');
  if (exists) {
    console.log(`  计划任务「${TASK_NAME}」已存在。`);
    if (s && s.time) console.log(`  每天 ${s.time} 运行（设定于 ${s.createdAt}）`);
  } else if (s) {
    console.log(`  之前设定过每天 ${s.time}，但系统里已找不到这个计划任务（可能被删了或脚本目录被移动）。`);
  } else {
    console.log('  还没有设定定时。选 1 来设定。');
  }
  if (taskExists(LEGACY_TASK)) {
    console.log(`  检测到旧任务「${LEGACY_TASK}」，下次在这里设定时间会自动替换为合并版。`);
  }
  console.log(`  执行脚本: ${LAUNCHER}`);
  console.log(`  开机检测: ${bootEnabled() ? '已开启（登录进桌面后弹窗询问是否签到，秒哒+魔搭合并）' : '未开启'}`);
  console.log('');
}

function setTime(raw, onDone) {
  let time = (raw || '').trim();
  if (!time) time = '09:30';
  if (!isValidTime(time)) {
    console.log(`  时间格式不对: ${time}（要写成 24 小时制 HH:MM，例如 09:30、21:05）`);
    onDone(false);
    return;
  }
  if (!fs.existsSync(LAUNCHER)) {
    console.log(`  找不到启动脚本: ${LAUNCHER}`);
    onDone(false);
    return;
  }
  const ok = createTask(time);
  if (!ok) {
    console.log('  创建计划任务失败。如果是权限问题，可以用管理员身份重新运行本脚本。');
    onDone(false);
    return;
  }
  writeSchedule({ taskName: TASK_NAME, time, launcher: LAUNCHER, createdAt: new Date().toLocaleString('zh-CN') });
  console.log(`  已设定：每天 ${time} 自动运行（任务名「${TASK_NAME}」）`);
  console.log('  内容：秒哒点赞 20 个 + 魔搭访问签到（已完成的会自动跳过）。');
  console.log('  注意：计划任务默认「仅在用户登录时运行」，到点会打开一个签到窗口；电脑关机/未登录则不会跑。');
  onDone(true);
}

function remove(onDone) {
  const ok = deleteTask();
  clearSchedule();
  console.log(ok ? `  已删除计划任务「${TASK_NAME}」` : '  删除失败：系统里可能本来就没有这个任务。');
  onDone(true);
}

function toggleBoot(onDone) {
  const want = !bootEnabled();
  setBoot(want);
  if (want) {
    console.log('  已开启开机检测。');
    console.log('  每次开机登录进桌面后，会弹出窗口询问是否执行今天的签到（秒哒 + 魔搭）。');
    console.log('  两项都已完成的当天不会弹。点「是」才会真正开始。');
  } else {
    console.log('  已关闭开机检测，不再弹窗。');
  }
  onDone(true);
}

const argv = process.argv.slice(2);

if (argv.includes('--show')) { show(); return; }
if (argv.includes('--delete')) { remove(() => {}); return; }
if (argv.includes('--boot-on')) { setBoot(true); console.log('  已开启开机检测。'); return; }
if (argv.includes('--boot-off')) { setBoot(false); console.log('  已关闭开机检测。'); return; }
if (argv.length && /^\d{1,2}:\d{2}$/.test(argv[0])) {
  setTime(argv[0], () => {});
  return;
}

// 交互式菜单
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(res => rl.question(q, res));

(async () => {
  console.log('========================================');
  console.log('  每日签到（秒哒 + 魔搭）· 定时器设定');
  console.log('========================================');
  migrateLegacy();
  while (true) {
    show();
    console.log('  1. 设定 / 修改每天运行时间（秒哒 + 魔搭）');
    console.log('  2. 查看当前设定（未改动就直接回车跳过）');
    console.log('  3. 删除定时');
    console.log(`  4. ${bootEnabled() ? '关闭' : '开启'}开机检测（登录进桌面后弹窗询问是否签到）`);
    console.log('  0. 退出');
    let choice = await ask('  请输入数字: ');
    choice = (choice || '').trim();

    if (choice === '0') break;
    if (choice === '1') {
      const t = await ask('  输入每天运行时间（24 小时制，如 09:30，直接回车=09:30）: ');
      const done = await new Promise(res => setTime(t, res));
      if (done) {
        const more = await ask('  要不要现在试跑一次？会真实点赞（y/N，直接回车=不跑）: ');
        if (/^y/i.test((more || '').trim())) {
          console.log('  正在启动点赞窗口…');
          spawnSync('cmd', ['/c', 'start', '', LAUNCHER], { windowsHide: true });
        }
        break;
      }
    } else if (choice === '2') {
      console.log('  （上面就是当前设定）');
    } else if (choice === '3') {
      const sure = await ask('  确定删除定时？(y/N): ');
      if (/^y/i.test((sure || '').trim())) await new Promise(res => remove(res));
    } else if (choice === '4') {
      await new Promise(res => toggleBoot(res));
    } else {
      console.log('  请输入 0 / 1 / 2 / 3 / 4');
    }
  }
  rl.close();
})();
