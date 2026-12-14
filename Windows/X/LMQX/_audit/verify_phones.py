# -*- coding: utf-8 -*-
"""把 v5 文档中出现的人物-手机号-身份证断言，逐条回查原始记录。"""
import os, re, json, collections, io
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
doc=open(os.path.join(ROOT,'案件调查完整交接文档_v5.md'),encoding='utf-8').read()
buf=io.StringIO()
def P(*a): print(*a,file=buf)

# 手机号索引
ph2name=collections.defaultdict(collections.Counter)
name2ph=collections.defaultdict(collections.Counter)
wx=collections.defaultdict(set)   # 手机 -> 微信名集合
wxrecs=[]
for r in recs:
    p=(r.get('手机号码') or '').strip()
    nm=(r.get('姓名') or '').strip()
    w=(r.get('微信名') or '').strip()
    if p and nm: ph2name[p][nm]+=1
    if p and nm: name2ph[nm][p]+=1
    if p and w:
        wx[p].add(w)
        wxrecs.append((p,w,r.get('_path'),r.get('_no'),r.get('签名')))

phones=sorted(set(re.findall(r'\b1[3-9]\d{9}\b', doc)))
P(f'doc 中出现的 11 位手机号 {len(phones)} 个\n')
for p in phones:
    names=ph2name.get(p)
    P(f'=== {p} ===')
    if names:
        P(f'   持号姓名({len(names)}): {dict(names)}')
    else:
        P('   [原始数据中无此号]')
    if wx.get(p):
        for w in wx[p]:
            P(f'   微信名: {w}')
    P('')

P('\n================ 微信名记录全表 ================')
for p,w,pa,no,sig in wxrecs:
    P(f'  {p}\t{w}\t签名={sig}\t@{pa}#{no}')

open(os.path.join(ROOT,'_audit','verify_phones.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok', len(phones))
