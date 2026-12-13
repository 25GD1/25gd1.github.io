// map.html 注入：中国省界层 + 国家中文名 + 路径/锚点重构 + 线宽自适应 + 地名标注
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'public', 'map.html');
let t = fs.readFileSync(FILE, 'utf8');
if (t.includes('cnGeoRings')) { console.log('已注入过'); process.exit(0); }
let n = 0;
function rep(a, b) {
  const parts = t.split(a);
  if (parts.length === 1) { console.log('MISS:', JSON.stringify(a.slice(0, 70))); return; }
  n += parts.length - 1;
  t = parts.join(b);
}
const NL = '\n';

/* 1. loadGeo：并行加载世界 + 中国省界 */
rep(
  'async function loadGeo(){' + NL +
  '  const topo = await fetch(\'/geo/world.json\').then(r => r.json());' + NL +
  '  state.features = topoToFeatures(topo);' + NL +
  '  buildPaths();' + NL +
  '}',
  'async function loadGeo(){' + NL +
  '  const [topo, cn] = await Promise.all([' + NL +
  '    fetch(\'/geo/world.json\').then(r => r.json()),' + NL +
  '    fetch(\'/geo/china.json\').then(r => r.json()).catch(() => null),' + NL +
  '  ]);' + NL +
  '  state.features = topoToFeatures(topo);' + NL +
  '  state.provinces = cn ? cnGeoRings(cn) : [];' + NL +
  '  buildPaths();' + NL +
  '}'
);

/* 2. buildPaths 重构：pathFromRings + anchorOf + 省界层 */
rep(
  'function buildPaths(){' + NL +
  '  const list = [];' + NL +
  '  for (const f of state.features) {' + NL +
  '    const p = new Path2D();' + NL +
  '    f.rings.forEach(ring => {' + NL +
  '      let prevX = null;' + NL +
  '      ring.forEach(([lon, lat], i) => {' + NL +
  '        const x = mercX(lon), y = mercY(lat);' + NL +
  '        if (i === 0) p.moveTo(x, y);' + NL +
  '        /* 跨越 ±180° 经线的国家（俄罗斯/美国/斐济等）：断开笔触，避免横穿全图的乱线 */' + NL +
  '        else if (prevX !== null && Math.abs(x - prevX) > Math.PI) p.moveTo(x, y);' + NL +
  '        else p.lineTo(x, y);' + NL +
  '        prevX = x;' + NL +
  '      });' + NL +
  '      p.closePath();' + NL +
  '    });' + NL +
  '    list.push({ name: f.name, path: p });' + NL +
  '  }' + NL +
  '  state.features = list;' + NL +
  '}',
  'function pathFromRings(rings){' + NL +
  '  const p = new Path2D();' + NL +
  '  rings.forEach(ring => {' + NL +
  '    let prevX = null;' + NL +
  '    ring.forEach(([lon, lat], i) => {' + NL +
  '      const x = mercX(lon), y = mercY(lat);' + NL +
  '      if (i === 0) p.moveTo(x, y);' + NL +
  '      /* 跨越 ±180° 经线：断开笔触，避免横穿全图的乱线 */' + NL +
  '      else if (prevX !== null && Math.abs(x - prevX) > Math.PI) p.moveTo(x, y);' + NL +
  '      else p.lineTo(x, y);' + NL +
  '      prevX = x;' + NL +
  '    });' + NL +
  '    p.closePath();' + NL +
  '  });' + NL +
  '  return p;' + NL +
  '}' + NL +
  '/* 标注锚点：最大环的包围盒中心（墨卡托坐标）与跨度 */' + NL +
  'function anchorOf(rings){' + NL +
  '  let best = null, bestN = -1;' + NL +
  '  for (const r of rings) {' + NL +
  '    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;' + NL +
  '    r.forEach(([lon, lat]) => { const x = mercX(lon), y = mercY(lat); if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; });' + NL +
  '    if (r.length > bestN) { bestN = r.length; best = { mx: (minX + maxX) / 2, my: (minY + maxY) / 2, span: Math.max(maxX - minX, maxY - minY) }; }' + NL +
  '  }' + NL +
  '  return best || { mx: 0, my: 0, span: 0 };' + NL +
  '}' + NL +
  'function buildPaths(){' + NL +
  '  /* 国家层 */' + NL +
  '  state.features = state.features.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));' + NL +
  '  /* 中国省界层（叠加在国家层之上） */' + NL +
  '  state.cnPaths = state.provinces.map(f => ({ name: f.name, path: pathFromRings(f.rings), anchor: anchorOf(f.rings) }));' + NL +
  '}'
);

/* 3. 国家中文名映射 + 中国省界 GeoJSON 转 rings */
rep(
  '/* ================= 视图控制 ================= */',
  '/* 常用国家中文名（未收录的显示英文名） */' + NL +
  'const CN_NAME = { \'China\':\'中国\', \'Japan\':\'日本\', \'South Korea\':\'韩国\', \'North Korea\':\'朝鲜\', \'Mongolia\':\'蒙古\', \'India\':\'印度\', \'Russia\':\'俄罗斯\', \'United States of America\':\'美国\', \'Canada\':\'加拿大\', \'Mexico\':\'墨西哥\', \'Brazil\':\'巴西\', \'Argentina\':\'阿根廷\', \'Singapore\':\'新加坡\', \'Indonesia\':\'印度尼西亚\', \'Malaysia\':\'马来西亚\', \'Thailand\':\'泰国\', \'Vietnam\':\'越南\', \'Philippines\':\'菲律宾\', \'Australia\':\'澳大利亚\', \'New Zealand\':\'新西兰\', \'United Kingdom\':\'英国\', \'France\':\'法国\', \'Germany\':\'德国\', \'Italy\':\'意大利\', \'Spain\':\'西班牙\', \'Netherlands\':\'荷兰\', \'Saudi Arabia\':\'沙特阿拉伯\', \'United Arab Emirates\':\'阿联酋\', \'Turkey\':\'土耳其\', \'Kazakhstan\':\'哈萨克斯坦\', \'Pakistan\':\'巴基斯坦\', \'Myanmar\':\'缅甸\', \'Cambodia\':\'柬埔寨\', \'Laos\':\'老挝\', \'Bangladesh\':\'孟加拉国\', \'Sri Lanka\':\'斯里兰卡\', \'Nepal\':\'尼泊尔\', \'Afghanistan\':\'阿富汗\', \'Iran\':\'伊朗\', \'Iraq\':\'伊拉克\', \'Israel\':\'以色列\', \'Egypt\':\'埃及\', \'South Africa\':\'南非\', \'Nigeria\':\'尼日利亚\', \'Chile\':\'智利\', \'Peru\':\'秘鲁\', \'Colombia\':\'哥伦比亚\', \'Venezuela\':\'委内瑞拉\', \'Finland\':\'芬兰\', \'Sweden\':\'瑞典\', \'Norway\':\'挪威\', \'Poland\':\'波兰\', \'Ukraine\':\'乌克兰\', \'Greenland\':\'格陵兰\', \'Papua New Guinea\':\'巴布亚新几内亚\', \'Taiwan\':\'台湾\', \'Hong Kong\':\'香港\', \'Macao\':\'澳门\', \'Brunei\':\'文莱\' };' + NL +
  '/* 中国省界 GeoJSON → rings（datav 直接坐标） */' + NL +
  'function cnGeoRings(geo){' + NL +
  '  return geo.features.filter(f => f.geometry).map(f => ({' + NL +
  '    name: (f.properties && f.properties.name) || \'\',' + NL +
  '    rings: f.geometry.type === \'Polygon\' ? f.geometry.coordinates : (f.geometry.coordinates || []).flat(),' + NL +
  '  }));' + NL +
  '}' + NL +
  '/* ================= 视图控制 ================= */'
);

/* 4. drawGeoLayer：线宽随缩放自适应 + 省界层 + 地名标注 */
rep(
  'function drawGeoLayer(){' + NL +
  '  ctx.save();' + NL +
  '  ctx.translate(W / 2, H / 2);' + NL +
  '  ctx.scale(view.k, -view.k);          // 墨卡托 y 向上 → 屏幕 y 向下' + NL +
  '  ctx.translate(-view.cx, -view.cy);' + NL +
  '  // 经纬网格（20° 间隔）' + NL +
  '  ctx.lineWidth = 1 / view.k;' + NL +
  '  ctx.strokeStyle = \'rgba(160,174,192,.08)\';' + NL +
  '  for (let lon = -180; lon <= 180; lon += 20) {' + NL +
  '    ctx.beginPath(); ctx.moveTo(mercX(lon), -4); ctx.lineTo(mercX(lon), 4); ctx.stroke();' + NL +
  '  }' + NL +
  '  for (let lat = -75; lat <= 75; lat += 15) {' + NL +
  '    ctx.beginPath(); ctx.moveTo(-Math.PI, mercY(lat)); ctx.lineTo(Math.PI, mercY(lat)); ctx.stroke();' + NL +
  '  }' + NL +
  '  // 国家' + NL +
  '  ctx.lineJoin = \'round\';' + NL +
  '  for (const f of state.features) {' + NL +
  '    const isChina = f.name === \'China\';' + NL +
  '    ctx.fillStyle = isChina ? \'rgba(109,122,234,.16)\' : \'rgba(109,122,234,.05)\';' + NL +
  '    ctx.strokeStyle = isChina ? \'rgba(160,174,192,.55)\' : \'rgba(109,122,234,.32)\';' + NL +
  '    ctx.lineWidth = (isChina ? 1.6 : 1) / view.k;' + NL +
  '    ctx.fill(f.path); ctx.stroke(f.path);' + NL +
  '  }' + NL +
  '  ctx.restore();' + NL +
  '}',
  'function drawGeoLayer(){' + NL +
  '  const zr = Math.max(0.35, Math.min(1.5, view.k / chinaFit()));  // 缩放比率：缩小变细、放大变粗' + NL +
  '  ctx.save();' + NL +
  '  ctx.translate(W / 2, H / 2);' + NL +
  '  ctx.scale(view.k, -view.k);          // 墨卡托 y 向上 → 屏幕 y 向下' + NL +
  '  ctx.translate(-view.cx, -view.cy);' + NL +
  '  // 经纬网格（20° 间隔）' + NL +
  '  ctx.lineWidth = Math.max(0.4, 0.7 * zr) / view.k;' + NL +
  '  ctx.strokeStyle = \'rgba(160,174,192,.07)\';' + NL +
  '  for (let lon = -180; lon <= 180; lon += 20) {' + NL +
  '    ctx.beginPath(); ctx.moveTo(mercX(lon), -4); ctx.lineTo(mercX(lon), 4); ctx.stroke();' + NL +
  '  }' + NL +
  '  for (let lat = -75; lat <= 75; lat += 15) {' + NL +
  '    ctx.beginPath(); ctx.moveTo(-Math.PI, mercY(lat)); ctx.lineTo(Math.PI, mercY(lat)); ctx.stroke();' + NL +
  '  }' + NL +
  '  // 国家' + NL +
  '  ctx.lineJoin = \'round\';' + NL +
  '  for (const f of state.features) {' + NL +
  '    const isChina = f.name === \'China\';' + NL +
  '    ctx.fillStyle = isChina ? \'rgba(109,122,234,.16)\' : \'rgba(109,122,234,.05)\';' + NL +
  '    ctx.strokeStyle = isChina ? \'rgba(160,174,192,.5)\' : \'rgba(109,122,234,.30)\';' + NL +
  '    ctx.lineWidth = (isChina ? 1.5 : 0.9) * zr / view.k;' + NL +
  '    ctx.fill(f.path); ctx.stroke(f.path);' + NL +
  '  }' + NL +
  '  // 中国省界（叠加层，只在有一定缩放级别后绘制）' + NL +
  '  if (state.cnPaths && view.k > worldFit() * 1.6) {' + NL +
  '    ctx.strokeStyle = \'rgba(236,139,247,.34)\';' + NL +
  '    ctx.lineWidth = 0.7 * zr / view.k;' + NL +
  '    for (const f of state.cnPaths) ctx.stroke(f.path);' + NL +
  '  }' + NL +
  '  ctx.restore();' + NL +
  '  /* ---- 地名标注（屏幕坐标层） ---- */' + NL +
  '  if (state.features.length) {' + NL +
  '    ctx.save();' + NL +
  '    ctx.textAlign = \'center\'; ctx.textBaseline = \'middle\';' + NL +
  '    ctx.font = \'600 11.5px "Segoe UI","Microsoft YaHei",sans-serif\';' + NL +
  '    for (const f of state.features) {' + NL +
  '      const a = f.anchor;' + NL +
  '      const spanPx = a.span * view.k;' + NL +
  '      if (spanPx < 56) continue;                       // 太小的国家不标' + NL +
  '      const [sx, sy] = toScreenM(a.mx, a.my);' + NL +
  '      if (sx < 30 || sx > W - (spanPx > 300 ? 380 : 60) || sy < 20 || sy > H - 30) continue;' + NL +
  '      const cn = CN_NAME[f.name] || f.name;' + NL +
  '      ctx.fillStyle = f.name === \'China\' ? \'rgba(226,232,240,.85)\' : \'rgba(160,174,192,.62)\';' + NL +
  '      ctx.fillText(cn, sx, sy);' + NL +
  '    }' + NL +
  '    /* 省份名：放大到一定程度后显示 */' + NL +
  '    if (state.cnPaths && view.k > chinaFit() * 0.55) {' + NL +
  '      ctx.font = \'500 10.5px "Segoe UI","Microsoft YaHei",sans-serif\';' + NL +
  '      for (const f of state.cnPaths) {' + NL +
  '        if (!f.name) continue;' + NL +
  '        const spanPx = f.anchor.span * view.k;' + NL +
  '        if (spanPx < 52) continue;' + NL +
  '        const [sx, sy] = toScreenM(f.anchor.mx, f.anchor.my);' + NL +
  '        if (sx < 30 || sx > W - 370 || sy < 20 || sy > H - 30) continue;' + NL +
  '        ctx.fillStyle = \'rgba(236,139,247,.55)\';' + NL +
  '        ctx.fillText(f.name, sx, sy);' + NL +
  '      }' + NL +
  '    }' + NL +
  '    ctx.restore();' + NL +
  '  }' + NL +
  '}'
);

/* 5. toScreenM（墨卡托坐标 → 屏幕） */
rep(
  'function toScreen(lon, lat){',
  'function toScreenM(mx, my){ return [ W / 2 + (mx - view.cx) * view.k, H / 2 - (my - view.cy) * view.k ]; }' + NL +
  'function toScreen(lon, lat){'
);

fs.writeFileSync(FILE, t);
console.log('注入完成：替换', n, '处，长度', t.length);
