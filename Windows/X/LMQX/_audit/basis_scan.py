# -*- coding: utf-8 -*-
"""为缺 basis 的人物，从原始记录中算出证据强度，输出 JSON 供改写 js 使用。"""
import os, re, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'; OUT=os.path.join(ROOT,'_audit')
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

# 读取 js 里缺 basis 的 person
src=open(os.path.join(ROOT,'架构','关系数据.js'),encoding='utf-8').read()
pat=re.compile(r"person\('([^']+)',\s*'([^']+)',\s*'([^']+)',\s*\{([^}]*)\}")
res={}
for m in pat.finditer(src):
    pid,label,cl,body=m.groups()
    if 'basis' in body: continue
    idc=re.search(r"idcard:\s*'([^']*)'",body)
    ph=re.search(r"phone:\s*'([^']*)'",body)
    idc=idc.group(1) if idc else ''
    ph=ph.group(1) if ph else ''
    rec_name=label.split('(')[0]
    rs=[r for r in recs if g(r,'姓名')==rec_name]
    if idc:
        rs2=[r for r in rs if I(r).upper().startswith(idc[:15])]
        if rs2: rs=rs2
    codes=collections.Counter(g(r,'信用代码') for r in rs if g(r,'信用代码'))
    adds=set(g(r,'地址') for r in rs if g(r,'地址') and g(r,'地址') not in ('\\N','无','0'))
    res[pid]={'label':label,'idcard':idc,'phone':ph,'n':len(rs),'codes':dict(codes),'addrs':sorted(adds)[:4]}

out=[]
for pid,v in sorted(res.items(), key=lambda kv:-kv[1]['n']):
    out.append(f"{pid} | {v['label']} | ID={v['idcard']} | 记录{v['n']}条 | 主体{len(v['codes'])} | {list(v['codes'].items())[:3]} | 地址{v['addrs'][:2]}")
open(os.path.join(OUT,'basis_need.txt'),'w',encoding='utf-8').write('\n'.join(out))
json.dump(res,open(os.path.join(OUT,'basis_need.json'),'w',encoding='utf-8'),ensure_ascii=False,indent=1)
print('ok',len(res))
