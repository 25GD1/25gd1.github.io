# -*- coding: utf-8 -*-
"""验证：日溪社名册的身份证列是否整列来自梓山社名册（错列复制）。"""
import os, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a,file=buf)

SRC=os.path.join('4轮',r'350111198109146929.txt')
rows=[r for r in recs if r.get('_path')==SRC]
P(f'{SRC} 共 {len(rows)} 条')
P('\n--- 记录顺序（含姓名/身份证/地址/代码）---')
for r in sorted(rows, key=lambda x:int(x['_no'])):
    P(f'#{r["_no"]:>3}  {r.get("姓名")}\t{r.get("身份证号码")}\t{r.get("信用代码")}\t{r.get("地址")}\t{r.get("公司角色")}\t{r.get("投资比例")}')

# 每个姓名是否有独立身份证
NAMES=['赖作木','兰忠钦','蓝廷荣','雷其莲','蓝水珠','何飞凤','高正棋','刘昌海','何木俤','黄邦贤',
       '周美燕','肖尚政','肖运科','崔守平','肖政坚','肖运金','曹仰才','黄缄俤','方兴淦','肖历丁']
P('\n--- 各姓名出现的全部身份证 ---')
for nm in NAMES:
    ids=collections.Counter()
    for r in recs:
        if (r.get('姓名') or '').strip()==nm:
            ids[(r.get('身份证号码') or '').strip().upper()]+=1
    P(f'  {nm}: {dict(ids)}')

open(os.path.join(ROOT,'_audit','check9.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
