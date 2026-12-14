# -*- coding: utf-8 -*-
"""按原始记录列出每个主体的全部股东及比例，与 js 已建模的边对比，输出缺口。"""
import os, json, re, collections, subprocess
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
OUT = os.path.join(ROOT, '_audit')
JS = os.path.join(ROOT, '架构', '关系数据.js')

recs = []; seen = set()
for fn in ('records.json', 'records2.json'):
    p = os.path.join(OUT, fn)
    if not os.path.exists(p): continue
    for r in json.load(open(p, encoding='utf-8')):
        k = (r.get('_path'), str(r.get('_no')), r.get('姓名'), r.get('信用代码'), r.get('投资比例'))
        if k in seen: continue
        seen.add(k); recs.append(r)

def g(r, k): return (r.get(k) or '').strip()

byco = collections.defaultdict(collections.Counter)
for r in recs:
    code = g(r, '信用代码'); pct = g(r, '投资比例')
    if not code or not pct: continue
    m = re.match(r'^([\d.]+)\s*%?\s*$', pct.replace('%', '').strip()) or re.match(r'^([\d.]+)', pct)
    if not m: continue
    v = float(m.group(1))
    if v <= 1: v *= 100
    byco[code][g(r, '姓名')] += v

node = subprocess.run(['node', '-e', r"""
const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');
const D=new Function('window',s+';return window.GRAPH_DATA;')({});
const out={};D.edges.forEach(e=>{ if(!['coop','company'].includes(e.type))return;
 const m=e.label.match(/(\d+(?:\.\d+)?)\s*%/); if(!m)return;
 (out[e.t]=out[e.t]||[]).push([e.s,parseFloat(m[1]),e.label]); });
const nm={};D.nodes.forEach(n=>nm[n.id]=n.label);
console.log(JSON.stringify({edges:out,names:nm}));
""", JS], capture_output=True, text=True, encoding='utf-8')
d = json.loads(node.stdout); modeled = d['edges']; names = d['names']

code2id = {}
for m in re.finditer(r"(?:coop|company)\('([^']+)',\s*'[^']*',\s*'[^']*',\s*\{([^\n]*)", open(JS, encoding='utf-8').read()):
    mm = re.search(r"code:\s*'([^']+)'", m.group(2))
    if mm: code2id[mm.group(1)] = m.group(1)

lines = []
for code, agg in sorted(byco.items(), key=lambda kv: -len(kv[1])):
    cid = code2id.get(code)
    if not cid: continue
    total = sum(agg.values())
    mod = modeled.get(cid, [])
    modsum = sum(v for _, v, _ in mod)
    modlab = [names.get(s, s).split('(')[0] for s, _, _ in mod]
    miss = [(n, v) for n, v in agg.items() if n and n not in modlab]
    lines.append('-' * 70)
    lines.append(f"{names.get(cid, cid)}  代码{code}")
    lines.append(f"  记录侧 {len(agg)}人 合计 {total:.0f}%   图内 {len(mod)}项 合计 {modsum:.0f}%")
    if miss:
        lines.append('  未建模: ' + '; '.join(f"{n} {v:g}%" for n, v in sorted(miss, key=lambda x: -x[1])))
    extra = [(names.get(s, s), v) for s, v, _ in mod if s and names.get(s, s).split('(')[0] not in agg]
    if extra:
        lines.append('  图内有但记录无: ' + '; '.join(f"{n} {v:g}%" for n, v in extra))
open(os.path.join(OUT, 'equity_gap.txt'), 'w', encoding='utf-8').write('\n'.join(lines))
print('ok', len(lines))
