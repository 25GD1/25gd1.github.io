// 验证 hub 的「路由器后台在线检测」：依次模拟 未登录 → 已登录 → 断开，每步打印 /api/status 的 bridge.login
const WebSocket = require('ws');
const http = require('http');

const status = () => new Promise(r => http.get('http://127.0.0.1:3006/api/status', res => {
  let b = ''; res.on('data', c => b += c); res.on('end', () => r(JSON.parse(b).bridge));
}).on('error', () => r(null)));
const show = async tag => {
  const b = await status();
  console.log(tag.padEnd(10), '→', b ? (b.connected ? 'ws已连接' : 'ws未连接') + '  login=' + JSON.stringify(b.login) : 'hub 无响应');
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await sleep(2500); await show('初始');
  const ws = new WebSocket('ws://127.0.0.1:3006/bridge');
  ws.on('open', async () => {
    ws.send(JSON.stringify({ type: 'hello', info: { router: 'Tenda', href: '/login.html', loggedIn: false, onLoginPage: true,
      gege: { installed: true, panel: true, devices: 0 } } }));
    await sleep(7000); await show('登录页');
    let n = 0;
    const t = setInterval(() => {
      ws.send(JSON.stringify({ type: 'state_report', data: { items: [], enabled: true, mode: 'deny', dataReady: true, qosList: [], onlineDevices: [] } }));
      if (++n === 3) {
        clearInterval(t);
        ws.send(JSON.stringify({ type: 'bridge_heartbeat', info: { router: 'Tenda', href: '/index.html', loggedIn: true, onLoginPage: false,
          gege: { installed: true, panel: true, devices: 5 } } }));
        setTimeout(async () => { await show('已登录'); ws.close(); }, 3000);
      }
    }, 600);
  });
  ws.on('close', async () => { await sleep(3000); await show('断开后'); process.exit(0); });
  ws.on('error', e => { console.error('WS 错误:', e.message); process.exit(1); });
})();
