#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
find_account.py  从公开页面与本地已抓数据里找工号 / 账号候选
============================================================
忘记教工号但记得手机号时用。两条腿走路：

  1) 本地扫描（零请求）：扫 reports/ 与 evidence/ 下已保存的文件，
     找手机号、邮箱、工号模式（6-10 位数字），输出带上下文的候选。
  2) 联网抓取（可选）：给若干公开页面 URL（师资队伍、科研公示、获奖名单），
     提取「姓名 + 工号」同行的表格，按姓名过滤。

用法：
  python find_account.py --scan --name 张老师 --phone 138xxxxxxxx
  python find_account.py --urls https://www.fjou.cn/szdw.htm --name 张老师
  python find_account.py --urls urls.txt --name 张老师 --outdir .

只抓公开页面，不进后台、不试密码、不枚举账号。
"""

import argparse
import importlib.util
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = "1.0"

PHONE_RE = re.compile(r"(?<!\d)(1[3-9]\d{9})(?!\d)")
EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
ID_RE = re.compile(r"(?<![\d\-])(\d{6,10})(?![\d\-])")
EMPLOYEE_HINT = re.compile(r"(?:工号|教工号|职工号|教师号|编号|账号|用户名|ID)\s*[:：]?\s*", re.I)
NAME_ROW = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S | re.I)
CELL = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.S | re.I)
TAG = re.compile(r"<[^>]+>")


def load_base():
    spec = importlib.util.spec_from_file_location("recon_base", os.path.join(HERE, "10_recon.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def text_of(fragment):
    clean = re.sub(r"\s+", " ", TAG.sub(" ", fragment or "")).strip()
    return clean.split('"')[0].strip()


def decode_any(raw):
    for enc in ("utf-8", "gb18030"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", "replace")


def is_id(value):
    """过滤明显不是工号的数字：年份、日期、电话、长度不符。"""
    if not (6 <= len(value) <= 10):
        return False
    if PHONE_RE.fullmatch(value):
        return False
    if re.fullmatch(r"(19|20)\d{2}", value):
        return False
    if value.startswith(("0", "400", "800")):
        return False
    return True


def scan_text(text, name=None, phone=None):
    hits = {"phones": set(), "emails": set(), "ids": set(), "pairs": []}
    hits["phones"].update(PHONE_RE.findall(text))
    hits["emails"].update(EMAIL_RE.findall(text))

    for m in EMPLOYEE_HINT.finditer(text):
        seg = text[m.end():m.end() + 24]
        for cand in ID_RE.findall(seg):
            if is_id(cand):
                hits["ids"].add(cand)
                hits["pairs"].append({"id": cand, "why": "工号标签后",
                                      "context": text_of(seg)[:40]})

    for row in NAME_ROW.findall(text):
        cells = [text_of(c) for c in CELL.findall(row)]
        joined = " | ".join(cells)
        if name and name not in joined:
            continue
        for cell in cells:
            for cand in ID_RE.findall(cell):
                if is_id(cand):
                    hits["ids"].add(cand)
                    hits["pairs"].append({"id": cand,
                                          "why": "表格同行" + ("（含姓名）" if name else ""),
                                          "context": joined[:80]})

    if phone and phone in text:
        for m in re.finditer(re.escape(phone), text):
            hits["pairs"].append({"id": "", "why": "手机号出现",
                                  "context": re.sub(r"\s+", " ",
                                                    text[max(0, m.start() - 40):m.end() + 40])})
    return hits


def local_scan(dirs, name=None, phone=None):
    files = []
    for d in dirs:
        walk = d if os.path.isabs(d) else os.path.join(HERE, d)
        if os.path.isfile(walk):
            files.append(walk)
            continue
        for root, _dirs, names in os.walk(walk):
            for n in names:
                if n.lower().endswith((".html", ".htm", ".txt", ".md")):
                    files.append(os.path.join(root, n))
    merged = {"phones": set(), "emails": set(), "ids": set(), "pairs": [], "files": len(files)}
    for path in files:
        try:
            raw = open(path, "rb").read(2000000)
        except Exception:
            continue
        got = scan_text(decode_any(raw), name, phone)
        merged["phones"] |= got["phones"]
        merged["emails"] |= got["emails"]
        merged["ids"] |= got["ids"]
        for p in got["pairs"][:40]:
            p["file"] = os.path.basename(path)
            merged["pairs"].append(p)
    return merged


def fetch_urls(urls, qps=0.5, timeout=12.0, proxy=None):
    base = load_base()
    client = base.HttpClient(timeout=timeout, qps=qps, proxy=proxy, retry=0)
    out = []
    for url in urls:
        if not url.lower().startswith("http"):
            continue
        scheme = "https" if url.lower().startswith("https") else "http"
        rest = url.split("://", 1)[1]
        host = rest.split("/", 1)[0]
        path = "/" + rest.split("/", 1)[1] if "/" in rest else "/"
        port = 443 if scheme == "https" else 80
        if ":" in host:
            host, _, p = host.partition(":")
            try:
                port = int(p)
            except ValueError:
                pass
        resp = client.request(scheme, host, path, port=port, retry=0)
        out.append({"url": url, "status": resp.status, "length": resp.length,
                    "text": resp.text if resp.status else ""})
        print("  抓取 %s -> %s（%d 字节）" % (url, resp.status, resp.length))
    return out, client.stats


def parse_args(argv):
    p = argparse.ArgumentParser(description="从公开页面找工号候选（只读）")
    p.add_argument("--scan", action="store_true", help="扫描本地已有数据")
    p.add_argument("--dirs", default="reports,evidence")
    p.add_argument("--urls", default="", help="公开页面 URL，逗号分隔或 txt 文件路径")
    p.add_argument("--name", default=None, help="你的姓名，用于过滤表格行")
    p.add_argument("--phone", default=None, help="你的手机号，用于定位上下文")
    p.add_argument("--qps", type=float, default=0.5)
    p.add_argument("--timeout", type=float, default=12.0)
    p.add_argument("--proxy", default=None)
    p.add_argument("--outdir", default=HERE)
    p.add_argument("--no-color", action="store_true")
    return p.parse_args(argv)


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    if not args.scan and not args.urls:
        args.scan = True

    merged = {"phones": set(), "emails": set(), "ids": set(), "pairs": [], "files": 0}
    if args.scan:
        print("扫描本地数据：%s" % args.dirs)
        merged = local_scan(args.dirs.split(","), args.name, args.phone)
        print("  共读 %d 个文件，工号候选 %d 个，邮箱 %d 个，手机号 %d 个"
              % (merged["files"], len(merged["ids"]), len(merged["emails"]), len(merged["phones"])))

    stats = {"requests": 0, "errors": 0}
    if args.urls:
        if os.path.isfile(os.path.join(HERE, args.urls)) or os.path.isfile(args.urls):
            path = args.urls if os.path.isabs(args.urls) else os.path.join(HERE, args.urls)
            items = [l.strip() for l in open(path, encoding="utf-8", errors="replace")
                     if l.strip() and not l.strip().startswith("#")]
        else:
            items = [u.strip() for u in args.urls.split(",") if u.strip()]
        print("抓取 %d 个公开页面（qps %.1f）" % (len(items), args.qps))
        pages, stats = fetch_urls(items, args.qps, args.timeout, args.proxy)
        for page in pages:
            if not page["text"]:
                continue
            got = scan_text(page["text"], args.name, args.phone)
            for p in got["pairs"]:
                p["file"] = page["url"]
                merged["pairs"].append(p)
            merged["ids"] |= got["ids"]
            merged["emails"] |= got["emails"]
            merged["phones"] |= got["phones"]
            ev = os.path.join(args.outdir, "evidence")
            os.makedirs(ev, exist_ok=True)
            fn = "find_%s_%d.html" % (re.sub(r"[^\w]", "_", page["url"])[:60], int(time.time()))
            try:
                open(os.path.join(ev, fn), "w", encoding="utf-8", errors="replace").write(page["text"])
            except Exception:
                pass

    print("")
    print("=== 工号候选（%d 个）===" % len(merged["ids"]))
    for cand in sorted(merged["ids"]):
        ctx = [p["context"] for p in merged["pairs"] if p["id"] == cand][:1]
        print("  %-12s %s" % (cand, (ctx[0] if ctx else "")))
    if merged["emails"]:
        print("")
        print("=== 邮箱（可作账号名尝试）===")
        for e in sorted(merged["emails"])[:15]:
            print("  %s" % e)
    if merged["phones"]:
        print("")
        print("=== 页面出现的手机号 ===")
        for ph in sorted(merged["phones"])[:10]:
            print("  %s" % ph)

    stamp = time.strftime("%Y%m%d_%H%M%S")
    reports = os.path.join(args.outdir, "reports")
    os.makedirs(reports, exist_ok=True)
    jp = os.path.join(reports, "account_%s.json" % stamp)
    payload = {"script": "find_account", "version": VERSION, "stamp": stamp,
               "query": {"name": args.name, "phone": args.phone},
               "stats": stats,
               "result": {"ids": sorted(merged["ids"]),
                          "emails": sorted(merged["emails"]),
                          "phones": sorted(merged["phones"]),
                          "pairs": merged["pairs"][:200],
                          "files": merged["files"]}}
    with open(jp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    print("")
    print("候选已写入：%s" % jp)
    print("提示：工号候选要结合上下文人工确认；确认不了就用手机号验证码登录。")
    return 0


if __name__ == "__main__":
    sys.exit(main())