// 直接连 qos(3004) 发 state_report，隔离 hub 层，验证 qos 自身解析
const WebSocket = require('ws');
const ws = new WebSocket('ws://127.0.0.1:3004/bridge');
ws.on('open', () => {
  ws.send(JSON.stringify({
    type: 'state_report',
    data: {
      onlineDevices: [{ mac: '98-e7-43-30-e6-f8', hostname: 'me的电脑', ip: '192.168.0.101' }],
      items: [],
      blackListValid: true,
      enabled: true,
      mode: 'deny',
      dataReady: true,
      qosList: [{ mac: 'E4:9A:DC:87:AD:A3', downLimit: 8750, upLimit: 1875 }],
    },
  }));
  console.log('已发送 state_report，5 秒后退出');
  setTimeout(() => process.exit(0), 5000);
});
ws.on('error', e => { console.error('WS 错误:', e.message); process.exit(1); });
