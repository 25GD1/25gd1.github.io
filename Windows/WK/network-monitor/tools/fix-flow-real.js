// geomap：flow 事件由真实 WAN 速率驱动（数量/大小/速度 ∝ 实际吞吐）
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'services', 'geomap.js');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('rateKBps')) { console.log('已注入'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length > 1) { n += parts.length - 1; t = parts.join(b); } else console.log('MISS:', JSON.stringify(a.slice(0, 80)));
}
const NL = '\n';

/* 替换旧的固定 flow 广播：按实际 WAN 速率决定彗星数量与大小 */
rep(
  "    /* ★ 数据流事件：本轮每个活跃连接 → 一次 flow（前端据此放彗星） */\n" +
  "    const flowIps = [...active].filter(ip => { const t = targets.get(ip); return t && t.geo; });\n" +
  "    while (flowIps.length > 30) flowIps.splice(Math.floor(Math.random() * flowIps.length), 1);\n" +
  "    for (const ip of flowIps) {\n" +
  "      const dir = Math.random() < 0.62 ? 'in' : 'out';\n" +
  "      const msg = 'event: flow\\ndata: ' + JSON.stringify({ ip, dir, ts: Date.now() }) + '\\n\\n';\n" +
  "      for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }\n" +
  "    }",
  "    /* ★ 真实数据流：彗星数量/尺寸/速度全部由实际 WAN 吞吐量驱动 */\n" +
  "    const pooled = [...active].filter(ip => { const g = targets.get(ip); return g && g.geo; });\n" +
  "    if (!pooled.length) return;\n" +
  "    const rateDownKBps = Math.max(0, (wan.down || 0) / 1024);\n" +
  "    const rateUpKBps = Math.max(0, (wan.up || 0) / 1024);\n" +
  "    /* 每 24KB/s 下载 → 1 颗接收彗星；每 16KB/s 上传 → 1 颗发出彗星；各设上限 */\n" +
  "    const nDown = Math.min(28, Math.round(rateDownKBps / 24));\n" +
  "    const nUp = Math.min(14, Math.round(rateUpKBps / 16));\n" +
  "    const emit = (count, dir, totalRate) => {\n" +
  "      for (let i = 0; i < count; i++) {\n" +
  "        /* 按目标连接占比加权随机选中，连接多的目标更容易被选中 */\n" +
  "        const picked = pickWeighted(pooled, dir);\n" +
  "        if (!picked) break;\n" +
  "        const share = totalRate / Math.max(1, count);   // 单颗代表的真实 KB/s\n" +
  "        const msg = 'event: flow\\ndata: ' + JSON.stringify({\n" +
  "          ip: picked, dir, rateKBps: Math.round(share * 10) / 10, ts: Date.now(),\n" +
  "        }) + '\\n\\n';\n" +
  "        for (const res of sseClients) { try { res.write(msg); } catch (e) { sseClients.delete(res); } }\n" +
  "      }\n" +
  "    };\n" +
  "    emit(nDown, 'in', rateDownKBps);\n" +
  "    emit(nUp, 'out', rateUpKBps);"
);

/* 加权挑选函数 */
rep(
  "/* ================= SSE 广播 ================= */",
  "/* 按目标当前连接数加权随机挑选（连接越多越可能被选中） */\n" +
  "function pickWeighted(ips, dir) {\n" +
  "  if (!ips.length) return null;\n" +
  "  let total = 0;\n" +
  "  for (const ip of ips) total += (targets.get(ip) || {}).count || 1;\n" +
  "  let r = Math.random() * total;\n" +
  "  for (const ip of ips) {\n" +
  "    r -= (targets.get(ip) || {}).count || 1;\n" +
  "    if (r <= 0) return ip;\n" +
  "  }\n" +
  "  return ips[ips.length - 1];\n" +
  "}\n\n" +
  "/* ================= SSE 广播 ================= */"
);

fs.writeFileSync(FILE, t);
console.log('done:', n);
