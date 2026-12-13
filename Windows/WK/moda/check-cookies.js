const path = require('path');
const Database = require('better-sqlite3');

const dir = process.argv[2] || 'C:\\Users\\21305\\Desktop\\WK\\miaoda\\profile';
const COOKIE = path.join(dir, 'Default', 'Network', 'Cookies');
const EPOCH_OFFSET = 11644473600000000;
function toIso(ts) { return ts ? new Date((ts - EPOCH_OFFSET) / 10000).toLocaleString('zh-CN') : 'session'; }

const db = new Database(COOKIE, { readonly: true, fileMustExist: true });
const rows = db.prepare('SELECT host_key, name, has_expires, expires_utc, is_persistent FROM cookies ORDER BY host_key, name').all();
const now = Date.now();
console.log(`profile=${dir}  共 ${rows.length} 条`);
for (const r of rows) {
  const exp = r.has_expires ? toIso(r.expires_utc) : 'session(无过期时间)';
  const rel = r.has_expires ? `(${Math.round(((r.expires_utc - EPOCH_OFFSET) / 10000 * 1000 - now) / 3600000)}h)` : '';
  console.log(`${r.host_key.padEnd(24)} ${r.name.padEnd(40)} ${exp} ${rel}`);
}
db.close();