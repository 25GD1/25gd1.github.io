# -*- coding: utf-8 -*-
"""修复数组元素尾部缺逗号导致的语法错误。"""
import re
JS = r'C:\Users\21305\Desktop\X\LMQX\架构\关系数据.js'
lines = open(JS, encoding='utf-8').read().split('\n')
out, fixed = [], 0
CALL = r"^(E\(|person\(|coop\(|company\(|addr\(|phone\(|org\(|unknown\(|hh\()"
for i, ln in enumerate(lines):
    s = ln.rstrip()
    nxt = lines[i + 1].strip() if i + 1 < len(lines) else ''
    if re.search(r"\)$", s) and not s.endswith(',') and re.match(CALL, nxt):
        out.append(s + ',')
        fixed += 1
    else:
        out.append(ln)
open(JS, 'w', encoding='utf-8').write('\n'.join(out))
print('fixed', fixed)
