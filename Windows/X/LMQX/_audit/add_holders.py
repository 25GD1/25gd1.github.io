# -*- coding: utf-8 -*-
"""把记录中确实存在、但图谱未建模的股东补进去（北峰社34人 / 湾仔社3人 / 梓山社1人 / 东元社1人）。"""
import os, re, json
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
src = open(JS, encoding='utf-8').read()

# 记录侧真实数据（来自 missing_holders.txt，已核）
NEW = [
 # (name, idcard, addr, pct, coopid, cluster, role_extra)
 ('蓝冬枝','350111195509046915','篮厝里2号','1','c_beifeng','beifeng',''),
 ('蓝廷增','350111197202210476','篮厝里11号','1','c_beifeng','beifeng',''),
 ('蓝廷木','350111197211290535','篮厝里5号','1','c_beifeng','beifeng',''),
 ('蓝廷全','350111197103250552','坂中3号','1','c_beifeng','beifeng',''),
 ('蓝伙水','35011119760327063X','篮厝里2号','1','c_beifeng','beifeng',''),
 ('蓝朝章','350111196202160355','坂中3号','1','c_beifeng','beifeng',''),
 ('高财金','350111195310060445','高厝里5号','1','c_beifeng','beifeng',''),
 ('高正生','350111195707140494','高厝里6号','1','c_beifeng','beifeng',''),
 ('何依泉','350111195707050536','何厝里6号','1','c_beifeng','beifeng',''),
 ('何新源','350111195807220432','何厝里11号','1','c_beifeng','beifeng',''),
 ('何新龙','350111196410300359','何厝里11号','1','c_beifeng','beifeng',''),
 ('伍登椿','35011119771226057X','石牌6号','1','c_beifeng','beifeng',''),
 ('伍小维','350111198005026527','石牌5号','1','c_beifeng','beifeng',''),
 ('伍高官','350111195408260533','石牌5号','1','c_beifeng','beifeng',''),
 ('伍仕英','350111196309300522','石牌52号','1','c_beifeng','beifeng',''),
 ('吴向金','350111195607280414','坂中3号','1','c_beifeng','beifeng',''),
 ('吴起凤','350111196305250476','石牌48号','1','c_beifeng','beifeng',''),
 ('吴财春','350111197510250656','石牌12号','1','c_beifeng','beifeng',''),
 ('苏森林','350111198307276513','石牌4号','1','c_beifeng','beifeng',''),
 ('苏依榕','350111195708240438','石牌4号','1','c_beifeng','beifeng',''),
 ('苏洛','350111197708206511','石牌54号','1','c_beifeng','beifeng',''),
 ('苏爱钰','350111195510110486','石牌20号','1','c_beifeng','beifeng',''),
 ('谢家魁','350111194308140433','溪下26号','1','c_beifeng','beifeng',''),
 ('谢国卓','350111195504210413','溪下8号','1','c_beifeng','beifeng',''),
 ('谢国掏','350111196708030638','溪下26号','1','c_beifeng','beifeng',''),
 ('刘铿俤','350111195412016920','何厝里5号','1','c_beifeng','beifeng',''),
 ('刘兴都','350111194907190459','坂中12号','1','c_beifeng','beifeng',''),
 ('刘燕月','350111197701130403','石牌6号','1','c_beifeng','beifeng',''),
 ('李发灿','350111195808160339','上仑4号','1','c_beifeng','beifeng',''),
 ('张兴金','350111195804110393','上仑4号','1','c_beifeng','beifeng',''),
 ('陈文杰','350111198210126738','上仑17号','1','c_beifeng','beifeng',''),
 ('王孝斌','350111197210030475','高厝里4号','1','c_beifeng','beifeng',''),
 ('肖政坚','350111198906046912','梓山村下村38号','10','c_zishan','huang',''),
 ('刘忠文','350111195112010519','何厝里5号','40','c_wanzi','other','湾仔社'),
 ('何冬香','350111195903060424','何厝里6号','15','c_wanzi','other','湾仔社'),
]

def slug(n): return 'p_' + str(abs(hash(n)) % 10**8)

lines = []
for name, idc, addr, pct, cid, cl, extra in NEW:
    pid = slug(name + idc)
    lines.append(("node", f"    person('{pid}', '{name}', '{cl}', {{ idcard: '{idc}', addr: '{addr}', role: '{extra}社股东 {pct}%' if extra else '（c_beifeng）{pct}%', basis: 'A｜证号与该比例同记录', }} , 12),"))
    lines.append(("edge", f"    E('{pid}', '{cid}', '{pct}%', 'coop'),"))

nodes_add = [t for k, t in lines if k == 'node']
edges_add = [t for k, t in lines if k == 'edge']

# 插入节点：在 nodes 数组结束前
i = src.index('  const edges = [')
j = src.rindex('  ];', 0, i)
src = src[:j] + '\n'.join(nodes_add).replace(" } , 12),", " }, 12),") + '\n' + src[j:]

# 插入边：在 edges 数组结束前
k = src.rindex('  ];')
src = src[:k] + '\n'.join(edges_add) + '\n' + src[k:]

open(JS, 'w', encoding='utf-8').write(src)
print('nodes', len(nodes_add), 'edges', len(edges_add))
