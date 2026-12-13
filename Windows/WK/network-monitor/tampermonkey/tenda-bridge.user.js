// ==UserScript==
// @name         腾达桥接 → 网络监控中心
// @namespace    network-monitor
// @version      2.2.1
// @description  在腾达路由器管理页运行：复用页面自带接口读取设备/限速/黑名单，通过 WebSocket 推给本地监控中心 hub（ws://127.0.0.1:3006/bridge），并执行 hub 下发的限速/拉黑指令；每 5 秒心跳上报「是否真正登录」及哥哥科技面板的设备数据；采集带 8 秒超时 + 停摆看门狗，防止 $getData 挂起导致数据泵永久卡死
// @author       network-monitor
// @include      http://192.168.*.*
// @include      http://10.*.*.*
// @include      http://172.16.*
// @include      https://192.168.*.*
// @match        *://tendawifi.com/*
// @match        *://www.tendawifi.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  /* ================= 配置 ================= */
  const DEFAULT_HUB = 'ws://127.0.0.1:3006/bridge';
  const PUMP_INTERVAL_MS = 1000;   // 数据采集周期
  const RECONNECT_MS = 3000;
  const HEARTBEAT_MS = 5000;     // 登录状态心跳周期
  const MODULES = 'deviceList,macFilter,workMode,devQosManage,wanStatus,localhost';
  const VERSION = '2.2.1';
  const COLLECT_TIMEOUT_MS = 8000;   // 单次采集超时：$getData 挂起时 8 秒后强制释放
  const STALL_WATCHDOG_MS = 15000;   // 数据停摆看门狗：超过 15 秒无数据就强制再泵一次

  const S = {
    ws: null, hubUrl: null,
    connected: false, connectedAt: 0,
    rx: 0, tx: 0, sentAt: 0,
    lastData: null,       // 最近一次采集的原始数据
    lastDataAt: 0,        // 最近一次采集成功的时刻
    lastError: '',
    busy: false,          // 采集互斥
    loggedIn: true,
    failStreak: 0,        // 连续采集失败次数（成功归零）
    errLog: [],
    pumpTimer: null,
    beatTimer: null,
  };
  try { S.hubUrl = localStorage.getItem('tenda_bridge_hub') || DEFAULT_HUB; } catch (e) { S.hubUrl = DEFAULT_HUB; }

  /* ================= 页面接口（复用固件自己的 $getData / $postModule，自动处理加密） ================= */
  let api = null;
  function getApi() {
    if (api && api.ok) return api;
    const root = document.querySelector('#app');
    const v = root && (root.__vue__ || (root.__vue_app__ && root.__vue_app__._context && root.__vue_app__._context.config && root.__vue_app__._context.config.globalProperties));
    const fn = v && (v.$getData || (v.provides && v.provides.$getData));
    const post = v && (v.$postModule || (v.provides && v.provides.$postModule));
    if (typeof fn === 'function' && typeof post === 'function') {
      api = { ok: true, get: fn.bind(v), post: post.bind(v) };
      return api;
    }
    return null;
  }

  async function collect(modules) {
    const a = getApi();
    if (!a) throw new Error('页面接口未就绪（等 Vue 挂载 / 需登录管理页）');
    try {
      /* 固件 $getData 可能永不 settle：超时强制 reject，避免 S.busy 被永久占住 */
      const d = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('COLLECT_TIMEOUT')), COLLECT_TIMEOUT_MS);
        Promise.resolve(a.get({ modules, timerRefresh: 1 })).then(
          v => { clearTimeout(t); resolve(v); },
          e => { clearTimeout(t); reject(e); }
        );
      });
      return d || null;
    } catch (e) {
      /* 超时/挂死多半是 Vue 实例状态腐坏：丢弃缓存绑定，下次 getApi() 重新绑定 */
      if (e && /COLLECT_TIMEOUT/.test(e.message || '')) api = null;
      throw e;
    }
  }

  function normMac(m) { return String(m || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }
  function displayMac(m) {
    const s = normMac(m);
    return s.length === 12 ? s.match(/.{2}/g).join(':') : String(m || '');
  }

  /* ================= 数据整形：发给 hub ================= */
  function flattenDevices(d) {
    const out = [];
    const groups = Array.isArray(d.deviceList) ? d.deviceList : [];
    for (const g of groups) {
      for (const key of ['onlineList', 'guestList']) {
        const list = Array.isArray(g && g[key]) ? g[key] : [];
        for (const dev of list) {
          if (!dev || !dev.mac) continue;
          out.push({
            mac: dev.mac,
            hostname: dev.hostname || '',
            ip: dev.ip || '',
            upSpeed: +dev.upSpeed || 0,
            downSpeed: +dev.downSpeed || 0,
            connectType: dev.connectType || '',
          });
        }
      }
    }
    return out;
  }

  function buildStateReport(d) {
    const mf = d.macFilter || {};
    const qos = d.devQosManage || {};   // 路由器真实限速规则在 devQosManage.devList
    const wan = d.wanStatus || {};
    return {
      onlineDevices: flattenDevices(d).map(x => ({ mac: x.mac, hostname: x.hostname, ip: x.ip })),
      items: Array.isArray(mf.blackList) ? mf.blackList : [],
      blackListValid: true,
      enabled: mf.macFilterEn !== false && (mf.curFilterMode || 'deny') === 'deny',
      mode: mf.curFilterMode || 'deny',
      dataReady: true,
      qosList: Array.isArray(qos.devList) ? qos.devList : [],
      wanStatus: {
        wanUpSpeed: wan.wanUpSpeed, wanDownSpeed: wan.wanDownSpeed,
        connectStatus: (+wan.connectCode === 1 ? 'connected' : 'disconnected'),
        connectCode: wan.connectCode,
      },
    };
  }

  /* ================= 登录状态心跳 ================= */
  /* 哥哥科技脚本（bro-stat-tenda）的面板里只有拿到路由器数据后才会渲染 .gege-list-item，
     没登录时它照常画面板但数据为空 —— 所以"面板里有设备"= 真正登录上了 */
  function probeGege() {
    const ol = document.getElementById('gege-global-overlay');
    return {
      installed: !!(ol || document.getElementById('gege-floating-btn') || document.getElementById('zte-geek-board')),
      panel: !!(ol && ol.style.display === 'block'),
      devices: document.querySelectorAll('#gege-global-overlay .gege-list-item').length,
    };
  }
  function buildInfo() {
    return {
      router: 'Tenda', page: location.host, href: location.pathname, hash: location.hash, ts: Date.now(),
      ver: VERSION,
      loggedIn: S.loggedIn,
      onLoginPage: /login/i.test(location.pathname + location.hash),
      dataAgeSec: S.lastDataAt ? Math.round((Date.now() - S.lastDataAt) / 1000) : null,
      failStreak: S.failStreak,
      gege: probeGege(),
      lastError: S.errLog[0] || '',
    };
  }
  function beat() {
    send({ type: 'bridge_heartbeat', info: buildInfo() });
    /* 本地看门狗：数据停摆超 15 秒就强制再泵一次（force 绕过 busy 锁），
       不依赖 hub 的 request_state 也能自救 */
    if (S.connected && S.lastDataAt && Date.now() - S.lastDataAt > STALL_WATCHDOG_MS) {
      pump(true).catch(() => {});
    }
  }

  /* ================= WebSocket ================= */
  function connect() {
    try { S.ws = new WebSocket(S.hubUrl); }
    catch (e) { onWsError(); return; }
    S.ws.onopen = () => {
      S.connected = true;
      S.connectedAt = Date.now();
      send({ type: 'hello', info: buildInfo() });
      pump(true);
    };
    S.ws.onmessage = async e => {
      S.rx++;
      let msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      try {
        if (msg.type === 'request_state') await pump(true);
        /* 后台标签页的 setInterval 会被 Chrome 修约到分钟级，
           hub 的 1Hz tick（WS 消息实时到达）是后台维持 1Hz 采样的唯一可靠驱动 */
        else if (msg.type === 'tick') pump(false).catch(() => {});
        else if (msg.type === 'ping') send({ type: 'pong', t: msg.t || Date.now() });
        else if (msg.type === 'action') await handleAction(msg);
      } catch (err) { noteError(err.message || String(err)); }
    };
    S.ws.onclose = () => { S.connected = false; render(); setTimeout(connect, RECONNECT_MS); };
    S.ws.onerror = () => { try { S.ws.close(); } catch (e) {} };
  }
  function onWsError() { S.connected = false; render(); setTimeout(connect, RECONNECT_MS); }

  function send(obj) {
    if (!S.ws || S.ws.readyState !== 1) return false;
    try { S.ws.send(JSON.stringify(obj)); S.tx++; S.sentAt = Date.now(); return true; }
    catch (e) { return false; }
  }

  function noteError(msg) {
    S.lastError = msg + '（' + new Date().toLocaleTimeString() + '）';
    S.errLog.unshift(S.lastError);
    if (S.errLog.length > 8) S.errLog.pop();
    console.warn('[桥接] ' + msg);
    render();
  }

  /* ================= 数据泵 ================= */
  async function pump(force) {
    if (S.busy && !force) return;
    S.busy = true;
    try {
      const d = await collect(MODULES);
      if (!d || (!d.deviceList && !d.wanStatus)) {
        S.loggedIn = false;
        S.failStreak++;
        noteError('未登录或数据为空（自动登录脚本会处理）');
        return;
      }
      S.loggedIn = true;
      S.failStreak = 0;
      S.lastData = d;
      S.lastDataAt = Date.now();
      send({ type: 'tenda_raw', data: d });
      send({ type: 'state_report', data: buildStateReport(d) });
      render();
    } catch (e) {
      const isTimeout = /COLLECT_TIMEOUT/.test(e.message || '');
      S.failStreak++;
      if (isTimeout) {
        /* 超时 ≠ 会话失效：登录态可能还在，只是采集管道卡了。
           不翻转 loggedIn，报错并等看门狗/hub 的强制重泵恢复 */
        noteError('采集超时（$getData 挂起），8秒后自动重试' + (S.failStreak > 3 ? '，多次超时请刷新路由器页面' : ''));
      } else {
        S.loggedIn = false;
        noteError('采集失败: ' + (e.message || e));
      }
    } finally {
      S.busy = false;
    }
  }

  /* ================= 动作执行 ================= */
  async function handleAction(msg) {
    const { action } = msg;
    const macDisp = displayMac(msg.mac);
    const key = normMac(msg.mac);
    const done = (ok, extra) => send(Object.assign({ type: 'action_result', action, ok, mac: macDisp, error: ok ? undefined : (extra && extra.error) || '失败' }, extra || {}));

    try {
      if (action === 'add_to_blacklist' || action === 'remove_from_blacklist') {
        const d = await collect('macFilter,localhost');
        const mf = d.macFilter || {};
        let list = (Array.isArray(mf.blackList) ? mf.blackList : []).slice();
        const exists = list.some(x => normMac(x.mac) === key);
        if (action === 'add_to_blacklist') {
          if (!exists) list.push({ hostname: msg.hostname || '', mac: macDisp });
        } else {
          list = list.filter(x => normMac(x.mac) !== key);
        }
        await apiPost('macFilter', {
          macFilter: {
            blackList: list,
            connectType: mf.connectType || '',
            curFilterMode: mf.curFilterMode || 'deny',
            /* 拉黑必须启用过滤，新规则才生效；移除时保留原开关，
               不能因为一次"恢复"就把用户关掉的 MAC 过滤悄悄打开 */
            macFilterEn: action === 'add_to_blacklist' ? true : (mf.macFilterEn !== false),
          },
        });
        done(true);
        setTimeout(() => pump(true), 600);
        return;
      }

      if (action === 'qos_limit' || action === 'qos_clear') {
        const d = await collect('devQosManage');
        const list = (d.devQosManage && Array.isArray(d.devQosManage.devList) ? d.devQosManage.devList : []).slice();
        const idx = list.findIndex(x => normMac(x.mac) === key);
        if (action === 'qos_limit') {
          const entry = Object.assign({}, idx >= 0 ? list[idx] : {});
          entry.mac = macDisp;
          if (msg.hostname && !entry.hostname) entry.hostname = msg.hostname;
          /* 固件 UI 提交的限速值是字符串（GET 返回什么类型就回传什么类型），
             数字类型会被固件静默丢弃上行限速——必须用字符串 */
          entry.downLimit = String(Math.round(Number(msg.down) || 0));
          entry.upLimit = String(Math.round(Number(msg.up) || 0));
          delete entry.controlEn;
          if (idx >= 0) list[idx] = entry; else list.push(entry);
          const resp = await apiPost('devQosManage', { devQosManage: { action: 'update', devList: [entry] } });
          /* 写后回读诊断：固件若没有真正接受限速值，把前后值与固件响应记入 hub 日志 */
          await new Promise(r => setTimeout(r, 800));
          try {
            const after = await collect('devQosManage');
            const now2 = ((after.devQosManage || {}).devList || []).find(x => normMac(x.mac) === key);
            if (now2) {
              const rd = String(now2.downLimit), ru = String(now2.upLimit);
              if (rd !== String(entry.downLimit) || ru !== String(entry.upLimit)) {
                send({ type: 'log', msg: '[诊断] ' + macDisp + ' 限速写入未生效：期望 ↓' + entry.downLimit + '/↑' + entry.upLimit +
                  '，读回 ↓' + rd + '/↑' + ru + '，固件响应 errCode=' + (resp && resp.errCode) +
                  '，提交字段=' + JSON.stringify(entry) });
              }
            }
          } catch (e2) {}
        } else {
          if (idx >= 0) {
            const entry = Object.assign({}, list[idx]);
            delete entry.controlEn;
            await apiPost('devQosManage', { devQosManage: { action: 'delete', devList: [entry] } });
          }
        }
        done(true);
        setTimeout(() => pump(true), 600);
        return;
      }

      done(false, { error: '未知动作 ' + action });
    } catch (e) {
      done(false, { error: e.message || String(e) });
    }
  }

  async function apiPost(module, payload) {
    const a = getApi();
    if (!a) throw new Error('页面接口未就绪');
    /* 第二个参数 false：抑制页面右上角的"保存成功"弹窗（固件 postModule 语义） */
    const r = await Promise.resolve(a.post(payload, false));
    const code = r && r.errCode !== undefined ? +r.errCode : 0;
    if (code !== 0) throw new Error(module + ' 下发失败 errCode=' + code);
    return r;
  }

  /* ================= 页面面板 ================= */
  let panel = null, detail = null;
  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'nm-bridge-panel';
    panel.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483646;font:12px/1.6 Consolas,"Microsoft YaHei",monospace;color:#e8ecf8;background:rgba(10,14,26,.92);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:8px 12px;cursor:pointer;user-select:none;box-shadow:0 4px 18px rgba(0,0,0,.4);min-width:210px;';
    panel.innerHTML =
      '<div id="nm-bp-line1"><span id="nm-bp-dot">●</span> <b id="nm-bp-status">连接中…</b><span id="nm-bp-count" style="color:#8e99b6;margin-left:8px;"></span></div>' +
      '<div id="nm-bp-detail" style="display:none;margin-top:6px;border-top:1px solid rgba(255,255,255,.12);padding-top:6px;"></div>';
    document.body.appendChild(panel);
    detail = panel.querySelector('#nm-bp-detail');
    panel.addEventListener('click', () => {
      const open = detail.style.display !== 'none';
      detail.style.display = open ? 'none' : 'block';
      if (!open) renderDetail();
    });
    render();
  }

  function render() {
    if (!panel || !document.getElementById('nm-bp-status')) return;
    const dot = document.getElementById('nm-bp-dot');
    const st = document.getElementById('nm-bp-status');
    const nDevs = S.lastData && flattenDevices(S.lastData).length;
    if (S.connected) {
      dot.style.color = '#22c55e';
      st.textContent = '桥接已连接';
    } else if (!S.loggedIn) {
      dot.style.color = '#f59e0b';
      st.textContent = '未登录管理页';
    } else {
      dot.style.color = '#ef4444';
      st.textContent = 'hub 未连接';
    }
    document.getElementById('nm-bp-count').textContent =
      (nDevs != null ? nDevs + ' 台设备' : '') + (S.connected ? ' · ↑' + S.tx + ' ↓' + S.rx : '');
  }

  function renderDetail() {
    if (!detail) return;
    const hub = document.createElement('div');
    hub.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;';
    hub.innerHTML =
      '<input id="nm-bp-url" value="' + S.hubUrl.replace(/"/g, '&quot;') + '" style="flex:1;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);color:#e8ecf8;border-radius:6px;padding:3px 8px;font:12px Consolas;">' +
      '<button id="nm-bp-save" style="background:#2563eb;color:#fff;border:none;border-radius:6px;padding:3px 10px;cursor:pointer;">保存</button>' +
      '<button id="nm-bp-now" style="background:rgba(255,255,255,.12);color:#e8ecf8;border:1px solid rgba(255,255,255,.16);border-radius:6px;padding:3px 10px;cursor:pointer;">同步</button>';
    detail.innerHTML = '';
    detail.appendChild(hub);
    const info = document.createElement('div');
    info.style.cssText = 'color:#8e99b6;line-height:1.7;white-space:pre-wrap;';
    const g = probeGege();
    const devCount = S.lastData ? flattenDevices(S.lastData).length : 0;
    const qosCount = S.lastData && Array.isArray(S.lastData.devQosManage && S.lastData.devQosManage.devList) ? S.lastData.devQosManage.devList.length : 0;
    const blCount = S.lastData && Array.isArray(S.lastData.macFilter && S.lastData.macFilter.blackList) ? S.lastData.macFilter.blackList.length : 0;
    info.textContent =
      'hub: ' + S.hubUrl + '\n' +
      '后台登录: ' + (S.loggedIn ? '已登录' : '未登录') +
      ' · 哥哥科技: ' + (!g.installed ? '未安装' : g.devices ? g.devices + ' 台设备' : (g.panel ? '无数据' : '面板未打开')) + '\n' +
      '设备 ' + devCount + ' · 限速规则 ' + qosCount + ' · 黑名单 ' + blCount + '\n' +
      '收发 ↑' + S.tx + ' ↓' + S.rx + (S.connectedAt ? ' · 已连 ' + Math.round((Date.now() - S.connectedAt) / 1000) + 's' : '') + '\n' +
      '最近错误: ' + (S.errLog[0] || '无');
    detail.appendChild(info);
    detail.querySelector('#nm-bp-save').onclick = () => {
      const v = detail.querySelector('#nm-bp-url').value.trim();
      if (!/^wss?:\/\//.test(v)) return;
      S.hubUrl = v;
      try { localStorage.setItem('tenda_bridge_hub', v); } catch (e) {}
      try { S.ws.close(); } catch (e) {}
      renderDetail();
    };
    detail.querySelector('#nm-bp-now').onclick = () => { pump(true); renderDetail(); };
  }

  /* ================= 启动 ================= */
  function boot() {
    if (!/192\.168\.|10\.|172\.16\.|tendawifi|tenda\.cn/i.test(location.host)) return;
    if (document.getElementById('nm-bridge-panel')) return;
    buildPanel();
    if (!S.beatTimer) S.beatTimer = setInterval(beat, HEARTBEAT_MS);
    const waitApi = setInterval(() => {
      if (getApi()) {
        clearInterval(waitApi);
        pump(true).catch(() => {});
        S.pumpTimer = setInterval(() => pump(false), PUMP_INTERVAL_MS);
      } else if (!document.querySelector('#app')) {
        clearInterval(waitApi);  // 不在管理页（比如登录中间态），等下一次 load
        setTimeout(boot, 3000);
      }
    }, 500);
    connect();
  }
  if (document.readyState === 'complete') boot();
  else window.addEventListener('load', boot);
})();
