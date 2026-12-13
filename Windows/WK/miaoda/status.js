/**
 * 查看点赞进度：node status.js（或双击 status.bat）
 * 读取 data/progress.json 和 data/run.log
 */

const fs = require('fs');
const path = require('path');

const PROGRESS = path.join(__dirname, 'data', 'progress.json');
const STATE = path.join(__dirname, 'data', 'state.json');
const LOG = path.join(__dirname, 'data', 'run.log');

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

const p = readJson(PROGRESS);
const s = readJson(STATE);

const d = new Date();
const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const doneToday = (s && s.daily && s.daily[day]) || 0;
const totalLiked = s && s.liked ? Object.keys(s.liked).length : 0;

console.log('========================================');
console.log('  秒哒每日点赞 · 进度');
console.log('========================================');

if (!p) {
  console.log('还没有运行过。请先运行: node login.js 然后 node like.js');
} else {
  const width = 30;
  const target = p.target || 20;
  const done = Math.min(p.done || 0, target);
  const filled = Math.round(width * done / Math.max(1, target));
  console.log(`  状态    : ${p.status}`);
  if (p.date && p.date !== day) console.log(`  （以上是 ${p.date} 的运行结果，今天还没跑过）`);
  if (p.status === 'running' && p.updatedAt && Date.now() - new Date(p.updatedAt).getTime() > 10 * 60 * 1000) {
    console.log('  ⚠ 状态停在 running 已超 10 分钟，进程可能被强杀了；重新运行即可接续');
  }
  console.log(`  进度    : ${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${done}/${target}`);
  console.log(`  今日数量: ${p.done || 0}/${target}`);
  if (p.pointsBefore != null) console.log(`  秒点    : ${p.pointsBefore} -> ${p.pointsAfter != null ? p.pointsAfter : '查询中'}`);
  if (p.earnedPoints != null) console.log(`  本次获得: ${p.earnedPoints} 秒点`);
  if (p.currentProject) console.log(`  当前项目: ${p.currentProject}`);
  console.log(`  更新时间: ${p.updatedAt || '-'}`);
  console.log(`  说明    : ${p.message || ''}`);
}

console.log('----------------------------------------');
console.log(`  今日已赞: ${doneToday} 个`);
console.log(`  累计记录: ${totalLiked} 个项目（去重用）`);

if (fs.existsSync(LOG)) {
  const lines = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).slice(-8);
  if (lines.length) {
    console.log('----------------------------------------');
    console.log('  最近日志:');
    for (const l of lines) console.log('  ' + l);
  }
}
console.log('========================================');
