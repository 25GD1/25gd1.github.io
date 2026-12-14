# -*- coding: utf-8 -*-
"""抽出北峰社/湾仔社/梓山社缺失股东的真实信息，生成可粘贴的 js 片段。"""
import os, json, re, collections
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
OUT = os.path.join(ROOT, '_audit')
TARGETS = {
 '93350111066586892X': '北峰社',
 '93350111064146455N': '湾仔社',
 '93350111MA8UU7503W': '梓山社',
 '93350123574713157M': '罗源东元食用菌社',
 '93350111070874205A': '半岭社',
 '93350111MA355B0129': '亿芊社',
}
best = {}
for fn in ('records.json', 'records2.json'):
    p = os.path.join(OUT, fn)
    if not os.path.exists(p): continue
    for r in json.load(open(p, encoding='utf-8')):
        code = (r.get('信用代码') or '').strip()
        if code not in TARGETS: continue
        name = (r.get('姓名') or '').strip()
        pct = (r.get('投资比例') or '').strip()
        if not name or not pct: continue
        m = re.match(r'^([\d.]+)', pct)
        if not m: continue
        v = float(m.group(1))
        if v <= 1: v = round(v * 100, 4)
        idc = (r.get('身份证号码') or '').strip().upper()
        if idc in ('\\N', 'NONE', '无'): idc = ''
        addr = (r.get('地址') or '').strip()
        if addr in ('\\N', '无', '0'): addr = ''
        role = (r.get('公司角色') or '').strip()
        amt = (r.get('投资金额') or '').strip()
        key = (code, name)
        sc = (1 if re.fullmatch(r'\d{17}[\dX]', idc) else 0) * 4 + (1 if addr else 0)
        if key not in best or sc > best[key][0]:
            best[key] = (sc, code, name, idc, addr, role, v, amt)

lines = []
for (code, name), (sc, c, n, idc, addr, role, v, amt) in sorted(best.items(), key=lambda kv: (kv[1][1], -kv[1][6])):
    lines.append(f'{TARGETS[code]}|{n}|{idc}|{addr}|{v:g}%|{amt}|{role}')
open(os.path.join(OUT, 'missing_holders.txt'), 'w', encoding='utf-8').write('\n'.join(lines))
print('ok', len(lines))
