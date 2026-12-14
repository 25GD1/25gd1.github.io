# -*- coding: utf-8 -*-
import os, json, io, collections
ROOT=r"C:\Users\21305\Desktop\X\LMQX"
recs=json.load(open(os.path.join(ROOT,"_audit","records.json"),encoding="utf-8"))
buf=io.StringIO()
def P(*a): print(*a,file=buf)

def show(pred, title, limit=40):
    P(f"===== {title} =====")
    n=0
    for r in recs:
        if pred(r):
            n+=1
            if n<=limit:
                P("  " + " | ".join(f"{k}={v}" for k,v in r.items() if not k.startswith("_")))
                P(f"      @ {r.get('_path')} #{r.get('_no')}")
    P(f"  小计 {n}\n")

show(lambda r: (r.get("姓名") or "").strip() in ("林宇晨","王梦华","曾维涛","加木"), "污染姓名记录")
show(lambda r: (r.get("地址") or "") in ("132596","0","111131","\\N"), "垃圾地址")
show(lambda r: (r.get("身份证号码") or "") in ("\\N","",None) and r.get("姓名"), "无身份证记录", 25)

# 亿芊社
show(lambda r: r.get("信用代码")=="93350111MA355B0129", "亿芊社 明细")
# 半岭社
show(lambda r: r.get("信用代码")=="93350111070874205A", "半岭社 明细")
open(os.path.join(ROOT,"_audit","check6.txt"),"w",encoding="utf-8").write(buf.getvalue())
print("ok")
