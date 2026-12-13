// 地图页脚本沙箱测试：提取 map.html 的 <script>，用 DOM 桩执行，抓异常
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync('public/map.html', 'utf8');
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) { console.log('no script found'); process.exit(1); }

let errors = [];
const idCache = {};
function stub() {
  const base = { style: {}, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } }, dataset: {},
    addEventListener(){}, removeEventListener(){}, appendChild(){}, insertBefore(){}, remove(){}, removeChild(){},
    querySelectorAll(){ return []; }, textContent: '', innerHTML: '',
    clientWidth: 400, clientHeight: 100, width: 0, height: 0, offsetWidth: 400, id: '', firstElementChild: null, nextSibling: null };
  base.getContext = function(){ return new Proxy({}, { get(t, k){ if (k === 'createLinearGradient' || k === 'createRadialGradient') return function(){ return { addColorStop(){} }; }; return function(){ return true; }; }, set(t, k, v){ return true; } }); };
  base.querySelector = function(){ return stub(); };
  return base;
}
const FILES = {
  '/geo/world.json': path.join('public', 'geo', 'world.json'),
  '/geo/china.json': path.join('public', 'geo', 'china.json'),
};
const sandbox = {
  performance: { now: () => Date.now() },
  Path2D: class { moveTo(){} lineTo(){} closePath(){} },
  window: {}, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
  addEventListener(){}, removeEventListener(){}, location: { href: 'http://127.0.0.1:3007/' },
  document: {
    getElementById(id){ if (!idCache[id]) { idCache[id] = stub(); idCache[id].id = id; } return idCache[id]; },
    createElement(){ return stub(); },
    querySelector(){ return stub(); },
    querySelectorAll(){ return []; },
    addEventListener(){}, body: stub(), documentElement: stub(),
  },
  fetch(url){
    if (FILES[url]) return Promise.resolve({ json: () => Promise.resolve(JSON.parse(fs.readFileSync(FILES[url], 'utf8'))) });
    if (url.includes('/api/map')) {
      return Promise.resolve({ json: () => Promise.resolve({
        ok: true,
        home: { lat: 26.06, lon: 119.3, city: '福州市', region: '福建省', isp: 'China Mobile', ip: '112.49.1.1', country: '中国' },
        targets: [
          { ip: '117.185.1.1', region: '上海', city: '上海', isp: 'CM', lat: 31.2, lon: 121.4, processes: ['QQ'], count: 8, country: '中国', last: Date.now(), first: Date.now() },
          { ip: '4.145.7.8', region: 'Central', city: 'Singapore', isp: 'AWS', lat: 1.28, lon: 103.8, processes: ['OneDrive'], count: 3, country: '新加坡', last: Date.now(), first: Date.now() },
          { ip: '5.6.7.8', region: 'California', city: 'San Jose', isp: 'Google', lat: 37.3, lon: -121.9, processes: ['chrome'], count: 2, country: '美国', last: Date.now(), first: Date.now() },
        ], total: 3, wan: { up: 40000, down: 500000, at: Date.now() },
      }) });
    }
    return Promise.resolve({ json: () => Promise.resolve({}) });
  },
  EventSource: class { constructor(){} addEventListener(){} close(){} },
  requestAnimationFrame(cb){ setTimeout(() => { try { cb(Date.now()); } catch (e) { errors.push('rAF: ' + (e.stack || e.message)); } }, 16); return 1; },
  setTimeout(cb, ms){ const t = global.setTimeout(() => { try { cb(); } catch (e) { errors.push('timer: ' + (e.stack || e.message)); } }, Math.min(ms, 40)); return t; },
  clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){},
  Date, Math, JSON, String, Number, console,
};
sandbox.window = sandbox;
try {
  vm.createContext(sandbox);
  vm.runInContext(m[1], sandbox, { timeout: 5000 });
  console.log('script executed without immediate exception');
} catch (e) {
  console.log('EXEC ERROR:', e.stack);
  process.exit(1);
}
setTimeout(() => {
  console.log('--- async errors after ~40 frames ---');
  console.log(errors.length ? errors.join('\n') : '(none) ✓');
  const st = sandbox.window.__nmMapState;
    const bad = st && st.features ? st.features.filter(f => !(f.path && f.anchor)) : [];
  console.log('BAD-FEATURES-DIAG: raw 数量=' + bad.length + '/177',
    '| 前几个:', JSON.stringify(bad.slice(0, 6).map(f => f.name)),
    '| 样例keys:', bad[0] ? JSON.stringify(Object.keys(bad[0])) : '-',
    '| hasRings:', bad[0] ? bad[0].hasRings : '-'); // BAD-FEATURES-DIAG
  console.log('features:', st && st.features ? st.features.length : '(缺)',
    '| 全部有 path+anchor:', st && st.features ? st.features.every(f => f.path && f.anchor) : '?',
    '| cnPaths:', st && st.cnPaths ? st.cnPaths.length : '(缺)',
    '| 省界全部有效:', st && st.cnPaths ? st.cnPaths.every(f => f.path && f.anchor) : '?');
  const ticker = idCache['ticker'];
  if (ticker && (ticker.textContent || ticker.innerHTML)) console.log('ticker:', ticker.textContent || ticker.innerHTML);
  process.on('unhandledRejection', e => errors.push('unhandledRejection: ' + (e.stack || e.message)));
  process.exit(errors.length ? 1 : 0);
}, 900);
