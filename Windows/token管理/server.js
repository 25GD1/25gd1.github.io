// 额度管家 · 本地数据服务（零依赖，只需要 Node.js）
// 数据文件：同目录 data.json   自动备份：同目录 备份 文件夹

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'data.json');
const BACKUP_DIR = path.join(ROOT, '备份');
const BACKUP_KEEP = 30;
const NO_OPEN = process.argv.includes('--no-open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const EMPTY = { version: 1, updatedAt: '', settings: { warnDays: 7, currency: '元' }, items: [] };

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function readData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const obj = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!obj || typeof obj !== 'object') return { ...EMPTY };
    if (!Array.isArray(obj.items)) obj.items = [];
    if (!obj.settings) obj.settings = { ...EMPTY.settings };
    return obj;
  } catch (e) {
    return { ...EMPTY };
  }
}

function backupCurrent() {
  if (!fs.existsSync(DATA_FILE)) return;
  try {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `data-${stamp(new Date())}.json`));
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('data-') && f.endsWith('.json'))
      .sort();
    while (files.length > BACKUP_KEEP) {
      const old = files.shift();
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch {}
    }
  } catch (e) {
    console.warn('备份失败（不影响保存）：', e.message);
  }
}

function writeData(obj) {
  backupCurrent();
  obj.updatedAt = new Date().toISOString();
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
  return obj;
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(ROOT, rel.replace(/^\/+/, ''));
  if (!file.startsWith(ROOT)) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    send(res, 200, buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  if (url.startsWith('/api/data')) {
    if (req.method === 'GET') {
      return send(res, 200, JSON.stringify(fs.existsSync(DATA_FILE) ? readData() : EMPTY));
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => {
        body += c;
        if (body.length > 8 * 1024 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const obj = JSON.parse(body || '{}');
          if (!Array.isArray(obj.items)) throw new Error('items 必须是数组');
          writeData(obj);
          send(res, 200, JSON.stringify({ ok: true, updatedAt: obj.updatedAt }));
        } catch (e) {
          send(res, 400, JSON.stringify({ ok: false, error: e.message }));
        }
      });
      return;
    }
    return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
  }

  if (url.startsWith('/api/shutdown')) {
    send(res, 200, JSON.stringify({ ok: true }));
    console.log('\n服务已关闭，可以关掉这个窗口了。');
    setTimeout(() => process.exit(0), 200);
    return;
  }

  serveStatic(req, res, url);
});

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (e) {
    console.log('请手动在浏览器打开：' + url);
  }
}

const BASE_PORT = 7788;
let port = BASE_PORT;

function listen() {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < BASE_PORT + 20) {
      port += 1;
      listen();
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log('');
    console.log('  ╭──────────────────────────────────────────╮');
    console.log('  │   额度管家 已启动                        │');
    console.log('  ╰──────────────────────────────────────────╯');
    console.log('');
    console.log('  地址：' + url);
    console.log('  数据：' + DATA_FILE);
    console.log('');
    console.log('  使用期间请不要关闭这个窗口。');
    console.log('  用完直接关窗口即可（数据已经实时存进 data.json）。');
    console.log('');
    if (!NO_OPEN) openBrowser(url);
  });
}

listen();
