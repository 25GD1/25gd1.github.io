'use strict';

/* 全套服务共用的配置：所有路径都相对本文件夹，换盘符 / 搬家不用改代码 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DEFAULT_FILE = path.join(ROOT, 'config.default.json');
const CONFIG_FILE = process.env.NETMON_CONFIG || path.join(ROOT, 'config.json');

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = Object.assign({}, base);
  for (const k of Object.keys(over || {})) {
    out[k] = (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k])) ? deepMerge(base[k] || {}, over[k]) : over[k];
  }
  return out;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.warn('[config] 读取失败 ' + file + ': ' + e.message); return null; }
}

const defaults = readJson(DEFAULT_FILE) || {};

let user = readJson(CONFIG_FILE);
if (user === null && !fs.existsSync(CONFIG_FILE)) {
  /* 首次运行：用默认配置生成一份，之后只改 config.json */
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2) + '\n'); } catch (e) {}
  user = {};
}

const cfg = deepMerge(defaults, user || {});

const cfgPath = p => path.resolve(ROOT, p || '');

module.exports = {
  cfg,
  ROOT,
  DATA_DIR,
  PUBLIC_DIR,
  CONFIG_FILE,
  cfgPath,
  port(id) { return Number((cfg.services[id] || {}).port) || 0; },
  ensureDataDir(...parts) {
    const dir = path.join(DATA_DIR, ...parts);
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    return dir;
  },
};
