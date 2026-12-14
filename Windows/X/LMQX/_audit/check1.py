# -*- coding: utf-8 -*-
"""LMQX 数据冲突检测：校验位 / 同号异名 / 同名异号 / 比例 / 手机号 / 性别。"""
import os, re, json, collections, io

ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT, '_audit', 'records.json'), encoding='utf-8'))

out = io.StringIO()
def P(*a):
    print(*a, file=out)

# ---------- 1. 身份证校验位 ----------
W = [7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]
C = '10X98765432'
def id_check(idn):
    idn = (idn or '').strip().upper()
    if not re.fullmatch(r'\d{17}[\dX]', idn):
        return None, '格式不符(非18位/含非法字符)'
    s = sum(int(idn[i]) * W[i] for i in range(17))
    exp = C[s % 11]
    if exp != idn[17]:
        return False, f'校验位应为 {exp}，实为 {idn[17]}'
    # 出生日期合法性
    y, m, d = idn[6:10], idn[10:12], idn[12:14]
    try:
        import datetime
        datetime.date(int(y), int(m), int(d))
    except Exception:
        return False, f'出生日期非法 {y}-{m}-{d}'
    if int(y) < 1900 or int(y) > 2026:
        return False, f'出生年份异常 {y}'
    return True, ''

bad_ids = collections.defaultdict(list)
for r in recs:
    idn = r.get('身份证号码') or r.get('身份证号')
    if not idn:
        continue
    ok, why = id_check(idn)
    if ok is False:
        bad_ids[idn].append((r.get('_path'), r.get('_no'), r.get('姓名'), why))

P('=== 1. 身份证校验失败 ===')
for idn, items in sorted(bad_ids.items(), key=lambda x: -len(x[1])):
    names = sorted({i[2] for i in items if i[2]})
    P(f'{idn}  次数={len(items)}  姓名={names}  原因={items[0][3]}')
    for i in items[:4]:
        P(f'    {i[0]} #{i[1]} {i[2]}')
P(f'合计异常号 {len(bad_ids)} 个，记录 {sum(len(v) for v in bad_ids.values())} 条')

data = out.getvalue()
open(os.path.join(ROOT, '_audit', 'check1.txt'), 'w', encoding='utf-8').write(data)
print(data)
