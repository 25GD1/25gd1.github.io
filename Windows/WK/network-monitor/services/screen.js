require('../lib/parent'); // hub 托管：干净退出 + 孤儿自灭

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const { cfg } = require('../lib/config');
const U = require('../lib/util');

/* ============ 配置（config.json 的 screen 段） ============ */
const OFF_AT = cfg.screen.offAt || '23:00';
const WORKDAY_ON_AT = cfg.screen.workdayOnAt || '11:30';
const HOLIDAY_ON_AT = cfg.screen.holidayOnAt || '08:00';
const HOLIDAYS = cfg.screen.holidays || [];
const WORKDAYS = cfg.screen.workdays || [];

/* ============ 日志 + PID 文件 ============ */
const LOG_FILE = path.join(U.ensureDataDir('logs'), 'screen-schedule.log');
const PID_FILE = path.join(U.ensureDataDir('logs'), 'screen-schedule.pid');

function log(msg) {
  const line = `[${new Date().toLocaleString('zh-CN')}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) {}
}

/* 写 pid 文件，供外部检测进程是否存活 */
fs.writeFileSync(PID_FILE, String(process.pid));
process.on('exit', () => {
  try { fs.unlinkSync(PID_FILE); } catch (e) {}
});

/* ============ 工作日判断 ============ */
function isWorkday() {
  const t = U.localDate();
  if (WORKDAYS.includes(t)) return true;
  if (HOLIDAYS.includes(t)) return false;
  const wd = new Date().getDay();
  return wd >= 1 && wd <= 5;
}

/* ============ 显示器控制 ============ */
function monitorOff() {
  const cmd = `powershell -WindowStyle Hidden -Command "(Add-Type '[DllImport(\\"user32.dll\\")]public static extern int SendMessage(int hWnd,int hMsg,int wParam,int lParam);' -Name a -Pas)::SendMessage(-1,0x0112,0xF170,2)"`;
  exec(cmd, { windowsHide: true }, (err) => {
    if (err) log('❌ 关屏失败: ' + err.message);
    else log('💤 关屏成功');
  });
}
function monitorOn() {
  const cmd = `powershell -WindowStyle Hidden -Command "$w = New-Object -ComObject wscript.shell; $w.SendKeys('{F15}')"`;
  exec(cmd, { windowsHide: true }, (err) => {
    if (err) log('❌ 唤醒失败: ' + err.message);
    else log('☀️ 唤醒成功');
  });
}

/* ============ 已执行记录（防止同一分钟重复触发） ============ */
const executed = new Set();

function tick() {
  const now = new Date();
  const hhmm = U.pad(now.getHours()) + ':' + U.pad(now.getMinutes());
  const key = U.localDate() + ' ' + hhmm;

  if (executed.has(key)) return;

  const workday = isWorkday();
  const dayType = workday ? '工作日' : '节假日';

  let action = null;
  if (hhmm === OFF_AT) {
    action = 'off';
  } else if (workday && hhmm === WORKDAY_ON_AT) {
    action = 'on';
  } else if (!workday && hhmm === HOLIDAY_ON_AT) {
    action = 'on';
  }

  if (!action) return;

  executed.add(key);
  if (executed.size > 200) {
    const keys = Array.from(executed);
    keys.slice(0, 100).forEach(k => executed.delete(k));
  }

  log(`⚡ [${dayType}] ${hhmm} → ${action === 'on' ? '唤醒显示器' : '关闭显示器'}`);
  if (action === 'off') monitorOff();
  else monitorOn();
}

/* ============ 每分钟精确对齐调度 ============ */
let lastRunMinute = -1;

function scheduleNext() {
  const now = new Date();
  const msToNext = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 200;

  setTimeout(() => {
    try {
      const curMin = Math.floor(Date.now() / 60000);
      if (curMin !== lastRunMinute) {
        lastRunMinute = curMin;
        tick();
      }
    } catch (e) {
      log('❌ tick 异常: ' + e.message);
    }
    scheduleNext();
  }, msToNext);
}

/* ============ 启动 ============ */
log('═══════════════════════════════════════');
log('  屏幕定时器已启动');
log(`  工作日 → ${OFF_AT} 关屏 / ${WORKDAY_ON_AT} 唤醒`);
log(`  节假日 → ${OFF_AT} 关屏 / ${HOLIDAY_ON_AT} 唤醒`);
log('  日志文件: ' + LOG_FILE);
log('  PID 文件: ' + PID_FILE);
log('  进程 PID: ' + process.pid);
log('═══════════════════════════════════════');

tick();
scheduleNext();
