# -*- coding: utf-8 -*-
"""专查北峰社等名册的重复/缺漏与算术异常。"""
import os, json, collections, io
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT,'_audit','records.json'), encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a, file=buf)

CODE='93350111066586892X'
rows=[r for r in recs if r.get('信用代码')==CODE]
P(f'北峰社原始记录 {len(rows)} 条')

# 按身份证去重，看姓名/比例/金额
byid=collections.OrderedDict()
for r in rows:
    i=(r.get('身份证号码') or '').strip().upper()
    nm=(r.get('姓名') or '').strip()
    key=i or ('NAME:'+nm)
    byid.setdefault(key, []).append(r)

P(f'去重后成员 {len(byid)} 人')
ratio_sum=0.0
no_ratio=[]
for k,v in byid.items():
    nm=set((x.get('姓名') or '') for x in v)
    ras=set()
    for x in v:
        ra=x.get('投资比例'); am=x.get('投资金额')
        if ra: ras.add((ra,am))
    if ras:
        for ra,am in ras:
            ratio_sum+=float(ra)
    else:
        no_ratio.append((k,nm))
    P(f'  {k}\t{"/".join(sorted(nm))}\t{sorted(ras) if ras else "无比例"}')
P(f'\n比例合计={ratio_sum:.4f}  无比例人数={len(no_ratio)}')
for x in no_ratio: P(f'   无比例: {x}')

# 1% 人数
ones=0; other=[]
for k,v in byid.items():
    ra=None
    for x in v:
        if x.get('投资比例'): ra=float(x['投资比例']); break
    if ra is None: continue
    if abs(ra-0.01)<1e-9: ones+=1
    else: other.append((k,ra))
P(f'\n1%成员数={ones}  其他比例={other}')
P(f'理论合计 = 0.30+0.22+{ones}×0.01 = {0.30+0.22+ones*0.01:.2f}')

open(os.path.join(ROOT,'_audit','check4.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
