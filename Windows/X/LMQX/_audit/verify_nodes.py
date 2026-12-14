# -*- coding: utf-8 -*-
"""逐节点核验 架构\\关系数据.js 里每个人的 idcard / phone 是否与原始记录一致。"""
import os, re, json, collections, io
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
recs=json.load(open(os.path.join(ROOT,'_audit','records.json'),encoding='utf-8'))
js=open(os.path.join(ROOT,'架构','关系数据.js'),encoding='utf-8').read()
buf=io.StringIO()
def P(*a): print(*a,file=buf)

# 抓 person(...) 行
pat=re.compile(r"person\('([^']+)',\s*'([^']*)',\s*'([^']+)',\s*\{(.*?)\},\s*(\d+)\)", re.S)
nodes=[]
for m in pat.finditer(js):
    body=m.group(4)
    d={}
    for mm in re.finditer(r"(\w+):\s*'([^']*)'", body):
        d[mm.group(1)]=mm.group(2)
    nodes.append((m.group(1), m.group(2), m.group(3), d))
P(f'解析 person 节点 {len(nodes)} 个')

# 姓名 -> 原始记录索引
byname=collections.defaultdict(list)
byid=collections.defaultdict(list)
byphone=collections.defaultdict(list)
for r in recs:
    byname[(r.get('姓名') or '').strip()].append(r)
    i=(r.get('身份证号码') or '').strip().upper()
    if i and i!='\\N': byid[i].append(r)
    p=(r.get('手机号码') or '').strip()
    if p: byphone[p].append(r)

def base(nm):
    return re.sub(r'[（(][^）)]*[）)]$','',nm).strip()

W=[7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]; C='10X98765432'
def chk(i):
    if not re.fullmatch(r'\d{17}[\dXx]', i): return 'FORMAT'
    s=sum(int(i[k])*W[k] for k in range(17))
    return 'OK' if C[s%11]==i[17].upper() else f'BAD(应为{C[s%11]})'

P('\n###### A. 身份证 = 该姓名的号？ ######')
for pid,label,cl,meta in nodes:
    idc=meta.get('idcard')
    if not idc: continue
    nm=base(label)
    holders=collections.Counter((r.get('姓名') or '').strip() for r in byid.get(idc.upper(),[]))
    if nm in holders: st='✔ 本人'
    elif holders: st=f'✘ 实际持号人={dict(holders)}'
    else: st='✘ 原始记录中无此号'
    flag='' if st.startswith('✔') and chk(idc)=='OK' else '  <<<<'
    P(f'  {label:<14} {idc} [{chk(idc)}] {st}{flag}')

P('\n###### B. 手机 = 该姓名的号？ ######')
for pid,label,cl,meta in nodes:
    ph=meta.get('phone')
    if not ph: continue
    nm=base(label)
    for p in re.findall(r'1[3-9]\d{9}', ph):
        holders=collections.Counter((r.get('姓名') or '').strip() for r in byphone.get(p,[]))
        ok = nm in holders
        mark = '✔' if ok else ('✘' if holders else '∅')
        P(f'  {mark} {label:<14} {p}  实际持号人({len(holders)})={dict(list(holders.items())[:8])}')

P('\n###### C. 节点里出现但原始记录没有的姓名 ######')
allnames=set(k for k in byname if k)
for pid,label,cl,meta in nodes:
    nm=base(label)
    if nm and nm not in allnames:
        P(f'  {label}  (id={pid})')

open(os.path.join(ROOT,'_audit','verify_nodes.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
