# -*- coding: utf-8 -*-
"""zyh：把 phone 字段里的中文括注移到 note，phone 只留纯号码。"""
import os, re
JS = r'C:\Users\21305\Desktop\X\zyh\架构\关系数据.js'
src = open(JS, encoding='utf-8').read()

# 匹配 phone: '...'，逐个处理含全角括号的
def fix(m):
    val = m.group(1)
    if '（' not in val:
        return m.group(0)
    parts = re.split(r'[；;]', val)
    nums, notes = [], []
    for p in parts:
        p = p.strip()
        mm = re.match(r'^(\d{11})\s*（([^）]*)）\s*$', p)
        if mm:
            nums.append(mm.group(1)); notes.append(mm.group(1) + mm.group(2))
        elif re.match(r'^\d{11}$', p):
            nums.append(p)
        elif p:
            notes.append(p)
    if not nums:
        return m.group(0)
    return "phone: '" + ' / '.join(nums) + "', phoneNote: '" + '；'.join(notes) + "'"

new, n = re.subn(r"phone: '([^']*)'", fix, src)
open(JS, 'w', encoding='utf-8').write(new)
print('phone fields rewritten:', n)
print('phoneNote added:', new.count('phoneNote:'))
