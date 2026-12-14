# -*- coding: utf-8 -*-
import json, os, collections, re
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
out = []
for fn in ('records.json', 'records2.json'):
    p = os.path.join(ROOT, '_audit', fn)
    if not os.path.exists(p): continue
    d = json.load(open(p, encoding='utf-8'))
    out.append(fn + ' N=' + str(len(d)))
    out.append('KEYS: ' + ', '.join(d[0].keys()))
    # 打印一条完整记录看字段
    r = d[0]
    out.append('SAMPLE: ' + json.dumps(r, ensure_ascii=False)[:600])
open(os.path.join(ROOT, '_audit', 'dbg.txt'), 'w', encoding='utf-8').write('\n'.join(out))
print('ok')
