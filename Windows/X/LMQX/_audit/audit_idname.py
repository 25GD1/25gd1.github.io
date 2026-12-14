# -*- coding: utf-8 -*-
"""证号↔姓名 交叉审计：图里每个人的 idcard，在原始记录中主要对应哪个姓名？"""
import json, os, re, collections, subprocess
ROOT = r'C:/Users/21305/Desktop/X/LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
recs = []
for fn in ('records.json', 'records2.json'):
    p = os.path.join(ROOT, '_audit', fn)
    if os.path.exists(p):
        recs += json.load(open(p, encoding='utf-8'))
id2name = collections.defaultdict(collections.Counter)
id2codes = collections.defaultdict(set)
for r in recs:
    idc = (r.get('身份证号码') or '').strip().upper()
    nm = (r.get('姓名') or '').strip()
    if not re.fullmatch(r'\d{17}[\dX]', idc) or not nm: continue
    id2name[idc][nm] += 1
    c = (r.get('信用代码') or '').strip()
    if c: id2codes[idc].add(c)

node = subprocess.run(['node', '-e', r"""
const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');
const D=new Function('window',s+';return window.GRAPH_DATA;')({});
const out=D.nodes.filter(n=>n.type==='person').map(n=>({id:n.id,label:n.label,meta:n.meta||{}}));
console.log(JSON.stringify(out));
""", JS], capture_output=True, text=True, encoding='utf-8')
nodes = json.loads(node.stdout)

def base(l): return re.split(r'[(（]', l)[0].strip()
bad = []
for n in nodes:
    idc = (n['meta'].get('idcard') or '').strip().upper()
    if not re.fullmatch(r'\d{17}[\dX]', idc): continue
    cnt = id2name.get(idc)
    if not cnt:
        bad.append(('无记录', n['label'], idc, '', ''))
        continue
    top, topn = cnt.most_common(1)[0]
    if base(n['label']) != top:
        names = ' / '.join(f'{k}×{v}' for k, v in cnt.most_common(4))
        bad.append(('姓名不符', n['label'], idc, names, len(id2codes.get(idc, ()))))
out = []
for kind, lab, idc, names, nc in bad:
    out.append(f'{kind}\t{lab}\t{idc}\t{names}\t主体数{nc}')
head = f'图内 person 带证号 {sum(1 for n in nodes if (n["meta"].get("idcard") or "").strip())} 人；异常 {len(bad)} 条'
open(os.path.join(ROOT, '_audit', 'idname.txt'), 'w', encoding='utf-8').write(head + '\n' + '\n'.join(out))
print(head)
print('\n'.join(out))
