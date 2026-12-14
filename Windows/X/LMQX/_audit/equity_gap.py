# -*- coding: utf-8 -*-
"""按原始记录列出每个主体的全部股东及比例，与 js 中已建模的边对比，输出缺口。"""
import os, json, re, collections
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
recs = []; seen = set()
for fn in ('records.json', 'records2.json'):
    p = os.path.join(ROOT, '_audit', fn)
    if os.path.exists(p):
        for r in json.load(open(p, encoding='utf-8')):
            k = (r.get('_path'), str(r.get('_no')), r.get('姓名'), r.get('信用代码'), r.get('投资比例'))
            if k in seen: continue
            seen.add(k); recs.append(r)

def g(r, k): return (r.get(k) or '').strip()

# 记录侧：信用代码 -> [(姓名, 比例float)]
byco = collections.defaultdict(list)
for r in recs:
    code = g(r, '信用代码'); pct = g(r, '投资比例')
    if not code or not pct: continue
    m = re.match(r'^([\d.]+)\s*%', pct)
    if not m: continue
    byco[code].append((g(r, '姓名'), float(m.group(1))))

# js 侧
src = open(JS, encoding='utf-8').read()
DATA = None
import subprocess
node = subprocess.run(['node', '-e', """
const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');
const D=new Function('window',s+';return window.GRAPH_DATA;')({});
const out={};
D.edges.forEach(e=>{ const m=e.label.match(/(\\d+(?:\\.\\d+)?)\\s*%/); if(!m) return;
  if(!['coop','company'].includes(e.type)) return;
  (out[e.t]=out[e.t]||[]).push([e.s,parseFloat(m[1])]); });
const nm={}; D.nodes.forEach(n=>nm[n.id]=n.label);
console.log(JSON.stringify({edges:out,names:nm}));
""", JS], capture_output=True, text=True, encoding='utf-8')
d = json.loads(node.stdout)
modeled = d['edges']; names = d['names']
# code -> node id
code2id = {}
for m in re.finditer(r"(?:coop|company)\('([^']+)',\s*'[^']*',\s*'[^']*',\s*\{[^}]*?code:\s*'([^']+)'", src):
    code2id[m.group(2)] = m.group(1)
# 有的主体只有简称没有 code（如 c_rixi 有 code）。用 label 反查
label2id = {}
for m in re.finditer(r"(?:coop|company)\('([^']+)',\s*'([^']+)'", src):
    label2id[m.group(2)] = m.group(1)

lines = []
for code, arr in sorted(byco.items(), key=lambda kv: -len(kv[1])):
    agg = collections.defaultdict(float)
    for n, v in arr: agg[n] += v
    total = sum(agg.values())
    cid = code2id.get(code)
    if not cid: continue
    mod = modeled.get(cid, [])
    modsum = sum(v for _, v in mod)
    modnames = set(n.split('(')[0] for _, n in zip([0]*len(mod), [names.get(s, s) for s, _ in mod]))
    miss = [(n, v) for n, v in agg.items() if n not in modnames]
    if abs(modsum - total) < 0.01 and not miss: continue
    lines.append('=' * 6)
    lines.append(f"{names.get(cid, cid)}  代码{code}  记录侧{len(agg)}人/合计{total:.0f}%  图内{len(mod)}项/合计{modsum:.0f}%")
    if miss:
        lines.append('  未建模: ' + ', '.join(f"{n}{v:g}%" for n, v in sorted(miss, key=lambda x: -x[1]))[:400])

open(os.path.join(ROOT, '_audit', 'equity_gap.txt'), 'w', encoding='utf-8').write('\n'.join(lines))
print('ok', len(lines))
