# -*- coding: utf-8 -*-
"""以「事务闭环」判定：证号/手机 归属谁。合并两版解析结果，输出每个主体的完整名册档案。"""
import os, re, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
OUT=os.path.join(ROOT,'_audit')
buf=io.StringIO()
def P(*a): print(*a,file=buf)

recs=[]
for fn in ('records.json','records2.json'):
    p=os.path.join(OUT,fn)
    if os.path.exists(p):
        recs += json.load(open(p,encoding='utf-8'))
# 去重
seen=set(); U=[]
for r in recs:
    key=(r.get('_path'),str(r.get('_no')),r.get('姓名'),r.get('身份证号码'),r.get('信用代码'),r.get('手机号码'),r.get('投资比例'))
    if key in seen: continue
    seen.add(key); U.append(r)
recs=U
P(f'合并去重后 {len(recs)} 条')

def g(r,k): return (r.get(k) or '').strip()
def idn(r): 
    v=g(r,'身份证号码').upper()
    return '' if v in ('\\N','NONE','无') else v

# ---------- 1. 按主体列名册 ----------
P('\n' + '='*100)
P('【1】各主体名册（按 信用代码 聚合，去重 (姓名,证号)）')
P('='*100)
bycode=collections.defaultdict(list)
for r in recs:
    c=g(r,'信用代码')
    if c: bycode[c].append(r)

for c in sorted(bycode, key=lambda x:-len(bycode[x])):
    rows=bycode[c]
    members={}
    for r in rows:
        k=(g(r,'姓名'), idn(r))
        if k[0]: members.setdefault(k, []).append(r)
    # 比例合计
    tot=0.0; ratios=[]
    for (nm,i),rs in members.items():
        for r in rs:
            v=g(r,'投资比例')
            if v:
                try:
                    f=float(v)
                    if 0<f<=1: ratios.append((nm,f)); tot+=f; break
                except: pass
    P(f'\n--- {c} --- 记录{len(rows)} 去重成员{len(members)} 比例项{len(ratios)} 合计={tot:.4f}')
    if ratios and abs(tot-1)>0.001:
        P(f'    !! 比例合计 {tot:.4f} ≠ 1  差 {1-tot:+.4f}')
    for (nm,i),rs in sorted(members.items(), key=lambda kv:(-len(kv[1]), kv[0][0])):
        addrs=sorted({g(r,'地址') for r in rs if g(r,'地址')})
        roles=sorted({g(r,'公司角色') for r in rs if g(r,'公司角色')})
        ratios_=sorted({g(r,'投资比例') for r in rs if g(r,'投资比例')})
        phones=sorted({g(r,'手机号码') for r in rs if g(r,'手机号码')})
        P(f'   {nm or "(空)"}\t{i or "-"}\t比例={ratios_}\t角色={roles}\t地址={addrs}\t手机={phones}')

# ---------- 2. 每个证号的事务档案 ----------
P('\n' + '='*100)
P('【2】证号 → 事务档案（谁在用这个号、在哪些主体、什么地址）')
P('='*100)
byid=collections.defaultdict(list)
for r in recs:
    i=idn(r)
    if i: byid[i].append(r)
for i in sorted(byid, key=lambda x:-len(byid[x])):
    rows=byid[i]
    names=collections.Counter(g(r,'姓名') for r in rows if g(r,'姓名'))
    if len(names)==1: continue      # 单一姓名不列（健康）
    P(f'\n--- {i}  被{len(names)}个姓名使用 ---')
    for nm,c in names.most_common():
        rs=[r for r in rows if g(r,'姓名')==nm]
        addrs=sorted({g(r,'地址') for r in rs if g(r,'地址')})
        codes=sorted({g(r,'信用代码') for r in rs if g(r,'信用代码')})
        P(f'   {nm} x{len(rs)}  地址={addrs}  主体={codes}')

# ---------- 3. 手机号归属分类 ----------
P('\n' + '='*100)
P('【3】手机号归属：本人号 / 社用号 / 代办号 / 前机主')
P('='*100)
byph=collections.defaultdict(list)
for r in recs:
    p=g(r,'手机号码')
    if re.fullmatch(r'\d{9,11}',p): byph[p].append(r)

def cls(p, rows):
    names=collections.Counter(g(r,'姓名') for r in rows if g(r,'姓名'))
    codes=collections.Counter(g(r,'信用代码') for r in rows if g(r,'信用代码'))
    n=len(names)
    if n>=10: t='社用/代办号'
    elif n>=3: t='多户共用'
    elif n==2: t='两人共用'
    elif n==1: t='本人号'
    else: t='无实名记录'
    return t,n,names,codes

for p in sorted(byph, key=lambda x:-len(byph[x])):
    rows=byph[p]; t,n,names,codes=cls(p,rows)
    if n<=2 and len(rows)<=3: continue
    P(f'\n{p}  [{t}] 持号姓名{n}个 记录{len(rows)}')
    P(f'   姓名: {dict(names.most_common(8))}')
    P(f'   主体: {dict(codes.most_common(6))}')

open(os.path.join(OUT,'resolve.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok', len(recs), len(bycode), len(byid), len(byph))
