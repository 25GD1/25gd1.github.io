/**
 * 重置秒哒登录状态（带确认）
 * 用法: node reset-login.js
 *
 * 注意：只有怀疑 profile 被风控标记、滑块一直不过时才用。
 * 重置前请先确认登录窗口已关闭，否则删除会失败。
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const PROFILE = path.join(__dirname, 'profile');
const DATA = path.join(__dirname, 'data');
const LOG = path.join(DATA, 'run.log');

function log(msg) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(LOG, `[${new Date().toLocaleString('zh-CN')}] ${msg}\r\n`, 'utf8');
  } catch {}
}

(async () => {
  console.log(`将清除秒哒登录状态：${PROFILE}`);
  console.log('清除后需要重新双击「秒哒登录.bat」登录。');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = await new Promise(r => {
    let done = false;
    const finish = v => { if (!done) { done = true; try { rl.close(); } catch {} r((v || '').trim()); } };
    rl.question('确认重置？(y/N) ', v => finish(v));
    rl.on('close', () => finish(''));
  });
  if (!/^y/i.test((ans || '').trim())) {
    console.log('已取消，未做任何改动。');
    return;
  }
  try {
    fs.rmSync(PROFILE, { recursive: true, force: true });
    console.log('已重置。请双击「秒哒登录.bat」重新登录。');
    log('手动重置登录状态（profile 已清空）');
  } catch (e) {
    console.log('重置失败（登录窗口可能还开着，请先关闭那个 Edge 窗口再试）: ' + e.message);
    process.exitCode = 1;
  }
})();