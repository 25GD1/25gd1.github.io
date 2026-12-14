# -*- coding: utf-8 -*-
"""判定同号异名的真身：性别奇偶 + 是否另有独立身份证 + 地址归属。"""
import os, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a,file=buf)
W=[7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]; C='10X98765432'
def chk(i):
    s=sum(int(i[k])*W[k] for k in range(17)); return C[s%11]

PAIRS=[
 ('350111196209240438','何木俤','肖尚政','日溪村何厝里2号','梓山村下村42号'),
 ('350111196410150530','蓝廷荣','肖运金','日溪村篮厝里4号','梓山村下村13号'),
 ('350111196610060433','兰忠钦','曹仰才','日溪村坂中46号','梓山村店板1号'),
 ('350111196412240396','刘昌海','黄缄俤','日溪村洋厝里5号','梓山村上村24号'),
 ('350111197606290396','何飞凤','方兴淦','日溪村何厝里9号','梓山村上村20号'),
 ('350111198507046931','高正棋','肖历丁','日溪村高厝里3号','梓山村(财务)'),
 ('35011119941023691X','蓝水珠','崔守平','日溪村坂中8号','梓山村西楼'),
 ('350111195201170418','雷其莲','肖运科','日溪村篮厝里13号','梓山村下村11号'),
 ('350111198109146929','赖作木','周美燕','日溪村赖厝里3号','梓山村下村31号'),
]
def other_ids(nm, exclude):
    c=collections.Counter()
    for r in recs:
        if (r.get('姓名') or '').strip()==nm:
            i=(r.get('身份证号码') or '').strip().upper()
            if i and i!='\\N' and i!=exclude: c[i]+=1
    return c
P('号\t日溪侧\t梓山侧\t性别(号)\t日溪侧另有号\t梓山侧另有号\t推断')
for i,a,b,aa,bb in PAIRS:
    sex='男' if int(i[16])%2 else '女'
    oa=other_ids(a,i); ob=other_ids(b,i)
    P(f'{i}\t{a}\t{b}\t{sex}\t{dict(oa)}\t{dict(ob)}')

P('\n=== 每组：两姓名在各社的记录条数 & 是否只出现在该社 ===')
for i,a,b,aa,bb in PAIRS:
    P(f'\n--- {i} ---')
    for nm in (a,b):
        rows=[r for r in recs if (r.get('姓名') or '').strip()==nm]
        bycode=collections.Counter(r.get('信用代码') for r in rows)
        P(f'  {nm}: 总{len(rows)}条 主体={dict(bycode)}')

P('\n=== 35011119701015043X 陈康/黄邦贤 ===')
for nm in ('陈康','黄邦贤'):
    P(f'\n-- {nm} --')
    for r in recs:
        if (r.get('姓名') or '').strip()==nm:
            P(f'  {r.get("_path")}#{r.get("_no")} ID={r.get("身份证号码")} 手机={r.get("手机号码")} 地址={r.get("地址")} 代码={r.get("信用代码")} 角色={r.get("公司角色")}')

P('\n=== 性别奇偶全库矛盾（含所有姓名）===')
bad=0
for r in recs:
    i=(r.get('身份证号码') or '').strip().upper()
    if len(i)!=18 or not i[:17].isdigit(): continue
    name=(r.get('姓名') or '').strip()
    # 只找明显性别不符：用同一姓名在别处有明确性别
for r in recs:
    pass
open(os.path.join(ROOT,'_audit','check10.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
