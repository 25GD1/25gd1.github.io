/**
 * 查看魔搭签到状态：node status.js（或双击 WK\查看魔搭状态.bat）
 */

const fs = require('fs');
const path = require('path');

const PROGRESS = path.join(__dirname, 'data', 'progress.json');
const STATE = path.join(__dirname, 'data', 'state.json');
const LOG = path.join(__dirname, 'data', 'run.log');

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

const d = new Date();
const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const p = readJson(PROGRESS);
const s = readJson(STATE);
const todayRec = (s && s.daily && s.daily[day]) || null;

console.log('========================================');
console.log('  魔搭每日签到 · 状态');
console.log('========================================');
if (todayRec) {
  console.log(`  今日已访问: ${todayRec.at ? todayRec.at.replace('T', ' ').slice(0, 19) : '-'}`);
  console.log(`  今日魔粒  : ${todayRec.balance}`);
  console.log(`  是否达标  : ${todayRec.ok ? `是（>= 250）` : '否（< 250）'}`);
} else {
  console.log('  今日还未访问');
}
if (p) {
  if (p.date && p.date !== day) console.log(`  （下面是 ${p.date} 的运行结果，今天还没跑过）`);
  console.log(`  最近状态  : ${p.status} · ${p.message || ''}`);
  console.log(`  更新时间  : ${(p.updatedAt || '').replace('T', ' ').slice(0, 19)}`);
  if (p.status === 'running' && p.updatedAt && Date.now() - new Date(p.updatedAt).getTime() > 5 * 60 * 1000) {
    console.log('  ⚠ 状态停在 running 已超 5 分钟，进程可能被强杀了；重新运行即可');
  }
}
if (s && s.last) {
  console.log(`  最近一次  : 魔粒 ${s.last.balance}（${s.last.ok ? '达标' : '未达标'}）`);
}
console.log('----------------------------------------');
if (fs.existsSync(LOG)) {
  const lines = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).slice(-5);
  if (lines.length) {
    console.log('  最近日志:');
    for (const l of lines) console.log('  ' + l);
  }
}
console.log('========================================');