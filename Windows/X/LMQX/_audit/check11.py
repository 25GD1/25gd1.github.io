# -*- coding: utf-8 -*-
import os, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a,file=buf)

P('=== 亿芊社 93350111MA355B0129 ===')
for r in recs:
    if r.get('信用代码')=='93350111MA355B0129':
        P(f'  {r.get("姓名")}\t{r.get("身份证号码")}\t{r.get("投资比例")}\t{r.get("投资金额")}\t{r.get("公司角色")}\t{r.get("地址")} @{r.get("_path")}#{r.get("_no")}')

P('\n=== 赖雪华 350111... / 全部 ===')
for r in recs:
    if (r.get('姓名') or '').strip()=='赖雪华':
        P(f'  ID={r.get("身份证号码")} 手机={r.get("手机号码")} 地址={r.get("地址")} 户籍={r.get("户籍编号")} 代码={r.get("信用代码")} @{r.get("_path")}#{r.get("_no")}')

P('\n=== 赖梦莹 35011120010505156X ===')
for r in recs:
    if (r.get('身份证号码') or '')=='35011120010505156X':
        P(f'  {r.get("_path")}#{r.get("_no")} 姓名={r.get("姓名")} 手机={r.get("手机号码")} 地址={r.get("地址")} 公司={r.get("公司名称")} 代码={r.get("信用代码")} 日期={r.get("开始日期")}')

P('\n=== 10位手机号 / 异常号 ===')
c=collections.Counter()
for r in recs:
    p=(r.get('手机号码') or '').strip()
    if p and len(p)!=11:
        c[(p,len(p))]+=1
for k,v in c.most_common(): P(f'  {k} x{v}')

P('\n=== 身份证字段非标准值 ===')
c2=collections.Counter()
for r in recs:
    i=(r.get('身份证号码') or '').strip()
    if i and (len(i)!=18 or not i[:17].isdigit()):
        c2[(i,(r.get('姓名') or ''))]+=1
for k,v in c2.most_common(20): P(f'  {k} x{v}')

P('\n=== 高兰金 全部 ===')
for r in recs:
    if (r.get('姓名') or '').strip()=='高兰金':
        P(f'  ID={r.get("身份证号码")} 手机={r.get("手机号码")} 地址={r.get("地址")} 代码={r.get("信用代码")} 比例={r.get("投资比例")} 角色={r.get("公司角色")} @{r.get("_path")}#{r.get("_no")}')

open(os.path.join(ROOT,'_audit','check11.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
