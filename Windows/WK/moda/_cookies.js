const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const COOKIE = path.join(__dirname, 'profile', 'Default', 'Network', 'Cookies');

// Chrome 时间戳：自 1601-01-01 的 100ns 间隔；unix 秒 = (ts - 11644473600000000) / 1e7
const EPOCH_OFFSET = 11644473600000000;
function toIso(ts) {
  if (!ts) return 'session';
  const d = new Date((ts - EPOCH_OFFSET) / 10000);
  return d.toLocaleString('zh-CN');
}

let db;
try {
  db = new Database(COOKIE, { readonly: true, fileMustExist: true });
} catch (e) {
  console.log('打不开 cookie 数据库：' + e.message);
  console.log('（还没登录过，或 Edge 正开着该 profile 占着文件。先关登录窗口再试。）');
  process.exit(1);
}
const rows = db.prepare(`
  SELECT host_key, name, is_persistent, has_expires, expires_utc, path, is_secure, samesite, length(encrypted_value) vlen
  FROM cookies
  ORDER BY host_key, name
`).all();

const now = Date.now();
console.log(`共 ${rows.length} 条 cookie`);
console.log('='.repeat(100));
for (const r of rows) {
  const exp = r.has_expires ? toIso(r.expires_utc) : 'session';
  const expUnix = r.has_expires ? (r.expires_utc - EPOCH_OFFSET) / 10000 : null;
  const expired = expUnix != null && expUnix * 1000 < now;
  const rel = expUnix != null ? `(${Math.round((expUnix * 1000 - now) / 3600000)}h 后)` : '';
  console.log(`${r.host_key.padEnd(28)} ${r.name.padEnd(38)} ${exp} ${rel}${expired ? '  [已过期]' : ''} secure=${r.is_secure} samesite=${r.samesite} len=${r.vlen}`);
}
db.close();