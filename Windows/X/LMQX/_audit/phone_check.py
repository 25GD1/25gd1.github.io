# -*- coding: utf-8 -*-
"""核验 v5/架构 中的手机号断言：号码实际登记在谁名下、覆盖多少主体。"""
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

TARGET = {
 '赖作玉':'350111195411060399',
 '高兰金':'350111196102140322',
 '周新群':'350111197509050454',
 '刘必生':'350111195912230392',
 '刘昌贵':'35011119821021691X',
 '黄邦贤':'35011119701015043X',
 '赖守明':'350111198208216910',
 '赖雪华':'350111198707056923',
 '黄世飞':'35011119961008691X',
 '黄式津':'350111199407105070',
 '林坤妹':'350121195703116721',
 '张红艳':None,
 '肖历丁':'350111198507046931',
 '赖作木':'350111195808040417',
 '黄缄俤':'350111196412240396',
 '肖尚政':'350111196209240438',
}

P('='*100); P('【手机号核验】每个号码：以该姓名+证号登记过几次、横跨几个主体'); P('='*100)
for nm,idc in TARGET.items():
    P(f'\n■■ {nm}  (证号 {idc})')
    rs=[r for r in recs if g(r,'姓名')==nm]
    if idc:
        rs_id=[r for r in rs if I(r)==idc]
        P(f'   — 按姓名共 {len(rs)} 条；其中证号匹配 {len(rs_id)} 条')
        rs=rs_id or rs
    ph=collections.Counter(g(r,'手机号码') for r in rs if g(r,'手机号码'))
    for p,c in ph.most_common():
        # 该号全库登记在谁名下
        own=collections.Counter(g(r,'姓名') for r in recs if g(r,'手机号码')==p and g(r,'姓名'))
        codes=collections.Counter(g(r,'信用代码') for r in recs if g(r,'手机号码')==p and g(r,'信用代码'))
        flag=''
        if len(own)>=10: flag='【社用/代办号】'
        elif len(own)>=3: flag='【多人共用】'
        P(f'   {p} x{c} {flag}')
        P(f'        全库持号人({len(own)}): {dict(own.most_common(6))}')
        P(f'        覆盖主体({len(codes)}): {dict(codes.most_common(4))}')

P('\n'+'='*100); P('【号码反查】这些关键号码，到底谁在用'); P('='*100)
for p in ['13860605086','13960726311','13385916263','13506988658','13960709788',
          '13799327377','15880006526','13960920106','13600806136','13645030361',
          '13205913500','13960939817','13462940214','13665027733','15806071358',
          '15080049147','13960766117','13960907051','15205005970']:
    own=collections.Counter(g(r,'姓名') for r in recs if g(r,'手机号码')==p and g(r,'姓名'))
    codes=collections.Counter(g(r,'信用代码') for r in recs if g(r,'手机号码')==p and g(r,'信用代码'))
    n=len(own)
    P(f'\n  {p}: 持号人{n}个 记录{sum(own.values())}条 主体{len(codes)}个')
    if n: P(f'      {dict(own.most_common(10))}')
    if not n: P('      ✗ 原始记录中查无此号')

open(os.path.join(OUT,'phones.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
