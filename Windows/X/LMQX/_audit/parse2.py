# -*- coding: utf-8 -*-
"""重建全量解析：支持「字段块式(姓名：)」与「关联人员逗号式」两种格式。"""
import os, re, json, io, collections
ROOT=r'C:\Users\21305\Desktop\X\LMQX'
OUT=os.path.join(ROOT,'_audit')
buf=io.StringIO()
def P(*a): print(*a,file=buf)

FIELDS=['姓名','身份证号码','身份证号码_归属地','手机号码','地址','手机号码_运营商','手机号码_归属地',
        '信用代码','公司角色','投资比例','投资金额','民族','微信名','微信昵称','银行卡号','密码',
        '密码MD5','密保问题','密保答案','性别','出生日期','户籍编号','户籍所在地','公司名称',
        '开始日期','体检登记日期','健康证号','_关系类型','邮箱','QQ','学历','婚姻状况','备注',
        '关联企业','关联公司','任职','职务','统一社会信用代码']

records=[]
stats=collections.Counter()

def add(path, no, param, d):
    d=dict(d); d['_path']=path; d['_no']=no; d['_param']=param
    records.append(d)

for dirpath,_,files in os.walk(ROOT):
    if '_audit' in dirpath: continue
    for fn in files:
        if not fn.lower().endswith('.txt'): continue
        full=os.path.join(dirpath,fn)
        rel=os.path.relpath(full,ROOT)
        try:
            txt=open(full,encoding='utf-8',errors='replace').read()
        except Exception as e:
            P('READ FAIL',rel,e); continue
        m=re.search(r'查询参数：</b><code>([^<]*)</code>', txt)
        param=m.group(1).strip() if m else ''
        # 切记录块
        parts=re.split(r'【记录\s*(\d+)】', txt)
        # parts[0] 头部, 然后 (no, body) 循环
        n=0
        for i in range(1,len(parts)-1,2):
            no=int(parts[i]); body=parts[i+1]
            body=body.split('【记录')[0]
            n+=1
            d={}
            # 形式1：字段块
            for line in body.splitlines():
                line=line.strip()
                mm=re.match(r'^([\u4e00-\u9fa5_A-Za-z0-9（）()]{1,20})[：:]\s*(.*)$', line)
                if mm:
                    k=mm.group(1).strip(); v=mm.group(2).strip()
                    if k and v and k not in d:
                        d[k]=v
            # 形式2：关联人员
            m2=re.search(r'关联人员[：:]\s*(.+)', body)
            if m2:
                f=[x.strip() for x in m2.group(1).split(',')]
                if len(f)>=6:
                    d.setdefault('信用代码', f[0])
                    d.setdefault('姓名', f[1])
                    d.setdefault('身份证号码', f[2])
                    d.setdefault('民族', f[3])
                    d.setdefault('地址', f[4])
                    d.setdefault('手机号码', f[5])
                    # 剩余字段里找 0.xx + 金额 + 角色
                    rest=f[6:]
                    num=[x for x in rest if re.fullmatch(r'\d+(\.\d+)?', x)]
                    if len(num)>=2 and float(num[-2])<=1:
                        d.setdefault('投资比例', num[-2])
                        d.setdefault('投资金额', num[-1])
                    role=[x for x in rest if ('董事' in x or '监事' in x or '经理' in x or '自然人' in x or '人员' in x or '股东' in x or '法人' in x or '负责人' in x)]
                    if role: d.setdefault('公司角色', role[0])
                    d.setdefault('_fmt','inline')
            if '姓名' in d or '身份证号码' in d:
                add(rel, no if no else n, param, d)
                stats[rel]+=1

P(f'总记录 {len(records)}')
P('\n按文件：')
for k,v in sorted(stats.items()):
    P(f'  {v:>5}  {k}')

json.dump(records, open(os.path.join(OUT,'records2.json'),'w',encoding='utf-8'), ensure_ascii=False, indent=1)

# 姓名覆盖统计
names=collections.Counter((r.get('姓名') or '').strip() for r in records)
P(f'\n不同姓名 {len(names)} 个')
for nm in ['谢家智','伍昭润','苏祥书','陈伯仁','李燕花','黄典华','刘用丰','雷水莲','肖仕灶','雷兴穗','肖仁銮','陈文彬','谢家尖','谢家权','何勇','何春铃','伍冰峰','伍仕娟','张菊红','张冬花','何木花','张红艳']:
    P(f'  {nm}: {names.get(nm,0)}')

open(os.path.join(OUT,'parse2.txt'),'w',encoding='utf-8').write(buf.getvalue())
print('ok', len(records))
