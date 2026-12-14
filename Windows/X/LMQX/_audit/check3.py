# -*- coding: utf-8 -*-
"""LMQX 冲突体检 3：金额/比例/资本、地址冲突、手机共号、性别、日期、主体名册详情。"""
import os, re, json, collections, io

ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT, '_audit', 'records.json'), encoding='utf-8'))
buf = io.StringIO()
def P(*a): print(*a, file=buf)

def fid(r):
    return (r.get('身份证号码') or '').strip().upper()

# ---------- A. 身份证 -> 多个地址 ----------
id_addr = collections.defaultdict(collections.Counter)
id_name = collections.defaultdict(collections.Counter)
id_sex  = collections.defaultdict(collections.Counter)
id_phone = collections.defaultdict(set)
for r in recs:
    i = fid(r)
    if not i or i == '\\N':
        continue
    if r.get('地址'): id_addr[i][r['地址'].strip()] += 1
    if r.get('姓名'): id_name[i][r['姓名'].strip()] += 1
    if r.get('性别'): id_sex[i][r['性别'].strip()] += 1
    if r.get('手机号码'): id_phone[i].add(r['手机号码'].strip())

P('=== A. 同一身份证对应多地址（>=3 个才列）===')
for i, addrs in id_addr.items():
    if len(addrs) >= 3:
        P(f'{i} {dict(id_name[i])}  {len(addrs)} 个地址')
        for a, c in addrs.most_common(8):
            P(f'    {c}x  {a}')

P('\n=== B. 同号性别矛盾 ===')
for i, s in id_sex.items():
    if len(s) > 1:
        P(f'{i} {dict(id_name[i])} 性别={dict(s)}')

P('\n=== C. 手机号被多人共用（>=4 个不同身份证）===')
ph2ids = collections.defaultdict(set)
ph2nm = collections.defaultdict(set)
for r in recs:
    p = (r.get('手机号码') or '').strip()
    i = fid(r)
    if p and i and i != '\\N':
        ph2ids[p].add(i)
        if r.get('姓名'): ph2nm[p].add(r['姓名'].strip())
for p, ids in sorted(ph2ids.items(), key=lambda x: -len(x[1])):
    if len(ids) >= 4:
        P(f'{p}  {len(ids)}人  {sorted(ph2nm[p])}')

# ---------- D. 投资金额 vs 比例一致性（同主体内） ----------
P('\n=== D. 同主体内 金额/比例 与 主体资本 的算术矛盾 ===')
code2rows = collections.defaultdict(list)
for r in recs:
    code = r.get('信用代码')
    if not code: continue
    try:
        ra = float(r.get('投资比例')) if r.get('投资比例') not in (None,'','\\N') else None
        am = float(r.get('投资金额')) if r.get('投资金额') not in (None,'','\\N') else None
    except Exception:
        continue
    code2rows[code].append((fid(r), r.get('姓名'), ra, am, r.get('_path'), r.get('_no')))
for code, rows in code2rows.items():
    # 用每对 (ra, am) 推断资本，看是否一致
    caps = collections.Counter()
    for i, nm, ra, am, p, n in rows:
        if ra and am and ra > 0:
            cap = round(am / ra, 2)
            caps[cap] += 1
    if len(caps) > 1:
        P(f'[主体 {code}] 推断资本不一致：{dict(caps)}')
        for i, nm, ra, am, p, n in rows[:12]:
            P(f'    {nm} {i} 比例={ra} 金额={am} -> {round(am/ra,2) if ra and am and ra>0 else "?"}  ({p} #{n})')

# ---------- E. 主体名册明细（用于与文档对照） ----------
P('\n=== E. 重点主体名册明细 ===')
KEY = ['93350111066586892X','93350111MA8UU69B61','93350111MA8UU7503W','93350111MA355B0129',
       '933501110687763312','93350111070874205A','93350111064146455N','93350111399660894N',
       '93350111399660907C','93350111MA355BH29G','91350111MACN1M0A75','91350121MA8RGFRP02',
       '91350211MA32PWDM0B','91350111MA32TG9X3H','91350123669278135H','91350111MAC4LWDP11']
for code in KEY:
    rows = code2rows.get(code, [])
    if not rows: 
        P(f'\n[{code}] 无记录')
        continue
    P(f'\n[{code}] {len(rows)} 条')
    seen = set()
    for i, nm, ra, am, p, n in rows:
        k = (i, nm, ra, am)
        if k in seen: continue
        seen.add(k)
        P(f'    {nm}\t{i}\t{ra}\t{am}\t({p} #{n})')

open(os.path.join(ROOT,'_audit','check3.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('done')
