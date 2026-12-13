// 模拟桥接脚本：向 hub 发一段腾达数据，验证链路（验证完自动退出）
const WebSocket = require('ws');
const ws = new WebSocket('ws://127.0.0.1:3006/bridge');
const raw = {
  deviceList: [{
    onlineList: [
      { mac: '98-e7-43-30-e6-f8', hostname: 'me的电脑', ip: '192.168.0.101', upSpeed: 3.2, downSpeed: 55.1, connectType: 'wire' },
      { mac: '94-e7-0b-09-a7-4f', hostname: '周文博电脑', ip: '192.168.0.102', upSpeed: 0.4, downSpeed: 8.3, connectType: '5G' },
      { mac: 'e4-9a-dc-87-ad-a3', hostname: '郑煜涵', ip: '192.168.0.103', upSpeed: 0.1, downSpeed: 2.1, connectType: '2.4G' },
    ],
    guestList: [],
  }],
  macFilter: { macFilterEn: true, curFilterMode: 'deny', blackList: [{ hostname: '旧设备', mac: 'AA:BB:CC:DD:EE:FF' }], connectType: '' },
  workMode: { workMode: 'router' },
  devQosManage: { devList: [{ mac: 'E4:9A:DC:87:AD:A3', hostname: '郑煜涵', downLimit: 8750, upLimit: 1875 }] },
  wanStatus: { wanUpSpeed: 4.1, wanDownSpeed: 66.3, connectCode: 1 },
  localhost: { mac: 'AA-BB-CC-DD-EE-00', hostname: 'localhost', ip: '192.168.0.184' },
};
ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'hello', info: { router: 'Tenda TEST' } }));
  /* 与真桥接脚本一致：tenda_raw 给大屏；state_report 给 admin/qos（含 qosList/items） */
  const state = {
    onlineDevices: [
      { mac: '98-e7-43-30-e6-f8', hostname: 'me的电脑', ip: '192.168.0.101' },
      { mac: '94-e7-0b-09-a7-4f', hostname: '周文博电脑', ip: '192.168.0.102' },
      { mac: 'e4-9a-dc-87-ad-a3', hostname: '郑煜涵', ip: '192.168.0.103' },
    ],
    items: raw.macFilter.blackList,
    blackListValid: true,
    enabled: true,
    mode: 'deny',
    dataReady: true,
    qosList: raw.devQosManage.devList,
  };
  let n = 0;
  const t = setInterval(() => {
    ws.send(JSON.stringify({ type: 'tenda_raw', data: raw }));
    ws.send(JSON.stringify({ type: 'state_report', data: state }));
    if (++n >= 3) {
      clearInterval(t);
      /* 保持连接 15 秒，便于人工检查 qos/admin 的实时状态 */
      setTimeout(() => { console.log('模拟数据已发送 3 轮，保持连接中…'); }, 800);
      setTimeout(() => process.exit(0), 15000);
    }
  }, 600);
});
ws.on('error', e => { console.error('WS 错误:', e.message); process.exit(1); });
