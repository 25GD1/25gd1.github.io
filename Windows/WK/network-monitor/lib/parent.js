'use strict';

/* 被 hub 托管的服务都要引入这一段：
   - 收到 hub 的 stop 消息后干净退出
   - hub 没了（被任务管理器结束 / 崩溃）自己也退出，不留孤儿进程 */

let parentGone = false;
function parentAlive() {
  try { process.kill(process.ppid, 0); return true; }
  catch (e) { return false; }
}
/* NETMON_STANDALONE=1：独立运行模式（不经 hub 启动），关闭父进程孤儿守护 */
if (process.env.NETMON_STANDALONE === '1') {
  // 独立模式：跳过孤儿自灭
} else if (process.ppid && process.ppid !== 1) {
  setInterval(() => {
    if (!parentGone && !parentAlive()) {
      parentGone = true;
      process.exit(0);
    }
  }, 5000).unref();
}
process.on('message', m => {
  if (m && m.type === 'stop') {
    /* 优雅停机：通知服务刷盘（NM_STOP 回调），最多等 2 秒再强制退出 */
    let done = false;
    const finish = () => { if (!done) { done = true; process.exit(0); } };
    try { process.emit('NM_STOP', finish); } catch (e) {}
    setTimeout(finish, 2000);
  }
});
process.on('disconnect', () => {
  let done = false;
  const finish = () => { if (!done) { done = true; process.exit(0); } };
  try { process.emit('NM_STOP', finish); } catch (e) {}
  setTimeout(finish, 2000);
});
