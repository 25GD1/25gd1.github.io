'use strict';

/* 各服务共用的小工具：本地日期、安全发送、JSON 响应 */

const fs = require('fs');
const path = require('path');
const { ensureDataDir, cfgPath, DATA_DIR } = require('./config');

const pad = n => String(n).padStart(2, '0');

/* 本地时区的 YYYY-MM-DD（toISOString 是 UTC，会在早上 8 点才换天） */
function localDate(d = new Date()) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function localMonth(d = new Date()) { return localDate(d).slice(0, 7); }
function clock(d = new Date()) {
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function hhmm(t) {
  const d = new Date(t);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function normMac(m) { return String(m || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }
function displayMac(m) {
  const s = normMac(m);
  if (s.length !== 12) return String(m || '').toLowerCase();
  return s.match(/.{2}/g).join(':');
}

/* 给 WebSocket 客户端发消息：对端已关闭时不能让异常把进程带崩 */
function safeSend(ws, payload) {
  if (!ws || ws.readyState !== 1 /* OPEN */) return false;
  try { ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload)); return true; }
  catch (e) { return false; }
}

function sendJson(res, code, obj) {
  if (res.headersSent) { try { res.end(); } catch (e) {} return; }
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req, cb, limit = 65536) {
  let b = '';
  let tooBig = false;
  req.on('data', c => { b += c; if (b.length > limit) { tooBig = true; req.destroy(); } });
  req.on('end', () => {
    if (tooBig) return cb(null);
    try { cb(JSON.parse(b || '{}')); } catch (e) { cb(null); }
  });
  req.on('error', () => cb(null));
}

/* 原子写：先写临时文件再改名，断电 / 崩溃不会留下半截 JSON。
   tmp 带 pid 后缀：theme.json 等文件会被多个服务进程同时写，固定名可能互相踩 */
function writeFileAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data);
  try { fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (e2) {} throw e; }
}

function saveJSON(file, data) {
  try { writeFileAtomic(file, JSON.stringify(data, null, 2)); return true; }
  catch (e) { console.warn('[save] ' + path.basename(file) + ' 失败: ' + e.message); return false; }
}
function loadJSON(file, def) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.warn('[load] ' + path.basename(file) + ' 失败: ' + e.message); }
  return def;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

/* ============ 全站统一主题（跨页面同步：服务端 data/theme.json 中转） ============ */
const THEME_FILE = path.join(DATA_DIR, 'theme.json');
function getTheme() {
  try {
    if (fs.existsSync(THEME_FILE)) {
      const j = JSON.parse(fs.readFileSync(THEME_FILE, 'utf8'));
      if (j && (j.theme === 'light' || j.theme === 'dark')) return j.theme;
    }
  } catch (e) {}
  return 'dark';
}
function setTheme(t) {
  if (t !== 'light' && t !== 'dark') return false;
  try { fs.mkdirSync(path.dirname(THEME_FILE), { recursive: true }); } catch (e) {}
  try { writeFileAtomic(THEME_FILE, JSON.stringify({ theme: t, at: Date.now() })); return true; }
  catch (e) { return false; }
}

module.exports = {
  pad, localDate, localMonth, clock, hhmm, normMac, displayMac,
  safeSend, sendJson, readJsonBody, writeFileAtomic, saveJSON, loadJSON, MIME,
  ensureDataDir, cfgPath,
  getTheme, setTheme,
};
