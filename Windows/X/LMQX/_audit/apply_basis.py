# -*- coding: utf-8 -*-
"""按 basis_need.json 的真实统计，向 js 的 person(...) 批量插入 basis 字段。已存在 basis 的跳过。"""
import os, re, json
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
JS=os.path.join(ROOT,'架构','关系数据.js')
data=json.load(open(os.path.join(ROOT,'_audit','basis_need.json'),encoding='utf-8'))

def grade(v):
    n=v['n']; nc=len(v['codes'])
    if n==0: return 'C', '原始查询库无本人记录，仅凭档案/口述存在'
    if not v['idcard']:
        return ('C', f'{n}条记录均无身份证，仅姓名+场景，不能作为本人事实') if nc==0 else \
               (('B', f'{n}条/跨{nc}主体，未带证号，靠全名+场景锚定') if n>=5 else ('C', f'{n}条无证号，证据不足'))
    if nc>=2: return 'A', f'证号在{nc}个主体、{n}条记录中持续与同一姓名一致'
    if n>=10: return 'A', f'{n}条记录仍为同一主体同一证号，无冲突'
    if n>=4: return 'A', f'{n}条证号一致，仅单一主体'
    return 'A*', f'仅{n}条、单主体，证号单点印证'

out=[]
for pid,v in data.items():
    g,why=grade(v)
    txt=f"{g}｜{why}"
    out.append((pid,txt))

# 逐条精确替换
src=open(JS,encoding='utf-8').read()
pat=re.compile(r"(person\('([^']+)',\s*'[^']*',\s*'[^']*',\s*\{)")
cnt=0
def repl(m):
    global cnt
    head,pid=m.group(1),m.group(2)
    if pid not in dict(out): return m.group(0)
    # 已带 basis 的跳过
    tail=src[m.end():m.end()+1200]
    close=tail.find('}')
    if close>=0 and 'basis:' in tail[:close]: return m.group(0)
    cnt+=1
    return head+f" basis: '{dict(out)[pid]}',"
new=pat.sub(repl,src)
open(JS,'w',encoding='utf-8').write(new)
print('inserted',cnt)
