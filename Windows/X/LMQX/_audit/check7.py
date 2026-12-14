# -*- coding: utf-8 -*-
"""对 10 组同号异名做"真身判定"：看每个姓名是否有独立自洽档案（地址/手机/公司/家族）。"""
import os, json, collections, io
ROOT = r'C:\Users\21305\Desktop\X\LMQX'
recs = json.load(open(os.path.join(ROOT,'_audit','records.json'), encoding='utf-8'))
buf = io.StringIO()
def P(*a): print(*a, file=buf)

GROUPS = [
 ('350111196209240438', ['何木俤','肖尚政']),
 ('350111196410150530', ['蓝廷荣','肖运金']),
 ('350111196610060433', ['兰忠钦','曹仰才']),
 ('350111196412240396', ['刘昌海','黄缄俤']),
 ('350111197606290396', ['何飞凤','方兴淦']),
 ('350111198507046931', ['高正棋','肖历丁']),
 ('35011119941023691X', ['蓝水珠','崔守平']),
 ('350111195201170418', ['雷其莲','肖运科']),
 ('350111198109146929', ['赖作木','周美燕']),
 ('35011119701015043X', ['黄邦贤','陈康']),
]
W=[7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]; C='10X98765432'
def info(idn):
    s=sum(int(idn[i])*W[i] for i in range(17))
    return f'出生{idn[6:10]}-{idn[10:12]}-{idn[12:14]} 性别={"男" if int(idn[16])%2 else "女"} 校验{C[s%11]}'

for idn, names in GROUPS:
    P(f'\n########## {idn}  {info(idn)} ##########')
    # 该号全部记录按姓名分组
    for nm in names:
        rows=[r for r in recs if (r.get('姓名') or '').strip()==nm]
        P(f'\n--- 姓名 {nm}：全库 {len(rows)} 条记录 ---')
        own_ids=collections.Counter((r.get('身份证号码') or '\\N') for r in rows)
        P(f'    出现的身份证: {dict(own_ids)}')
        # 独立证据：非该号、且有地址/手机/公司的记录
        for r in rows:
            rid=(r.get('身份证号码') or '').strip().upper()
            if rid != idn and rid not in ('\\N',''):
                P(f'    [独立号] ID={rid} 地址={r.get("地址")} 手机={r.get("手机号码")} 代码={r.get("信用代码")} 角色={r.get("公司角色")} 比例={r.get("投资比例")} @{r.get("_path")}#{r.get("_no")}')
        # 该号下的自洽线索
        for r in rows:
            rid=(r.get('身份证号码') or '').strip().upper()
            if rid == idn:
                P(f'    [同号] 地址={r.get("地址")} 手机={r.get("手机号码")} 代码={r.get("信用代码")} 角色={r.get("公司角色")} 比例={r.get("投资比例")} @{r.get("_path")}#{r.get("_no")}')

open(os.path.join(ROOT,'_audit','check7.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok')
