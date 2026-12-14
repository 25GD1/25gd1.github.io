# -*- coding: utf-8 -*-
import os, json, io, collections
ROOT=r"C:\Users\21305\Desktop\X\LMQX"
recs=json.load(open(os.path.join(ROOT,"_audit","records.json"),encoding="utf-8"))
buf=io.StringIO()
def P(*a): print(*a,file=buf)
TARGETS=["610112197004097643","362127197312236516","512224196003003233","320111195411060399"]
for t in TARGETS:
    P(f"===== {t} =====")
    for r in recs:
        if (r.get("身份证号码") or "").strip().upper()==t:
            P(f'  {r.get("_path")} #{r.get("_no")} 姓名={r.get("姓名")} 地址={r.get("地址")} 手机={r.get("手机号码")} 信用代码={r.get("信用代码")} 比例={r.get("投资比例")}')
    P("")
# 赖作玉所有记录
P("===== 姓名=赖作玉 全部 =====")
for r in recs:
    if (r.get("姓名") or "").strip()=="赖作玉":
        P(f'  {r.get("_path")} #{r.get("_no")} ID={r.get("身份证号码")} 地址={r.get("地址")} 手机={r.get("手机号码")} 代码={r.get("信用代码")} 比例={r.get("投资比例")} 角色={r.get("公司角色")}')
open(os.path.join(ROOT,"_audit","check5.txt"),"w",encoding="utf-8").write(buf.getvalue())
print("ok")
