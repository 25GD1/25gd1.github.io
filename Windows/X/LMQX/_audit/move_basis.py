# -*- coding: utf-8 -*-
"""把行首的 basis 移到该行 meta 对象末尾，保持与既有写法一致。"""
import os, re
JS=r'C:\Users\21305\Desktop\X\LMQX\架构\关系数据.js'
lines=open(JS,encoding='utf-8').read().split('\n')
n=0
for i,ln in enumerate(lines):
    m=re.search(r"\{ basis: '([^']*)',", ln)
    if not m: continue
    b=m.group(1)
    ln2=ln.replace(m.group(0), '{',1)
    # 在该行最后一个 " }," 之前插入
    idx=ln2.rfind(' },')
    if idx<0: idx=ln2.rfind(' }')
    if idx<0: continue
    body=ln2[:idx].rstrip().rstrip(',')
    lines[i]=body+f", basis: '{b}'"+ln2[idx:]
    n+=1
open(JS,'w',encoding='utf-8').write('\n'.join(lines))
print('moved',n)
