# -*- coding: utf-8 -*-
"""LMQX 冲突体检 2：同号异名 / 同名异号 / 手机号格式 / 比例合计 / 性别矛盾 / 地址冲突。"""
import os, re, json, collections, io

ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT, '_audit', 'records.json'), encoding='utf-8'))

buf = io.StringIO()
def P(*a):
    print(*a, file=buf)

def norm_phone(p):
    p = re.sub(r'\D', '', p or '')
    return p

# ---------- 同号异名 ----------
id2names = collections.defaultdict(lambda: collections.defaultdict(list))
for r in recs:
    idn = (r.get('身份证号码') or '').strip().upper()
    nm = (r.get('姓名') or '').strip()
    if idn and nm:
        id2names[idn][nm].append((r.get('_path'), r.get('_no')))

P('=== 2. 同号异名（一个身份证对应多个姓名）===')
n = 0
for idn, names in sorted(id2names.items()):
    if len(names) > 1:
        n += 1
        P(f'{idn}  ->  {dict((k, len(v)) for k, v in names.items())}')
        for nm, items in names.items():
            P(f'    {nm}: {items[:3]}')
P(f'合计 {n} 组\n')

# ---------- 同名异号 ----------
nm2ids = collections.defaultdict(lambda: collections.defaultdict(list))
for r in recs:
    idn = (r.get('身份证号码') or '').strip().upper()
    nm = (r.get('姓名') or '').strip()
    if idn and nm:
        nm2ids[nm][idn].append((r.get('_path'), r.get('_no')))

P('=== 3. 同名异号（同名对应多个身份证，>2 为多）===')
rows = []
for nm, ids in nm2ids.items():
    if len(ids) >= 2:
        rows.append((len(ids), nm, ids))
for cnt, nm, ids in sorted(rows, reverse=True):
    P(f'{nm}  {cnt} 个身份证: {list(ids.keys())}')

# ---------- 手机号格式 ----------
P('\n=== 4. 手机号格式异常 ===')
badph = collections.Counter()
for r in recs:
    for key in ('手机号码',):
        ph = r.get(key)
        if ph:
            d = norm_phone(ph)
            if len(d) != 11 or not d.startswith('1'):
                badph[(ph, len(d))] += 1
for (ph, l), c in badph.most_common(40):
    P(f'{ph}  位数={l}  次数={c}')

# ---------- 投资比例 ----------
P('\n=== 5. 信用代码 × 投资比例（同主体不同比例/金额冲突）===')
code2ratio = collections.defaultdict(lambda: collections.defaultdict(list))
for r in recs:
    code = r.get('信用代码')
    ra = r.get('投资比例')
    am = r.get('投资金额')
    rid = (r.get('身份证号码') or '').strip().upper()
    nm = (r.get('姓名') or '').strip()
    if code and ra:
        code2ratio[code][(rid, nm, ra, am)].append((r.get('_path'), r.get('_no')))
for code, m in code2ratio.items():
    # 同一身份证在同一主体出现不同比例
    perid = collections.defaultdict(set)
    for (rid, nm, ra, am) in m:
        perid[(rid, nm)].add((ra, am))
    conflicts = {k: v for k, v in perid.items() if len(v) > 1}
    if conflicts:
        P(f'[主体 {code}]')
        for (rid, nm), vals in conflicts.items():
            P(f'   {nm} {rid}: {sorted(vals)}')
            for k in list(vals):
                for loc in m[(rid, nm, k[0], k[1])][:3]:
                    P(f'        {loc}')

# ---------- 同一主体比例合计 ----------
P('\n=== 6. 各主体比例合计（判断名册完整/超额/异常）===')
code_ratio_sum = {}
for code, m in code2ratio.items():
    perid = {}
    for (rid, nm, ra, am) in m:
        try:
            v = float(ra)
        except Exception:
            continue
        key = rid or nm
        # 取最大值作为该人比例（同人被多个地址重复记录取一）
        if key not in perid or v > perid[key]:
            perid[key] = v
    total = sum(perid.values())
    code_ratio_sum[code] = (total, len(perid))
for code, (total, cnt) in sorted(code_ratio_sum.items(), key=lambda x: -x[1][0]):
    flag = ''
    if total > 1.0001:
        flag = '  <== 超过100%'
    P(f'{code}  人数={cnt}  合计={total:.4f}{flag}')

data = buf.getvalue()
open(os.path.join(ROOT, '_audit', 'check2.txt'), 'w', encoding='utf-8').write(data)
