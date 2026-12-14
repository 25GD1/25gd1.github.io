# -*- coding: utf-8 -*-
"""把脚本生成的哈希 ID 换成与既有风格一致的拼音 ID。"""
import re
JS = r'C:\Users\21305\Desktop\X\LMQX\架构\关系数据.js'
src = open(JS, encoding='utf-8').read()

MAP = {
 '蓝冬枝':'lan_dongzhi', '蓝廷增':'lan_tingzeng', '蓝廷木':'lan_tingmu', '蓝廷全':'lan_tingquan',
 '蓝伙水':'lan_huoshui', '蓝朝章':'lan_chaozhang', '高财金':'gao_caijin', '高正生':'gao_zhengsheng',
 '何依泉':'he_yiquan', '何新源':'he_xinyuan', '何新龙':'he_xinlong', '伍登椿':'wu_dengchun',
 '伍小维':'wu_xiaowei', '伍高官':'wu_gaoguan', '伍仕英':'wu_shiying', '吴向金':'wu_xiangjin',
 '吴起凤':'wu_qifeng', '吴财春':'wu_caichun', '苏森林':'su_senlin', '苏依榕':'su_yirong',
 '苏洛':'su_luo', '苏爱钰':'su_aiyu', '谢家魁':'xie_jiakui', '谢国卓':'xie_guozhuo',
 '谢国掏':'xie_guotao', '刘铿俤':'liu_kengdi', '刘兴都':'liu_xingdu', '刘燕月':'liu_yanyue',
 '李发灿':'li_facan', '张兴金':'zhang_xingjin', '陈文杰':'chen_wenjie', '王孝斌':'wang_xiaobin',
 '肖政坚':'xiao_zhengjian', '刘忠文':'liu_zhongwen', '何冬香':'he_dongxiang',
}
renamed = []
for name, slug in MAP.items():
    m = re.search(r"person\('(p_[0-9a-f]{8}_[0-9A-Za-z]{4})',\s*'" + re.escape(name) + r"'", src)
    if not m:
        print('MISS', name); continue
    old = m.group(1)
    new = 'p_' + slug
    if new == old: continue
    src = src.replace("'" + old + "'", "'" + new + "'")
    renamed.append((name, old, new))

open(JS, 'w', encoding='utf-8').write(src)
print('renamed', len(renamed))
for r in renamed: print('  ', r[0], r[1], '->', r[2])
