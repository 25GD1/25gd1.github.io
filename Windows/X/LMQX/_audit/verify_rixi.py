# -*- coding: utf-8 -*-
import os, json, io, collections, re
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a,file=buf)
W=[7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]; C='10X98765432'
def ok(i):
    if not re.fullmatch(r'\d{17}[\dXx]', i or ''): return '格式异常'
    s=sum(int(i[k])*W[k] for k in range(17))
    return '校验OK' if C[s%11]==i[17].upper() else f'校验应为{C[s%11]}'

RIXI='93350111MA8UU69B61'
P('=== 日溪社名册原始 10 行（投资自然人）===')
rows=[r for r in recs if r.get('信用代码')==RIXI and (r.get('投资比例') or '').startswith('0.1')]
roster={}
for r in sorted(rows,key=lambda x:(x.get('_path'),int(x.get('_no')))):
    nm=(r.get('姓名') or '').strip(); idn=(r.get('身份证号码') or '').strip()
    if nm not in roster:
        roster[nm]=idn
        P(f'  {nm}\t{idn}\t{r.get("地址")}\t{r.get("投资比例")}')

P('\n=== 逐人：名册号 vs 姓名全库所有号 ===')
for nm, idn in roster.items():
    P(f'\n--- {nm}（名册 {idn} {ok(idn)}）---')
    ids=collections.Counter()
    for r in recs:
        if (r.get('姓名') or '').strip()==nm:
            ids[(r.get('身份证号码') or '\\N').strip().upper()]+=1
    for i,c in ids.most_common():
        addrs=collections.Counter((r.get('地址') or '-') for r in recs
                                  if (r.get('姓名') or '').strip()==nm and (r.get('身份证号码') or '\\N').strip().upper()==i)
        codes=collections.Counter((r.get('信用代码') or '-') for r in recs
                                  if (r.get('姓名') or '').strip()==nm and (r.get('身份证号码') or '\\N').strip().upper()==i)
        P(f'   {i} [{ok(i)}] x{c}')
        P(f'      地址={dict(addrs)}')
        P(f'      主体={dict(codes)}')

P('\n=== 谁的记录带 350111196207190457 / 350111197103166924 等自有号 ===')
for i in ['350111196207190457','350111197103166924','350111196311100490','350111196409050452','350111196602086924','350111195808040417','350111198906046912']:
    names=collections.Counter((r.get('姓名') or '').strip() for r in recs if (r.get('身份证号码') or '').strip().upper()==i)
    P(f'  {i} [{ok(i)}] → {dict(names)}')

P('\n=== 洋厝里5号 / 洋中厝5号 出现 ===')
for kw in ['洋厝里','洋中厝']:
    P(f'  -- {kw} --')
    for r in recs:
        a=(r.get('地址') or '')
        if kw in a:
            P(f'    {r.get("姓名")}\t{r.get("身份证号码")}\t{a}\t{r.get("信用代码")}\t{r.get("投资比例")}')

P('\n=== 何飞凤 / 方兴淦 全部记录 ===')
for nm in ['何飞凤','方兴淦']:
    P(f'  -- {nm} --')
    for r in recs:
        if (r.get('姓名') or '').strip()==nm:
            P(f'    ID={r.get("身份证号码")} 性别={r.get("性别")} 地址={r.get("地址")} 手机={r.get("手机号码")} 代码={r.get("信用代码")} 角色={r.get("公司角色")} @{r.get("_path")}#{r.get("_no")}')

open(os.path.join(ROOT,'_audit','verify_rixi.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
