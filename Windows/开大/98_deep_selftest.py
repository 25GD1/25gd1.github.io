#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""98_deep_selftest.py  定向深挖脚本的离线自测（不联网，全 mock）"""

import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PASS = []
FAIL = []


def ck(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print("[%s] %s%s" % ("PASS" if cond else "FAIL", name, ("  " + str(extra)) if extra else ""))


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


POST_SEEN = []


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="text/html; charset=utf-8"):
        raw = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = self.path.split("?")[0]
        q = self.path
        if path == "/":
            self._send(200, '<a href="/con_g.jsp?urltype=news.NewsContentUrl&wbtreeid=1327'
                            '&wbnewsid=14257">n</a><a href="https://bwc.fjou.cn/x">b</a>')
        elif path == "/con_g.jsp":
            if "and%201=1" in q or "and 1=1" in q:
                self._send(200, "A" * 5000)
            elif "and%201=2" in q or "and 1=2" in q:
                self._send(200, "A" * 3000)
            elif "%27" in q or "'" in q:
                self._send(500, "<pre>java.lang.NullPointerException at com.vsb.Query.run</pre>")
            else:
                self._send(200, "A" * 4000)
        elif path == "/system/resource/smalledit/upload.jsp":
            self._send(200, "<form enctype=multipart/form-data>upload</form>")
        elif path == "/hytg_login.jsp.bak":
            self._send(200, "source backup content " + "B" * 500)
        else:
            self._send(404, "not found")

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length) if length else b""
        POST_SEEN.append({"path": self.path, "length": length,
                          "ctype": self.headers.get("content-type", ""),
                          "preview": body[:40]})
        self._send(200, "ok")


def main():
    deep = load("deep_mod", os.path.join(HERE, "30_deep_verify.py"))

    # ---- 纯函数判定 ----
    v, d = deep.judge_boolean([5000, 5000, 5000], [3000, 3000, 3000])
    ck("稳定差异判为高危", v == "high", d)
    v2, _ = deep.judge_boolean([4000, 4001, 4000], [4000, 4000, 4000])
    ck("长度相同判为无差异", v2 == "none")
    v3, _ = deep.judge_boolean([5000, None, 5000], [3000, 3000, 3000])
    ck("含超时采样不误报", v3 == "none")
    v4, _ = deep.judge_boolean([5000, 5000, 5000], [3000, 4900, 3000])
    ck("单侧不稳定降级为中危", v4 in ("medium", "none"), v4)
    ck("稳定判定函数识别抖动", deep.stable([5000, 5000, 5000]) and not deep.stable([100, 900]))

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    tmpdir = tempfile.mkdtemp(prefix="deep_selftest_")
    try:
        t0 = time.time()
        rc = deep.main(["--targets", "127.0.0.1", "--ports", str(port), "--qps", "200",
                        "--samples", "3", "--outdir", tmpdir, "--no-color"])
        cost = time.time() - t0
        ck("主流程退出码为 0", rc == 0, rc)

        reports = os.path.join(tmpdir, "reports")
        files = sorted(f for f in os.listdir(reports) if f.startswith("deep_") and f.endswith(".json"))
        ck("生成 deep 结果 JSON", bool(files), files)
        payload = json.load(open(os.path.join(reports, files[0]), encoding="utf-8"))
        titles = [f["title"] for f in payload["findings"]]
        levels = [f["level"] for f in payload["findings"]]

        ck("发现疑似 SQL 注入（高危）",
           any("SQL 注入" in t for t in titles) and "high" in levels,
           titles)
        ck("发现备份文件可下载",
           any("备份可下载" in t for t in titles), titles)
        ck("发现上传接口可达",
           any("上传接口" in t for t in titles), titles)
        ck("单引号 500 触发异常回显",
           any("异常回显" in t for t in titles), titles)
        ck("动态发现首页注入点", len(payload["records"]["injection"]) >= 1,
           len(payload["records"]["injection"]))
        ck("按真实链接取参数名",
           any(r["param"] in ("wbnewsid", "wbtreeid") for r in payload["records"]["injection"]),
           [r["param"] for r in payload["records"]["injection"][:4]])
        ck("POST 探测带上 multipart 实体",
           bool(POST_SEEN) and POST_SEEN[0]["length"] > 0 and "multipart/form-data" in POST_SEEN[0]["ctype"],
           POST_SEEN[:1])
        ck("findings 结构可被报告脚本读取",
           all(isinstance(f, dict) and "level" in f and "title" in f for f in payload["findings"]))
        ck("耗时在合理范围（<90s）", cost < 90, "%.1fs" % cost)

        md = [f for f in os.listdir(reports) if f.startswith("deep_summary_")]
        ck("生成 Markdown 摘要", bool(md), md)
        if md:
            head = open(os.path.join(reports, md[0]), "rb").read(6)
            ck("MD 带 BOM（Excel/记事本不乱码）", head.startswith(b"\xef\xbb\xbf"), head)
    finally:
        srv.shutdown()
        srv.server_close()

    print("")
    print("通过 %d 项，失败 %d 项" % (len(PASS), len(FAIL)))
    print("临时输出：%s" % tmpdir)
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())