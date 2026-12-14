# -*- coding: utf-8 -*-
"""关键假设核验：日溪社名册身份证列是否整列来自梓山社名册。"""
import os, re, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
OUT=os.path.join(ROOT,'_audit')
buf=io.StringIO()
def P(*a): print(*a,file=buf)

recs=[]
seen=set()
for fn in ('records.json','records2.json'):
    p=os.path.join(OUT,fn)
    if os.path.exists(p):
        for r in json.load(open(p,encoding='utf-8')):
            k=(r.get('_path'),str(r.get('_no')),r.get('姓名'),r.get('身份证号码'),r.get('信用代码'),r.get('手机号码'),r.get('投资比例'))
            if k in seen: continue
            seen.add(k); recs.append(r)
def g(r,k): return (r.get(k) or '').strip()
def I(r):
    v=g(r,'身份证号码').upper()
    return '' if v in ('\\N','NONE','无') else v

RIXI='93350111MA8UU69B61'; ZISHAN='93350111MA8UU7503W'

def roster(code, ratio_only=True):
    m={}
    for r in recs:
        if g(r,'信用代码')!=code: continue
        nm=g(r,'姓名'); i=I(r)
        if not nm: continue
        if ratio_only and not g(r,'投资比例'): continue
        m.setdefault(nm,set()).add(i)
    return m

A=roster(RIXI); B=roster(ZISHAN)
P('日溪社名册:', {k:sorted(v) for k,v in A.items()})
P('\n梓山社名册:', {k:sorted(v) for k,v in B.items()})

idsA=set(); 
for v in A.values(): idsA|=v
idsB=set()
for v in B.values(): idsB|=v
# 梓山社成员"自有"证号（取该姓名在梓山社的号）
ownB={nm:sorted(v) for nm,v in B.items()}
P(f'\n日溪社证号集合({len(idsA)}): {sorted(idsA)}')
P(f'梓山社成员证号({len(idsB)}): {sorted(idsB)}')
P(f'\n交集 {len(idsA&idsB)}: {sorted(idsA&idsB)}')
P(f'日溪独有: {sorted(idsA-idsB)}')
P(f'梓山独有(未出现在日溪名册): {sorted(idsB-idsA)}')

P('\n=== 逐行：日溪姓名 → 名册里的号 → 该号真实持有人 ===')
for nm,ids in A.items():
    for i in ids:
        holders=collections.Counter(g(r,'姓名') for r in recs if I(r)==i and g(r,'姓名'))
        P(f'  日溪「{nm}」 记录的号={i} → 该号在原始记录中登记的姓名={dict(holders)}')

P('\n=== 反向验证：这些人自己的"自有号"（出现在非日溪社事务里）===')
for nm in A:
    rows=[r for r in recs if g(r,'姓名')==nm and g(r,'信用代码')!=RIXI]
    ids=collections.Counter(I(r) for r in rows if I(r))
    addrs=collections.Counter(g(r,'地址') for r in rows if g(r,'地址'))
    codes=collections.Counter(g(r,'信用代码') for r in rows if g(r,'信用代码'))
    P(f'  {nm}: 非日溪社证号={dict(ids)}')
    P(f'      主体={dict(codes)}  地址={dict(addrs)}')

P('\n=== 日溪社名册地址 vs 自有事务地址（验证"姓名+地址"列是真的）===')
for nm,ids in A.items():
    r_rows={g(r,'地址') for r in recs if g(r,'信用代码')==RIXI and g(r,'姓名')==nm and g(r,'地址')}
    o_rows={g(r,'地址') for r in recs if g(r,'姓名')==nm and g(r,'信用代码')!=RIXI and g(r,'地址')}
    if r_rows and o_rows:
        P(f'  {nm}: 日溪={sorted(r_rows)} | 自有={sorted(o_rows)}  {"【一致】" if r_rows&o_rows else "【不一致】"}')

open(os.path.join(OUT,'hypo.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
