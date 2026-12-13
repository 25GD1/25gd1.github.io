// ==UserScript==
// @name         腾达路由器自动登录 + 会话保活
// @namespace    network-monitor
// @version      1.4.0
// @description  Tenda 新版固件掉线自动重登（代填真实登录框并回车提交，识别蜜罐输入框与锁定状态），并定时保活防止掉线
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
  const PASSWORD = 'fish0013.';   // 路由器密码（由登录页自己的逻辑加密提交，本脚本不碰加密）
  const KEEPALIVE_SEC = 60;       // 已登录时的保活间隔
  const RETRY_SEC = 3;            // 登录页常规重试间隔
  const BACKOFF_SEC = 30;         // 连续失败后的退避间隔（避免触发路由器登录节流）
  const BACKOFF_AFTER = 3;        // 连续失败多少次后退避

  /* ================= 找到真正的登录密码框 ================= */
  /* 固件登录页有一个 readonly 的隐藏蜜罐 input（class=hide-input），
     必须排除：只认 可见 + 非 readonly 的 input[type=password] */
  function findPasswordInput() {
    const all = document.querySelectorAll('#app input[type="password"]');
    for (const el of all) {
      if (el.readOnly) continue;
      if (el.disabled) continue;
      if (!el.offsetParent && getComputedStyle(el).display === 'none') continue;
      return el;
    }
    return null;
  }

  /* ================= 登录：填真实输入框 + 回车提交 ================= */
  function tryLoginForm() {
    const input = findPasswordInput();
    if (!input) return false;
    if (input.disabled) { console.log('[自动登录] 输入框处于锁定状态（尝试次数过多），等待解锁'); return false; }

    /* Vue 双向绑定必须走原生 setter + input 事件 */
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, PASSWORD);
    input.dispatchEvent(new Event('input', { bubbles: true }));

    /* 优先点登录按钮；找不到就往输入框派发回车（固件监听 keyup Enter 提交） */
    const btn = Array.from(document.querySelectorAll('#app button'))
      .find(b => !b.disabled && /登录|登 录|login|log in/i.test((b.textContent || '').trim()));
    if (btn) {
      btn.click();
    } else {
      const opts = { key: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      input.dispatchEvent(new KeyboardEvent('keydown', opts));
      input.dispatchEvent(new KeyboardEvent('keyup', opts));
    }
    console.log('[自动登录] 已代填密码并提交');
    return true;
  }

  /* ================= 保活：会话过期自动回到登录流程 ================= */
  let keepTimer = null;
  let lastReloadAt = 0;
  async function keepalive() {
    const stok = sessionStorage.getItem('stok_id');
    if (!stok) return;
    try {
      const res = await fetch(location.origin + '/;stok=' + stok +
        '/goform/getModules?modules=systemTime&rand=' + Math.random(),
        { headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
      const text = await res.text();
      if (/<!DOCTYPE/i.test(text)) throw new Error('会话失效（返回登录页）');
      const j = JSON.parse(text);
      if (j && j.errCode !== undefined && +j.errCode !== 0 && !j.data) throw new Error('errCode=' + j.errCode);
    } catch (e) {
      console.warn('[自动登录] 保活失败:', e.message, '→ 清理会话并重载页面回到登录流程');
      sessionStorage.removeItem('stok_id');
      sessionStorage.removeItem('sign_id');
      /* 只清会话页面会停在 index（SPA 不会主动跳登录页），tick() 就永远等不到登录框 ——
         必须主动重载，让固件 SPA 重新走登录页，重载后本脚本再代填提交。
         60 秒限频，防止"登录成功但会话立刻又失效"时陷入重载循环 */
      const now = Date.now();
      if (now - lastReloadAt > 60000) {
        lastReloadAt = now;
        setTimeout(() => location.reload(), 500);
      }
    }
  }
  function startKeepalive() {
    if (keepTimer) return;
    keepTimer = setInterval(keepalive, KEEPALIVE_SEC * 1000);
    keepalive();
  }
  function stopKeepalive() {
    if (keepTimer) { clearInterval(keepTimer); keepTimer = null; }
  }

  /* ================= 主循环（带失败退避） ================= */
  let fails = 0;
  let waitSec = 0;       // 剩余等待秒数（>0 时本 tick 跳过）
  function onRealLoginPage() {
    return /login/i.test(location.pathname) || /login/i.test(location.hash);
  }
  function tick() {
    const stok = sessionStorage.getItem('stok_id');
    if (onRealLoginPage()) {
      stopKeepalive();
      if (waitSec > 0) {
        waitSec--;
        return;
      }
      const ok = tryLoginForm();
      if (ok) {
        fails = 0;
      } else {
        fails++;
        if (fails >= BACKOFF_AFTER) {
          waitSec = BACKOFF_SEC - RETRY_SEC;
          console.warn('[自动登录] 连续 ' + fails + ' 次未成功，退避 ' + BACKOFF_SEC + ' 秒');
        }
      }
    } else if (stok) {
      startKeepalive();
    } else {
      /* 在 index 页但会话还没写入：等页面自己完成登录流程 */
    }
  }

  console.log('[自动登录] 已启动 v1.4.0 · 页面=' + location.pathname + location.hash +
    ' · stok=' + (sessionStorage.getItem('stok_id') ? '有' : '无'));
  if (!/192\.168\.|10\.|172\.16\.|tendawifi|tenda\.cn/i.test(location.host)) return;
  tick();
  setInterval(tick, RETRY_SEC * 1000);
  window.addEventListener('focus', tick);
})();
