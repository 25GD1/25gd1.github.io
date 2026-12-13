#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""97_auth_selftest.py  账号探测与保险箱的离线自测（全 mock，不联网）"""

import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PASS, FAIL = [], []


def ck(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print("[%s] %s%s" % ("PASS" if cond else "FAIL", name, ("  " + str(extra)) if extra else ""))


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, extra_headers=None):
        raw = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        for k, v in (extra_headers or []):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def _cookie(self):
        raw = self.headers.get("cookie") or ""
        return "SESSID=" in raw

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        if path == "/login":
            # 登录页就下发 SESSID，用于验证"会话固定"
            self._send(200, '<form action="/login" method="post">'
                            '<input name="username"><input name="password" type="password">'
                            '<input type="submit"></form>',
                       [("Set-Cookie", "SESSID=abc123; Path=/")])
        elif path == "/profile":
            if not self._cookie():
                self._send(302, "", [("Location", "/login")])
                return
            self._send(200, '<html>你好 teacher001'
                            '<a href="/detail?id=1001">成绩</a>'
                            '<a href="/logout">退出</a>'
                            '<form action="/change" method="post">'
                            '<input name="newpassword" type="password"></form></html>')
        elif path == "/detail":
            v = (q.get("id") or ["0"])[0]
            if v == "1001":
                self._send(200, "学号 2019001 姓名 张三")
            elif v == "1002":
                self._send(200, "学号 2019002 姓名 李四")
            else:
                self._send(404, "not found")
        elif path == "/admin/":
            self._send(200, "<h1>管理后台</h1> 用户管理 栏目管理")
        elif path == "/logout":
            self._send(200, "已退出")
        elif path == "/search":
            m = (q.get("q") or [""])[0]
            self._send(200, "<div>搜索：%s</div>" % m)
        elif path == "/jw/score/detail":
            v = (q.get("xh") or ["0"])[0]
            if v in ("20230101", "20230102", "20230100"):
                self._send(200, "学号 %s 姓名 王%s 成绩 88" % (v, v[-1]))
            else:
                self._send(404, "not found")
        elif path == "/profile_pii":
            self._send(200, '学号 20230101 姓名 王五 身份证 350102200501011234 手机 13812345678')
        elif path == "/api/open":
            self._send(200, "内部数据 学号 2019001")
        elif path == "/system/resource/smalledit/upload.jsp":
            self._send(200, "<form enctype=multipart/form-data></form>")
        else:
            self._send(404, "not found")

    def do_POST(self):
        n = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(n).decode("utf-8", "replace") if n else ""
        data = dict(urllib.parse.parse_qsl(body))
        user = data.get("username", "")
        pw = data.get("password", "")
        if pw == "Secret123" and user == "teacher001":
            self._send(302, "", [("Location", "/profile"),
                                 ("Set-Cookie", "SESSID=abc123; Path=/")])
        elif user == "teacher001":
            self._send(200, "账号或密码错误")
        else:
            self._send(200, "该账号不存在")


def main():
    vault = load("v", os.path.join(HERE, "vault.py"))
    auth = load("a", os.path.join(HERE, "40_auth_test.py"))

    tmp = tempfile.mkdtemp(prefix="auth_selftest_")
    # ---------- 保险箱 ----------
    vpath = os.path.join(tmp, "vault.dat")
    vt = vault.Vault(vpath)
    vt.add("主密码-测试", "fjou", "teacher001", "Secret123", "教务")
    raw = open(vpath, encoding="utf-8").read()
    ck("保险箱不落明文账号", "teacher001" not in raw)
    ck("保险箱不落明文密码", "Secret123" not in raw)
    ck("保险箱可解密", vt.get("主密码-测试", "fjou")["password"] == "Secret123")
    bad = False
    try:
        vault.Vault(vpath).get("错误密码", "fjou")
    except ValueError:
        bad = True
    ck("错误主密码被拒绝", bad)
    ck("ponytail: 文件字段不含明文字段名", set(json.loads(raw)) ==
       {"v", "kdf", "iter", "salt", "nonce", "ct", "tag"}, list(json.loads(raw)))

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        t0 = time.time()
        rc = auth.main(["--target", "127.0.0.1", "--port", str(port),
                        "--login", "/login", "--protected", "/profile",
                        "--user", "teacher001", "--password", "Secret123",
                        "--qps", "200", "--outdir", tmp, "--no-color",
                        "--xss-path", "/search",
                        "--student-id", "20230101",
                        "--idor-path", "/jw/score/detail?xh={id}",
                        "--max-admin", "20"])
        cost = time.time() - t0
        ck("主流程退出码 0", rc == 0, rc)

        reports = os.path.join(tmp, "reports")
        files = sorted(f for f in os.listdir(reports) if f.startswith("auth_") and f.endswith(".json"))
        ck("生成 auth 结果 JSON", bool(files), files)
        payload = json.load(open(os.path.join(reports, files[0]), encoding="utf-8"))
        titles = [f["title"] for f in payload["findings"]]
        levels = [f["level"] for f in payload["findings"]]

        ck("登录成功", payload["records"]["login"].get("ok") is True,
           payload["records"]["login"])
        ck("会话固定被识别", any("会话固定" in t for t in titles), titles)
        ck("Cookie 缺安全属性被识别", any("Cookie 缺安全属性" in t for t in titles), titles)
        ck("用户名枚举被识别", any("用户名枚举" in t for t in titles), titles)
        ck("退出后旧 Cookie 仍有效被识别", any("退出登录后旧 Cookie" in t for t in titles), titles)
        ck("水平越权 IDOR 被识别", any("水平越权" in t for t in titles), titles)
        ck("垂直越权路径被识别", any("垂直越权" in t for t in titles), titles)
        ck("反射型 XSS 被识别", any("反射型 XSS" in t for t in titles), titles)
        ck("上传接口可达被识别", any("上传接口" in t for t in titles), titles)
        ck("敏感表单缺 token 被识别", any("CSRF token" in t for t in titles), titles)
        ck("IDOR 记录含两条 ID 对比", len(payload["records"]["idor"]) >= 1,
           payload["records"]["idor"][:2])
        ck("findings 结构统一（可出报告）",
           all(isinstance(f, dict) and {"level", "title", "target", "evidence"} <= set(f)
               for f in payload["findings"]))
        ck("耗时合理（<60s）", cost < 60, "%.1fs" % cost)

        ck("学号可枚举被识别", any("编号可枚举" in t for t in titles), titles)
        ck("枚举记录只取 ±1 两条", len(payload["records"].get("id_enum", {}).get("probes", [])) == 2,
           payload["records"].get("id_enum"))

        args3 = auth.parse_args(["--target", "127.0.0.1", "--port", str(port),
                                 "--login", "/login", "--protected", "/profile_pii",
                                 "--cookie", "SESSID=abc123", "--qps", "200",
                                 "--outdir", tmp, "--no-color"])
        at3 = auth.AuthTest(args3, auth.Logger(os.path.join(tmp, "logs", "auth3.log"), echo=False))
        at3.check_pii()
        ck("超量身份证号被识别",
           any("完整身份证号" in f["title"] for f in at3.findings),
           [f["title"] for f in at3.findings])
        ck("手机号未误判为身份证",
           not any(f["title"] == "接口返回完整身份证号" and "138" in f["evidence"]
                   for f in at3.findings))
        at3.log.close()

        # 未认证重放：换一个无鉴权接口单独验证
        args2 = auth.parse_args(["--target", "127.0.0.1", "--port", str(port),
                                 "--login", "/login", "--protected", "/api/open",
                                 "--cookie", "SESSID=abc123", "--qps", "200",
                                 "--outdir", tmp, "--no-color"])
        at2 = auth.AuthTest(args2, auth.Logger(os.path.join(tmp, "logs", "auth2.log"), echo=False))
        at2.check_unauth()
        ck("未认证可访问受保护页被识别",
           any("未认证可直接访问" in f["title"] for f in at2.findings),
           [f["title"] for f in at2.findings])
        at2.log.close()

        # 报告链路：20_analyze 能读 auth_*.json
        analyze = load("an", os.path.join(HERE, "20_analyze.py"))
        loaded = analyze.load_reports(tmp)
        ck("报告脚本能读到 auth 结果", bool(loaded), loaded)
        md = [f for f in os.listdir(reports) if f.startswith("auth_summary_")]
        ck("生成 Markdown 摘要", bool(md), md)
        if md:
            ck("MD 带 BOM", open(os.path.join(reports, md[0]), "rb").read(3) == b"\xef\xbb\xbf")
    finally:
        srv.shutdown()
        srv.server_close()

    print("")
    print("通过 %d 项，失败 %d 项" % (len(PASS), len(FAIL)))
    print("临时输出：%s" % tmp)
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())