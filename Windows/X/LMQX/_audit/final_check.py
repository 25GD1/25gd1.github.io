# -*- coding: utf-8 -*-
"""终版判定：以「同一事务内自洽」为准。
一个号属于谁，看它在【多个不同主体】里跟哪个姓名、哪个地址一起出现。"""
import os, re, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'; OUT=os.path.join(ROOT,'_audit')
buf=io.StringIO()
def P(*a): print(*a,file=buf)

recs=[]; seen=set()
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
    return '' if v in ('\\N','NONE','无','') else v

RIXI='93350111MA8UU69B61'; ZISHAN='93350111MA8UU7503W'

def dump(code,title):
    P('\n'+'='*95); P(f'{title}  {code}'); P('='*95)
    rows=[r for r in recs if g(r,'信用代码')==code]
    per=collections.defaultdict(list)
    for r in rows:
        nm=g(r,'姓名')
        if nm: per[nm].append(r)
    for nm in sorted(per, key=lambda n:-len(per[n])):
        rs=per[nm]
        ids=collections.Counter(I(r) for r in rs if I(r))
        addrs=collections.Counter(g(r,'地址') for r in rs if g(r,'地址'))
        roles=collections.Counter(g(r,'公司角色') for r in rs if g(r,'公司角色'))
        ratios=collections.Counter(g(r,'投资比例') for r in rs if g(r,'投资比例'))
        P(f'\n  ● {nm}  x{len(rs)}')
        P(f'      证号={dict(ids)}')
        P(f'      地址={dict(addrs)}')
        P(f'      角色={dict(roles)}  比例={dict(ratios)}')
    return per

A=dump(RIXI,'日溪社（名册姓名/地址为真，证号列待判）')
B=dump(ZISHAN,'梓山社（对照组）')

P('\n'+'='*95); P('【判定】每个日溪社姓名：其"自有证号"来自哪些非日溪社主体'); P('='*95)
for nm in sorted(A):
    rs=[r for r in recs if g(r,'姓名')==nm and g(r,'信用代码') not in (RIXI,'')]
    ids=collections.Counter(I(r) for r in rs if I(r))
    P(f'\n  {nm}:')
    if not ids:
        P('      ✗ 除日溪社外无任何事务记录 → 无法确认真身证号，标 pending')
        continue
    for i,c in ids.most_common():
        others=collections.Counter(g(r,'姓名') for r in recs if I(r)==i and g(r,'姓名'))
        codes=collections.Counter(g(r,'信用代码') for r in recs if I(r)==i and g(r,'姓名')==nm and g(r,'信用代码'))
        P(f'      {i} x{c}  该号持有人={dict(others)}  用于主体={dict(codes)}')

P('\n'+'='*95); P('【反查】日溪社名册里那 9 个号，真正属于谁'); P('='*95)
badids=['350111198109146929','350111196610060433','350111196410150530','350111195201170418',
        '35011119941023691X','350111197606290396','350111198507046931','350111196412240396','350111196209240438']
for i in badids:
    P(f'\n  {i}')
    for nm,c in collections.Counter(g(r,'姓名') for r in recs if I(r)==i and g(r,'姓名')).most_common():
        codes=collections.Counter(g(r,'信用代码') for r in recs if I(r)==i and g(r,'姓名')==nm and g(r,'信用代码'))
        addrs=collections.Counter(g(r,'地址') for r in recs if I(r)==i and g(r,'姓名')==nm and g(r,'地址'))
        P(f'      {nm} x{c} 主体={dict(codes)} 地址={dict(addrs)}')

open(os.path.join(OUT,'verdict.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
