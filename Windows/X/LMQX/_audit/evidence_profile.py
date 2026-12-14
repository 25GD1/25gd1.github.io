# -*- coding: utf-8 -*-
"""每个 person 节点的证据画像：证号配对、同名/异名、关联人员、地址、主体数、手机号配对。"""
import json, os, re, collections, subprocess
ROOT = r'C:/Users/21305/Desktop/X/LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
recs = []
for fn in ('records.json', 'records2.json'):
    p = os.path.join(ROOT, '_audit', fn)
    if os.path.exists(p): recs += json.load(open(p, encoding='utf-8'))

def nm(r, k): return (r.get(k) or '').strip()
by_id = collections.defaultdict(list)      # id -> [(name, code)]
by_name = collections.defaultdict(list)    # name -> [(id, code)]
by_phone = collections.defaultdict(list)   # phone -> [name]
assoc = collections.defaultdict(list)      # 关联人员 name -> [(id, addr)]
for r in recs:
    idc = nm(r, '身份证号码').upper(); name = nm(r, '姓名'); code = nm(r, '信用代码')
    ph = nm(r, '手机号码')
    if re.fullmatch(r'\d{17}[\dX]|\d{15}', idc) and name:
        by_id[idc].append((name, code))
        by_name[name].append((idc, code))
    if ph and name: by_phone[ph].append(name)
    a = nm(r, '关联人员')
    if a:
        f = [x.strip() for x in a.split(',')]
        if len(f) >= 4:
            for i, x in enumerate(f):
                if re.fullmatch(r'\d{15,17}[\dX]?', x) and i + 1 < len(f):
                    assoc[f[i+1]].append((x, f[0]))

node = subprocess.run(['node', '-e', r"""
const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');
const D=new Function('window',s+';return window.GRAPH_DATA;')({});
console.log(JSON.stringify(D.nodes.filter(n=>n.type==='person').map(n=>({id:n.id,label:n.label,meta:n.meta||{}}))));
""", JS], capture_output=True, text=True, encoding='utf-8')
nodes = json.loads(node.stdout)
base = lambda l: re.split(r'[(（]', l)[0].strip()

lines = []
for n in nodes:
    m = n['meta']; lab = n['label']; b = base(lab)
    idc = (m.get('idcard') or '').strip().upper()
    seen = (m.get('idcardSeen') or '').strip().upper()
    ph = (m.get('phone') or '').strip()
    phs = re.findall(r'\d{11}', ph)
    rec = []
    if idc:
        same = [x for x in by_id.get(idc, []) if base(x[0]) == b]
        other = collections.Counter(x[0] for x in by_id.get(idc, []) if base(x[0]) != b)
        subs = len({x[1] for x in same if x[1]})
        rec.append(f'证号同姓名{len(same)}条/主体{subs}')
        if other: rec.append('异名[' + ','.join(f'{k}{v}' for k, v in other.most_common(3)) + ']')
        elif not same: rec.append('证号配对0!')
    else:
        rec.append('无idcard')
    if seen:
        same_s = [x for x in by_id.get(seen, []) if base(x[0]) == b]
        other_s = collections.Counter(x[0] for x in by_id.get(seen, []) if base(x[0]) != b)
        rec.append(f'idcardSeen同姓名{len(same_s)}/异名[{",".join(f"{k}{v}" for k,v in other_s.most_common(2))}]')
    n_name = by_name.get(lab) or by_name.get(b) or []
    if n_name:
        cnt = collections.Counter(x[0] for x in n_name if x[0].startswith(('',)))
        rec.append(f'同名记录{len(n_name)}条(证号{len(set(x[0] for x in n_name))}个)')
    if b in assoc: rec.append(f'关联人员{len(assoc[b])}条')
    for p in phs:
        owners = [x for x in by_phone.get(p, []) if base(x) == b]
        rec.append(f'手机{p}同人名{len(owners)}条')
    lines.append(f'{lab}\t{"; ".join(rec)}\t| basis={(m.get("basis") or "-")[:40]}')
open(os.path.join(ROOT, '_audit', 'evidence_profile.txt'), 'w', encoding='utf-8').write('\n'.join(lines))
print('\n'.join(lines[:200]))
