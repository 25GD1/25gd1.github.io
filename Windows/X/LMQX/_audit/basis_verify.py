# -*- coding: utf-8 -*-
"""逐节点核对：图内 person 的 basis 声称的「N条」是否与原始记录相符；证号校验位是否合法。"""
import json, os, re, collections, subprocess
ROOT = r'C:/Users/21305/Desktop/X/LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
recs = []
for fn in ('records.json', 'records2.json'):
    p = os.path.join(ROOT, '_audit', fn)
    if os.path.exists(p): recs += json.load(open(p, encoding='utf-8'))

W = [7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]
CHK = '10X98765432'
def ok_id(idc):
    idc = idc.upper()
    if not re.fullmatch(r'\d{17}[\dX]', idc): return False, '格式'
    s = sum(int(c)*w for c, w in zip(idc[:17], W)) % 11
    return CHK[s] == idc[17], ('校验位应为' + CHK[s] if CHK[s] != idc[17] else '')

# 记录侧索引：证号 -> [(姓名, 主体, 路径, 序号)]
idx = collections.defaultdict(list)
for r in recs:
    idc = (r.get('身份证号码') or '').strip().upper()
    nm = (r.get('姓名') or '').strip()
    if not re.fullmatch(r'\d{17}[\dX]', idc): continue
    idx[idc].append((nm, (r.get('信用代码') or '').strip(), r.get('_path'), r.get('_no')))

node = subprocess.run(['node', '-e', r"""
const fs=require('fs');const s=fs.readFileSync(process.argv[1],'utf8');
const D=new Function('window',s+';return window.GRAPH_DATA;')({});
console.log(JSON.stringify(D.nodes.filter(n=>n.type==='person').map(n=>({id:n.id,label:n.label,meta:n.meta||{}}))));
""", JS], capture_output=True, text=True, encoding='utf-8')
nodes = json.loads(node.stdout)
def base(l): return re.split(r'[(（]', l)[0].strip()

rows = []; bad_id = []
for n in nodes:
    m = n['meta']; idc = (m.get('idcard') or '').strip().upper()
    basis = m.get('basis') or ''
    claim = re.search(r'(\d+)\s*条', basis)
    claim_n = int(claim.group(1)) if claim else None
    subs = collections.Counter()
    names = collections.Counter()
    n_match = 0
    if re.fullmatch(r'\d{17}[\dX]', idc):
        okchk, why = ok_id(idc)
        if not okchk: bad_id.append((n['label'], idc, why))
        for nm, code, path, no in idx.get(idc, []):
            names[nm] += 1
            if nm and base(nm) == base(n['label']):
                n_match += 1
                if code: subs[code] += 1
    if claim_n is not None and n_match < claim_n and idc:
        rows.append((n['label'], idc, claim_n, n_match, len(subs), dict(names.most_common(3))))

out = []
out.append('== basis 声称条数 > 实际同证号同姓名记录数 ==')
for lab, idc, c, a, ns, nm in rows:
    out.append(f'{lab}\t{idc}\t声称{c}条\t实际{a}条\t主体{ns}\t{nm}')
if not rows: out.append('（无）')
out.append('\n== 校验位不合法 ==')
for lab, idc, why in bad_id:
    out.append(f'{lab}\t{idc}\t{why}')
if not bad_id: out.append('（无）')
txt = '\n'.join(out)
open(os.path.join(ROOT, '_audit', 'basis_verify.txt'), 'w', encoding='utf-8').write(txt)
print(txt)
