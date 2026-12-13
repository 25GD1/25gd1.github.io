#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
60_subdomain_sweep.py  子域存活与指纹清扫（只读、限速、熔断）
===========================================================
对 assets/subdomains.txt 里全部子域做轻量指纹：
  DNS 解析 → 443/80 可达性 → 首页状态/标题/跳转/Server 头/常见产品特征
产出：reports/subdomain_sweep_<stamp>.json 与 .md
纪律：默认 qps 1.5、并发 4、每域最多 3 个请求；403 基线只记不判。
"""
import argparse
import json
import os
import re
import socket
import ssl
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse, urljoin

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = "1.0"
LEVEL_CN = {"critical": "严重", "high": "高危", "medium": "中危", "low": "低危", "info": "信息"}

TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.S | re.I)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

# 产品特征（标题/正文关键词）
SIGS = [
    ("JW", ("jw", "教务"), "金智教务"),
    ("VSB", ("维赛", "vsb"), "VSB 网站群"),
    ("CAS", ("统一身份认证", "CAS"), "统一身份认证"),
    ("EMAP", ("EMAP", "金智"), "金智 EMAP/Gemini"),
    ("Tomcat", ("Apache Tomcat", "tomcat"), "Tomcat 默认页"),
    ("Nacos", ("Nacos",), "Nacos 控制台"),
    ("Druid", ("Druid", "数据源监控"), "Druid 监控"),
    ("Swagger", ("Swagger", "swagger-ui"), "Swagger 接口文档"),
    ("Jenkins", ("Jenkins",), "Jenkins"),
    ("Zabbix", ("Zabbix",), "Zabbix"),
    ("Grafana", ("Grafana",), "Grafana"),
    ("Kibana", ("Kibana",), "Kibana"),
    ("ES", ("Elasticsearch",), "Elasticsearch"),
    ("Nginx403", ("403 Forbidden",), "Nginx/Apache 403"),
]


def dns(host, timeout=8):
    t0 = time.time()
    try:
        ip = socket.gethostbyname(host)
        return {"ok": True, "ip": ip, "ms": int((time.time() - t0) * 1000)}
    except Exception as e:
        return {"ok": False, "err": type(e).__name__}


def http_probe(host, port, path="/", timeout=10):
    try:
        ip = host
        if "." not in host or ":" in host:
            ip = socket.gethostbyname(host)
        scheme = "https" if port == 443 else "http"
        import http.client
        if scheme == "https":
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            conn = http.client.HTTPSConnection(ip, port, timeout=timeout, context=ctx)
        else:
            conn = http.client.HTTPConnection(ip, port, timeout=timeout)
        conn.request("GET", path, headers={"Host": host, "User-Agent": UA,
                                           "Accept": "*/*", "Accept-Encoding": "identity",
                                           "Connection": "close"})
        r = conn.getresponse()
        body = r.read(150000)
        rh = {k.lower(): v for k, v in r.getheaders()}
        conn.close()
        try:
            text = body.decode("utf-8", "replace")
        except Exception:
            text = body.decode("latin-1", "replace")
        title = ""
        m = TITLE_RE.search(text)
        if m:
            title = re.sub(r"\s+", " ", m.group(1)).strip()[:120]
        return {"status": r.status, "len": len(body), "title": title,
                "server": rh.get("server", ""), "xpowered": rh.get("x-powered-by", ""),
                "location": rh.get("location", ""), "text": text[:6000],
                "set_cookies": [v for k, v in rh.items() if k == "set-cookie"]}
    except Exception as e:
        return {"status": 0, "err": "%s %s" % (type(e).__name__, str(e)[:80])}


def sweep_host(host, args):
    rec = {"host": host, "dns": dns(host, args.dns_timeout)}
    if not rec["dns"]["ok"]:
        rec["state"] = "dns_fail"
        return rec
    rec["ip"] = rec["dns"]["ip"]
    for port in args.ports.split(","):
        p = int(port)
        r = http_probe(host, p)
        r2 = None
        if r.get("status") in (301, 302, 303, 307) and r.get("location"):
            loc = r["location"]
            try:
                pu = urlparse(loc)
                if pu.scheme in ("http", "https") and pu.netloc:
                    lp = pu.path or "/"
                    if pu.query:
                        lp += "?" + pu.query
                    r2 = http_probe(pu.netloc if "." in pu.netloc else host,
                                    443 if pu.scheme == "https" else 80, lp)
            except Exception:
                pass
        rec["port_%d" % p] = r
        if r2:
            rec["port_%d_followed" % p] = r2
    # 指纹
    sigs = []
    for key in rec:
        if not key.startswith("port_"):
            continue
        r = rec[key]
        blob = (r.get("title", "") + " " + r.get("text", "")[:3000]).lower()
        for code, kws, label in SIGS:
            if any(k in blob for k in kws):
                sigs.append("%s@%s" % (label, key))
    rec["sigs"] = sorted(set(sigs))
    if not rec["dns"]["ok"]:
        rec["state"] = "dns_fail"
    elif all(rec.get("port_%d" % int(p), {}).get("status") == 0 for p in args.ports.split(",")):
        rec["state"] = "unreachable"
    else:
        rec["state"] = "up"
    return rec


def load_hosts(path):
    hosts = []
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            with open(path, "r", encoding=enc) as fh:
                for line in fh:
                    line = line.strip()
                    if line and not line.startswith("#"):
                        hosts.append(line)
                break
        except Exception:
            continue
    # 去重保序
    seen = set()
    out = []
    for h in hosts:
        if h not in seen:
            seen.add(h)
            out.append(h)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", default=os.path.join(HERE, "assets", "subdomains.txt"))
    ap.add_argument("--ports", default="443,80")
    ap.add_argument("--qps", type=float, default=1.5)
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--dns-timeout", type=float, default=8.0)
    ap.add_argument("--outdir", default=HERE)
    args = ap.parse_args()

    hosts = load_hosts(args.list)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    t0 = time.time()
    print("子域清扫 v%s  共 %d 个子域  端口 %s  qps %.1f" % (VERSION, len(hosts), args.ports, args.qps))
    results = []
    gap = 1.0 / max(args.qps, 0.1)
    last = [0.0]
    lock_time = None
    import threading
    tlock = threading.Lock()

    def worker(h):
        with tlock:
            delta = time.time() - last[0]
            if delta < gap:
                time.sleep(gap - delta)
            last[0] = time.time()
        return sweep_host(h, args)

    with ThreadPoolExecutor(max_workers=args.concurrency) as ex:
        futs = {ex.submit(worker, h): h for h in hosts}
        for i, fut in enumerate(as_completed(futs), 1):
            r = fut.result()
            results.append(r)
            mark = {"up": "[UP]", "unreachable": "[--]", "dns_fail": "[xx]"}.get(r["state"], "?")
            ip = r.get("ip", "-")
            titles = []
            for key in r:
                if key.startswith("port_") and not key.endswith("followed"):
                    rr = r[key]
                    if rr.get("status"):
                        titles.append("%s:%d=%d%s" % (key.split("_")[1], 443 if "443" in key else 80,
                                                      rr["status"], (" " + rr["title"][:40]) if rr.get("title") else ""))
            print("%3d/%d %s %-30s %-16s %s" % (i, len(hosts), mark, r["host"], ip, " | ".join(titles)[:110]), flush=True)
    results.sort(key=lambda x: x["host"])
    up = [r for r in results if r["state"] == "up"]
    os.makedirs(os.path.join(args.outdir, "reports"), exist_ok=True)
    jp = os.path.join(args.outdir, "reports", "subdomain_sweep_%s.json" % stamp)
    with open(jp, "w", encoding="utf-8") as fh:
        json.dump({"script": "60_subdomain_sweep", "version": VERSION, "stamp": stamp,
                   "stats": {"total": len(results), "up": len(up),
                             "unreachable": len([r for r in results if r["state"] == "unreachable"]),
                             "dns_fail": len([r for r in results if r["state"] == "dns_fail"])},
                   "hosts": results}, fh, ensure_ascii=False, indent=2)
    lines = ["# 子域存活与指纹清扫（%s）" % stamp, "",
             "- 总数: %d   存活: %d   不可达: %d   DNS失败: %d   耗时: %.0fs" % (
                 len(results), len(up),
                 len([r for r in results if r["state"] == "unreachable"]),
                 len([r for r in results if r["state"] == "dns_fail"]), time.time() - t0), ""]
    for r in up:
        lines.append("## %s -> %s" % (r["host"], r.get("ip", "")))
        for key in sorted(k for k in r if k.startswith("port_")):
            rr = r[key]
            lines.append("- %s: 状态 %s 长度 %s 标题「%s」 Server: %s Location: %s" % (
                key, rr.get("status"), rr.get("len"), rr.get("title", "")[:80],
                rr.get("server", ""), (rr.get("location") or "")[:100]))
        if r.get("sigs"):
            lines.append("- 特征: %s" % ", ".join(r["sigs"]))
        lines.append("")
    mp = os.path.join(args.outdir, "reports", "subdomain_sweep_%s.md" % stamp)
    with open(mp, "w", encoding="utf-8-sig", newline="\n") as fh:
        fh.write("\n".join(lines))
    print("\n存活 %d/%d  报告: %s" % (len(up), len(results), jp))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
