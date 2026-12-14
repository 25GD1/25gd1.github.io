# -*- coding: utf-8 -*-
import os, json, collections, io, re
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT,'_audit','records.json'), encoding='utf-8'))
buf=io.StringIO()
def P(*a): print(*a, file=buf)

# a) 非18位身份证
P('=== a. 非法长度/非标准身份证 ===')
seen=collections.Counter()
for r in recs:
    i=(r.get('身份证号码') or '').strip()
    if not i or i=='\\N': continue
    if not re.fullmatch(r'\d{17}[\dXx]', i):
        seen[(i, len(i), (r.get('姓名') or ''))]+=1
for (i,l,nm),c in seen.most_common(50):
    P(f'  {i}  长度={l}  {nm}  x{c}')

# b) 350111196810254036
P('\n=== b. 350111196810254036 是否存在 ===')
for r in recs:
    if (r.get('身份证号码') or '').replace(' ','')=='350111196810254036':
        P('  ', r.get('_path'), r.get('_no'), r.get('姓名'), r.get('地址'))

# c) 叶荣挺
P('\n=== c. 叶荣挺 ===')
for r in recs:
    if (r.get('姓名') or '').strip()=='叶荣挺':
        P('  ', {k:v for k,v in r.items() if not k.startswith('_')}, '@', r.get('_path'), r.get('_no'))

# d) 性别与证号奇偶矛盾
P('\n=== d. 性别 vs 身份证第17位奇偶 ===')
W=[7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]
for r in recs:
    i=(r.get('身份证号码') or '').strip().upper()
    s=(r.get('性别') or '').strip()
    if re.fullmatch(r'\d{17}[\dX]', i) and s in ('男','女'):
        parity='男' if int(i[16])%2 else '女'
        if parity!=s:
            P(f'  {r.get("姓名")} {i} 记录性别={s} 证号推断={parity} @{r.get("_path")}#{r.get("_no")}')

# e) 赖梦琦出现
P('\n=== e. 赖梦琦出现记录 ===')
n=0
for r in recs:
    if '赖梦琦' in json.dumps(r, ensure_ascii=False):
        n+=1
        P('  ', r.get('_path'), r.get('_no'), r.get('姓名'), r.get('身份证号码'), r.get('地址'), r.get('手机号码'))
P(f'  共 {n} 条')

# f) 日溪社 vs 梓山社 身份证映射
P('\n=== f. 日溪社(MA8UU69B61) / 梓山社(MA8UU7503W) 身份证交叉 ===')
def members(code):
    m={}
    for r in recs:
        if r.get('信用代码')==code and (r.get('投资比例') or '').startswith('0.1'):
            i=(r.get('身份证号码') or '').strip().upper()
            nm=(r.get('姓名') or '').strip()
            if i: m.setdefault(i,set()).add((nm, r.get('地址') or ''))
    return m
A=members('93350111MA8UU69B61'); B=members('93350111MA8UU7503W')
P(f'  日溪社 {len(A)} 号  梓山社 {len(B)} 号  交集 {len(set(A)&set(B))}')
for i in sorted(set(A)&set(B)):
    P(f'   {i}: 日溪={sorted(A[i])} | 梓山={sorted(B[i])}')
P('  仅日溪:', sorted(set(A)-set(B)))
P('  仅梓山:', sorted(set(B)-set(A)))

# g) 地址与"户籍编号"字段
P('\n=== g. 户籍编号字段出现情况 ===')
hh=collections.Counter()
for r in recs:
    for k in r:
        if '户籍' in k:
            hh[k]+=1
P('  ', dict(hh))
for r in recs:
    if any('户籍编号' in k for k in r):
        P('  ', r.get('_path'), r.get('_no'), {k:v for k,v in r.items() if '户籍' in k or k in ('姓名','身份证号码','地址')})

open(os.path.join(ROOT,'_audit','check8.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
