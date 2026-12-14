# -*- coding: utf-8 -*-
"""补录北峰社34名漏登股东 + 湾仔社3人 + 梓山1人 + 东元1人。
规则：已存在同名 person 节点则只加一条边；否则新建节点。"""
import os, re
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
JS = os.path.join(ROOT, '架构', '关系数据.js')
src = open(JS, encoding='utf-8').read()

NEW = [
 # name, idcard, addr, pct, target_coop_id, cluster
 ('蓝冬枝','350111195509046915','篮厝里2号',1,'c_beifeng','beifeng'),
 ('蓝廷增','350111197202210476','篮厝里11号',1,'c_beifeng','beifeng'),
 ('蓝廷木','350111197211290535','篮厝里5号',1,'c_beifeng','beifeng'),
 ('蓝廷全','350111197103250552','坂中3号',1,'c_beifeng','beifeng'),
 ('蓝伙水','35011119760327063X','篮厝里2号',1,'c_beifeng','beifeng'),
 ('蓝朝章','350111196202160355','坂中3号',1,'c_beifeng','beifeng'),
 ('高财金','350111195310060445','高厝里5号',1,'c_beifeng','beifeng'),
 ('高正生','350111195707140494','高厝里6号',1,'c_beifeng','beifeng'),
 ('何依泉','350111195707050536','何厝里6号',1,'c_beifeng','beifeng'),
 ('何新源','350111195807220432','何厝里11号',1,'c_beifeng','beifeng'),
 ('何新龙','350111196410300359','何厝里11号',1,'c_beifeng','beifeng'),
 ('伍登椿','35011119771226057X','石牌6号',1,'c_beifeng','beifeng'),
 ('伍小维','350111198005026527','石牌5号',1,'c_beifeng','beifeng'),
 ('伍高官','350111195408260533','石牌5号',1,'c_beifeng','beifeng'),
 ('伍仕英','350111196309300522','石牌52号',1,'c_beifeng','beifeng'),
 ('吴向金','350111195607280414','坂中3号',1,'c_beifeng','beifeng'),
 ('吴起凤','350111196305250476','石牌48号',1,'c_beifeng','beifeng'),
 ('吴财春','350111197510250656','石牌12号',1,'c_beifeng','beifeng'),
 ('苏森林','350111198307276513','石牌4号',1,'c_beifeng','beifeng'),
 ('苏依榕','350111195708240438','石牌4号',1,'c_beifeng','beifeng'),
 ('苏洛','350111197708206511','石牌54号',1,'c_beifeng','beifeng'),
 ('苏爱钰','350111195510110486','石牌20号',1,'c_beifeng','beifeng'),
 ('谢家魁','350111194308140433','溪下26号',1,'c_beifeng','beifeng'),
 ('谢国卓','350111195504210413','溪下8号',1,'c_beifeng','beifeng'),
 ('谢国掏','350111196708030638','溪下26号',1,'c_beifeng','beifeng'),
 ('刘铿俤','350111195412016920','何厝里5号',1,'c_beifeng','beifeng'),
 ('刘兴都','350111194907190459','坂中12号',1,'c_beifeng','beifeng'),
 ('刘燕月','350111197701130403','石牌6号',1,'c_beifeng','beifeng'),
 ('李发灿','350111195808160339','上仑4号',1,'c_beifeng','beifeng'),
 ('张兴金','350111195804110393','上仑4号',1,'c_beifeng','beifeng'),
 ('陈文杰','350111198210126738','上仑17号',1,'c_beifeng','beifeng'),
 ('王孝斌','350111197210030475','高厝里4号',1,'c_beifeng','beifeng'),
 ('李贞明','350111197510050435','上仑10号',1,'c_beifeng','other'),
 ('肖政坚','350111198906046912','梓山村下村38号',10,'c_zishan','huang'),
 ('刘忠文','350111195112010519','何厝里5号',40,'c_wanzai','banzhong7'),
 ('何冬香','350111195903060424','何厝里6号',15,'c_wanzai','banzhong7'),
 ('刘用丰','35011119481016051X','赖厝里3号',15,'c_wanzai','lai'),
 ('曹仰才','350111196610060433','店板1号',1.3636,'c_dongyuan','huang'),
]

def pid_of(name):
    m = re.search(r"person\('([^']+)',\s*'" + re.escape(name) + r"'", src)
    return m.group(1) if m else None

node_lines, edge_lines, created, linked = [], [], [], []
for name, idc, addr, pct, cid, cl in NEW:
    pid = pid_of(name)
    if pid:
        # 已存在：检查是否已有到该主体的边
        if not re.search(r"E\('" + re.escape(pid) + r"',\s*'" + re.escape(cid) + r"'", src):
            edge_lines.append(f"    E('{pid}', '{cid}', '{pct:g}%', 'coop'),")
            linked.append(name)
    else:
        pid = 'p_' + re.sub(r'[^a-z0-9]', '', name.encode('unicode_escape').decode().replace('\\u', ''))[:8] + '_' + idc[-4:]
        role = f"{'北峰社股东' if cid=='c_beifeng' else '股东'} {pct:g}%"
        node_lines.append(f"    person('{pid}', '{name}', '{cl}', {{ idcard: '{idc}', addr: '{addr}', role: '{role}', basis: 'A｜证号与该比例同记录，无冲突' }}, 11),")
        edge_lines.append(f"    E('{pid}', '{cid}', '{pct:g}%', 'coop'),")
        created.append(name)
        src = src.replace("  const edges = [", node_lines[-1] + "\n  const edges = [", 1) if False else src

# 统一插入节点与边
if node_lines:
    i = src.index('  const edges = [')
    j = src.rindex('  ];', 0, i)
    src = src[:j] + '\n'.join(node_lines) + '\n' + src[j:]
if edge_lines:
    k = src.rindex('  ];')
    src = src[:k] + '\n'.join(edge_lines) + '\n' + src[k:]

open(JS, 'w', encoding='utf-8').write(src)
print('created', len(created), created)
print('linked', len(linked), linked)
