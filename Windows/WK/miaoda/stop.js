/**
 * 发送停止指令：创建一个 data/stop.flag 标记。
 * 正在运行的 like.js 会在当前这一步（或下一次等待）结束后安全退出，
 * 已经点过的赞都已写入 data/state.json，不会丢、不会重复。
 */

const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'stop.flag'), 'stop');

console.log('已发送停止指令：脚本会在当前这一步做完后安全退出，已点的赞不会丢失。');
console.log('查看进度：另开窗口运行「查看秒哒进度.bat」。');
