# -*- coding: utf-8 -*-
"""日溪社 4 个 D 级人物的证号本属他人，不应占 idcard 字段（否则统计/校验会把两人当同一号主）。
改为 idcardSeen（记录中出现的号）＋ idcardNote 说明，idcard 留空。"""
import re
JS = r'C:\Users\21305\Desktop\X\LMQX\架构\关系数据.js'
src = open(JS, encoding='utf-8').read()

PAIRS = [
 ('p_lan_zhongqin', '曹仰才'),
 ('p_he_mudi', '肖尚政'),
 ('p_he_feifeng', '方兴淦'),
 ('p_lei_qilian_1952', '肖运科'),
]
n = 0
for pid, owner in PAIRS:
    pat = re.compile(r"person\('" + re.escape(pid) + r"',[^\n]*?\{ idcard: '(\\d{17}[\\dX])', idcardNote: '")
    m = pat.search(src)
    if not m:
        print('MISS', pid); continue
    idc = m.group(1)
    src = src[:m.start()] + m.group(0).replace(
        f"idcard: '{idc}', idcardNote: '",
        f"idcardSeen: '{idc}', idcardNote: '记录中该号为{owner}（D级串号，非本人）；"
    ) + src[m.end():]
    n += 1
open(JS, 'w', encoding='utf-8').write(src)
print('moved', n)
