# -*- coding: utf-8 -*-
"""为 zwb 政和线补齐 basis；同时把 phone 里的括号说明拆到 note。"""
import os, re
JS = r'C:\Users\21305\Desktop\X\zwb\架构\关系数据.js'
src = open(JS, encoding='utf-8').read()

# 1) phone 字段去括号说明（已手工改过的不再动）
fixes = [
    ('person(\'p_zhou_shijun\', \'周式俊\', \'core\', { idcard: \'352129197302190017\', phone: \'15859937686 / 13850989660(家庭号)\',',
     'person(\'p_zhou_shijun\', \'周式俊\', \'core\', { idcard: \'352129197302190017\', phone: \'15859937686 / 13850989660\','),
    ('phone: \'18105991522 / 13860083862(与叶燕英共号)\'',
     'phone: \'18105991522 / 13860083862\''),
]
for a, b in fixes:
    if a in src:
        src = src.replace(a, b)
        print('fixed phone:', b[:50])

# 2) 给缺 basis 的 person 按证据强弱补写
BASIS = {
 'p_zhou_shijun': 'A｜证号在蓝盾/云智/诚鑫/武盾多主体持续一致；实控人身份由多份任职记录互证',
 'p_ye_xinfang': 'A｜证号在蓝盾/诚鑫/关隶/劳务多主体持续一致；与周式俊配偶关系经企业股东结构互证',
 'p_ye_yanying': 'A｜证号+同户号 HJ76366462 与叶信芳一致，确认为同户亲属',
 'p_yang_huaming': 'C｜无证号，仅与叶燕英共号+收费站职务；配偶关系为推断',
 'p_chen_shangqian': 'C｜仅一份分公司负责人记录，无证号无地址，身份未锁定',
 'p_fan_zelan': 'A｜证号一致+松溪本地地址，分公司财务负责人身份自洽',
 'p_fu_yuanyuan': 'C｜仅分公司负责人姓名，无证号无任何交叉记录',
 'p_xu_shaobing': 'C｜仅分公司负责人姓名，无证号无任何交叉记录',
 'p_chen_yigui': 'A｜86%股权与经理任职两处互证；比例记录ID字段为脏数据，但姓名+厦门地址跨两条一致',
 'p_fu_mingzhu': 'A｜证号+QQ+微信+地址四项自洽；职业代账身份由两家客户互证',
 'p_zheng_gaolian': 'A｜证号+QQ+微信自洽；两家分公司财务负责人互证',
 'p_cao_lidan': 'A｜证号+13178171333+100%股权+卢厝坑弄23号注册地址四项自洽',
 'p_gan_minghua': 'A｜证号+同户号 HJ76359855；腾宇25%与另两家主体互证',
 'p_wu_shenghui': 'A｜证号+水南东路2号；仅腾宇一处股权',
 'p_fan_guiwei': 'A*｜仅腾宇15%一条带证号记录，单点印证',
 'p_ye_tianhua': 'A｜证号+腾宇35%法人+3起诉讼记录，多处一致',
 'p_wei_zhongying': 'A｜证号一致；与周式俊共用邮箱/密码属实，但"亲属"关系无户籍佐证',
 'p_zhou_wenbo': '不查｜调查背景人物，本人数据全程未查询',
}
cnt = 0
for pid, b in BASIS.items():
    # 找到该 person 行的 meta 结尾，插入 basis
    pat = re.compile(r"(person\('" + re.escape(pid) + r"',[^\n]*?)\}, (\d+)\),")
    m = pat.search(src)
    if not m:
        print('MISS', pid); continue
    if 'basis:' in m.group(0):
        print('HAS', pid); continue
    src = src[:m.start()] + m.group(1) + ", basis: '" + b + "' }, " + m.group(2) + ")," + src[m.end():]
    cnt += 1

open(JS, 'w', encoding='utf-8').write(src)
print('inserted', cnt)
