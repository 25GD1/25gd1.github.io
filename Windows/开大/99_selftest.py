#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
99_selftest.py —— 离线自测 v1.1

在 127.0.0.1 起一个模拟站点，覆盖 v1.1 全部模块的判定逻辑：
  VSB 特征 / 敏感文件 / 未授权暴露面 / 目录穿越 / CORS / HTTP 方法 /
  目录列表 / 敏感信息 / 布尔条件差异 / 错误页基线

用法：
    python 99_selftest.py
退出码：0 全部通过，1 有用例失败
"""

import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def safe_stdout():
    """Windows 中文控制台编码加固。
    1) 先尝试把控制台代码页切到 65001(UTF-8)；
    2) 切成功就按 UTF-8 输出；切不了而当前是 GBK/GB2312/Big5，则保持原编码并用
       errors="replace" 兜底，保证中文照常显示、异常字符不抛 UnicodeEncodeError。
    """
    switched = False
    if os.name == "nt":
        try:
            import ctypes
            ctypes.windll.kernel32.SetConsoleOutputCP(65001)
            ctypes.windll.kernel32.SetConsoleCP(65001)
            switched = True
        except Exception:
            switched = False
    for stream in (sys.stdout, sys.stderr):
        try:
            if not hasattr(stream, "reconfigure"):
                continue
            enc = (getattr(stream, "encoding", "") or "").lower().replace("_", "-")
            if switched:
                # 控制台已经切到 65001，输出必须同步成 UTF-8，否则照样乱码
                stream.reconfigure(encoding="utf-8", errors="replace")
            elif enc in ("cp936", "gbk", "gb2312", "cp950", "big5", "ms936"):
                # 切不动代码页（无权限/重定向），保持本地中文编码并容错
                stream.reconfigure(errors="replace")
            else:
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


HERE = os.path.dirname(os.path.abspath(__file__))

VSB_HOME = """<!DOCTYPE html><html><head><meta charset="utf-8">
<title>福建开放大学</title>
<meta name="generator" content="VSB CMS">
<link rel="stylesheet" href="/index.vsb.css">
<script src="/_sitegray/_sitegray.js"></script>
</head><body>
<a href="con_g.jsp?urltype=news.NewsContentUrl&wbtreeid=1327&wbnewsid=14257">通知一</a>
<a href="con_g.jsp?urltype=news.NewsContentUrl&wbtreeid=1327&wbnewsid=14258">通知二</a>
<img src="/upload/article/bb/d7/bbd7832ead5bb63d9880ac7c26687f4b.png">
<p>数据库地址 10.10.100.1 用户名 sa</p>
<p>jdbc:mysql://10.10.100.1:3306/school_db</p>
</body></html>"""

NOT_FOUND = "404 文件不存在 " * 20
ACTUATOR_ENV = '{"activeProfiles":[],"DB_PASSWORD":"Passw0rd!2024","DB_URL":"jdbc:mysql://10.10.100.1:3306/school_db"}'
DIRLIST = "<html><head><title>Index of /uploads</title></head><body><h1>Index of /uploads</h1></body></html>"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        return

    def _send(self, code, body, ctype="text/html; charset=utf-8", extra=None):
        raw = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Connection", "close")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self._send(200, "", extra={"Allow": "GET,POST,PUT,DELETE,TRACE,OPTIONS"})

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        query = urllib.parse.unquote(parsed.query)
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Credentials": "true"}

        if path == "/":
            self._send(200, VSB_HOME, extra=cors)
            return
        if path == "/index.vsb.css":
            self._send(200, ".a{margin:0}", "text/css")
            return
        if path == "/_sitegray/_sitegray.js":
            self._send(200, "/* grayscale */", "application/javascript")
            return
        if path == "/actuator/env":
            self._send(200, ACTUATOR_ENV, "application/json")
            return
        if path == "/swagger-ui.html":
            self._send(200, "<html><title>Swagger UI</title>swagger</html>")
            return
        if path == "/uploads/":
            self._send(200, DIRLIST)
            return
        if path == "/system/resource/code/news/click/dynclicks.jsp":
            self._send(200, "count=1")
            return
        if path == "/system/resource/code/news/click/dynid.jsp":
            self._send(200, "id=1")
            return
        if path == "/system/resource/smalledit/smalledit.htm":
            self._send(200, "<html>editor</html>")
            return
        if path == "/hytg_login.jsp":
            self._send(200, "<html>login</html>")
            return
        if path == "/system/resource/code/auth/ipauth.htm":
            self._send(200, "<html>ip auth</html>")
            return
        if path == "/.git/config":
            self._send(200, "[core]\n\trepositoryformatversion = 0\n", "text/plain")
            return
        if path == "/index.jsp":
            if "etc/passwd" in query or "win.ini" in query:
                self._send(200, "root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\n",
                           "text/plain")
            else:
                self._send(200, "<html>index</html>")
            return
        if path == "/con_g.jsp":
            flat = query.replace("+", " ")
            if "and 1=2" in flat:
                self._send(200, "<html><title>详情页-假条件</title><body>short</body></html>")
            elif "and 1=1" in flat:
                self._send(200, "<html><title>详情页-真条件</title><body>" + ("x" * 900) + "</body></html>")
            elif "'" in flat:
                self._send(500, "<html><title>错误</title>SQL 语法错误</html>")
            else:
                self._send(200, "<html><title>详情页</title><body>" + ("y" * 600) + "</body></html>")
            return
        self._send(404, NOT_FOUND)


def load_recon():
    path = os.path.join(HERE, "10_recon.py")
    spec = importlib.util.spec_from_file_location("recon_mod", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _try_utf8(raw):
    try:
        raw.decode("utf-8")
        return True
    except Exception:
        return False


class Checker(object):
    def __init__(self):
        self.passed = 0
        self.failed = 0

    def check(self, name, cond, detail=""):
        if cond:
            self.passed += 1
            print("[PASS] %s" % name)
        else:
            self.failed += 1
            print("[FAIL] %s %s" % (name, detail))


def main():
    safe_stdout()
    ck = Checker()
    recon = load_recon()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("模拟站点已启动: http://127.0.0.1:%d/" % port)

    os.makedirs(os.path.join(HERE, "tmp"), exist_ok=True)
    tmpdir = tempfile.mkdtemp(prefix="fjou_selftest_", dir=os.path.join(HERE, "tmp"))
    try:
        rc = recon.main(["--targets", "127.0.0.1", "--ports", str(port), "--outdir", tmpdir,
                         "--max-paths", "14", "--qps", "0", "--concurrency", "4", "--timeout", "5"])
        ck.check("主流程退出码为 0", rc == 0, "实际 %s" % rc)

        reports = os.path.join(tmpdir, "reports")
        jsons = [f for f in os.listdir(reports) if f.startswith("recon_") and f.endswith(".json")]
        mds = [f for f in os.listdir(reports) if f.startswith("recon_") and f.endswith(".md")]
        ck.check("生成 JSON 报告", len(jsons) == 1, str(jsons))
        ck.check("生成 Markdown 报告", len(mds) == 1, str(mds))

        data = {}
        if jsons:
            with open(os.path.join(reports, jsons[0]), "r", encoding="utf-8") as fh:
                data = json.load(fh)
        findings = data.get("findings", [])
        titles = [f.get("title", "") for f in findings]
        targets = [f.get("target", "") for f in findings]
        rec = data.get("records", {})

        ck.check("识别 VSB 产品特征", any("VSB" in t for t in titles), str(titles[:8]))
        ck.check("命中 .git/config", any(".git/config" in t for t in titles))
        ck.check("命中点击计数接口", any("点击计数" in t for t in titles))
        ck.check("命中编辑器入口", any("smalledit" in x for x in targets))
        ck.check("命中未授权暴露面 actuator", any("actuator" in x for x in targets), str(targets[:12]))
        ck.check("命中 Swagger 暴露", any("swagger" in x.lower() for x in targets))
        ck.check("命中 CORS 配置问题", any("CORS" in t for t in titles), str(titles))
        ck.check("命中危险 HTTP 方法", any("危险 HTTP 方法" in t for t in titles))
        ck.check("命中目录列表", any("目录列表" in t for t in titles))
        ck.check("命中目录穿越", any("目录穿越" in t for t in titles))
        ck.check("命中敏感信息（内网 IP / 连接串）",
                 any(("内网 IP" in t or "JDBC" in t) for t in titles), str(titles))
        inj = [f for f in findings if "con_g.jsp" in f.get("target", "") and "注入" in f.get("title", "")]
        ck.check("con_g.jsp 布尔差异被发现", len(inj) >= 1)
        if inj:
            ck.check("注入结论标注待复核", inj[0].get("confidence") == "inferred", inj[0].get("confidence"))

        ck.check("敏感路径有记录", len(rec.get("paths", [])) >= 10, "记录数 %d" % len(rec.get("paths", [])))
        ck.check("暴露面有记录", len(rec.get("exposure", [])) >= 40, "记录数 %d" % len(rec.get("exposure", [])))
        ck.check("CORS 有记录", len(rec.get("cors", [])) >= 2)
        ck.check("HTTP 方法有记录", len(rec.get("methods", [])) >= 1)
        ck.check("指纹含长度与状态", bool(rec.get("fingerprints")) and rec["fingerprints"][0].get("length", 0) > 0)
        ck.check("模块状态完整", "M19" in rec.get("modules", {}) or "M17" in rec.get("modules", {}),
                 str(sorted(rec.get("modules", {}).keys())))
        ck.check("邮件判定不因查询失败误报",
                 not any("SPF" in t for t in titles), str([t for t in titles if "SPF" in t]))

        rc2 = recon.main(["--targets", "", "--dry-run", "--outdir", tmpdir])
        ck.check("空目标 + dry-run 正常返回", rc2 == 0, "实际 %s" % rc2)

        rc3 = recon.main(["--passive", "--dry-run", "--outdir", tmpdir])
        ck.check("被动模式 dry-run 正常返回", rc3 == 0, "实际 %s" % rc3)

        args = recon.parse_args(["--ports", "443,abc,80,443"])
        ck.check("非法端口过滤且去重", args.ports == [443, 80], str(args.ports))
        args2 = recon.parse_args(["--ports", ""])
        ck.check("空端口回落到 443/80", args2.ports == [443, 80], str(args2.ports))
        args3 = recon.parse_args(["--proxy", "127.0.0.1"])
        ck.check("代理缺少端口时回落 8080", args3.proxy_tuple == ("127.0.0.1", 8080), str(args3.proxy_tuple))

        base = {"status": 404, "length": 100, "title": ""}
        ck.check("基线识别同款响应",
                 recon.Recon.looks_same(recon.Response("u", 404, "NF", {}, b"x" * 100), base) is True)
        ck.check("基线区分真实 200",
                 recon.Recon.looks_same(recon.Response("u", 200, "OK", {}, b"x" * 900), base) is False)

        lim = recon.Limiter(0)
        lim.wait("h")
        ck.check("限速器 qps=0 不阻塞", True)

        # ---- 编码专项 ----
        if jsons:
            raw_json = open(os.path.join(reports, jsons[0]), "rb").read()
            ck.check("JSON 为 UTF-8 可解码", _try_utf8(raw_json))
            ck.check("JSON 含未转义中文（ensure_ascii=False）", "严重".encode("utf-8") in raw_json
                     or "高危".encode("utf-8") in raw_json or "信息".encode("utf-8") in raw_json)
            try:
                txt = raw_json.decode("utf-8")
                ck.check("JSON 中文字段可读", "发现" in txt or "targets" in txt)
            except Exception:
                ck.check("JSON 中文字段可读", False)
        logs = os.path.join(tmpdir, "logs")
        log_files = [f for f in os.listdir(logs)] if os.path.isdir(logs) else []
        ck.check("生成日志文件", len(log_files) >= 1, str(log_files))
        if log_files:
            log_path = os.path.join(logs, log_files[0])
            raw_log = open(log_path, "rb").read()
            ck.check("日志带 BOM（写字板/记事本可直开）", raw_log.startswith(b"\xef\xbb\xbf"))
            try:
                raw_log.decode("utf-8-sig")
                ck.check("日志 UTF-8 可解码", True)
            except Exception:
                ck.check("日志 UTF-8 可解码", False)

        # 多编码清单读取
        probe_dir = os.path.join(tmpdir, "tmp")
        os.makedirs(probe_dir, exist_ok=True)
        gbk_file = os.path.join(probe_dir, "gbk_list.txt")
        with open(gbk_file, "wb") as fh:
            fh.write("# 注释行\nwww.fjou.cn\n".encode("gb18030"))
        ck.check("GBK 清单可读", recon.read_text_lines(gbk_file) == ["# 注释行", "www.fjou.cn"],
                 str(recon.read_text_lines(gbk_file)))
        bom_file = os.path.join(probe_dir, "bom_list.txt")
        with open(bom_file, "w", encoding="utf-8-sig") as fh:
            fh.write("sso.fjrtvu.cn\n")
        ck.check("带 BOM 清单可读", recon.read_text_lines(bom_file) == ["sso.fjrtvu.cn"],
                 str(recon.read_text_lines(bom_file)))

        if mds:
            raw_md = open(os.path.join(reports, mds[0]), "rb").read()
            ck.check("Markdown 带 BOM（记事本可直开）", raw_md.startswith(b"\xef\xbb\xbf"))
            ck.check("Markdown 中文段落可解码", "侦察报告".encode("utf-8") in raw_md)

        # ---- 汇总与可视化报告 ----
        spec2 = importlib.util.spec_from_file_location(
            "analyze_mod", os.path.join(HERE, "20_analyze.py"))
        analyze = importlib.util.module_from_spec(spec2)
        spec2.loader.exec_module(analyze)
        rc_html = analyze.main(["--outdir", tmpdir])
        ck.check("汇总脚本退出码 0", rc_html == 0, str(rc_html))
        htmls = [f for f in os.listdir(reports) if f.startswith("report_") and f.endswith(".html")]
        ck.check("生成 HTML 报告", len(htmls) == 1, str(htmls))
        if htmls:
            html_text = open(os.path.join(reports, htmls[0]), encoding="utf-8").read()
            for token, name in [('id="q"', "搜索框"), ('id="chips"', "等级筛选"),
                                ('id="payload"', "内联数据"), ("@media print", "打印样式"),
                                ("--critical:#ff4d4f", "主题色"), ('id="list"', "列表容器"),
                                ('lang="zh-CN"', "语言声明")]:
                ck.check("HTML 含" + name, token in html_text)
            ck.check("HTML 体积合理", len(html_text) > 8000, str(len(html_text)))
            ck.check("HTML 无外部资源引用",
                     "cdn." not in html_text and "googleapis" not in html_text
                     and "<link rel=\"stylesheet\"" not in html_text)

        # ---- 超时熔断 ----
        fk_args = recon.parse_args(["--targets", "a.example", "--ports", "443", "--outdir", tmpdir])
        rtb = recon.Recon(fk_args, recon.Logger(os.path.join(tmpdir, "logs", "b.log"), echo=False))
        dead = recon.Response("u", 0, "", {}, b"", 1.0, "socket.timeout: timed out")
        for _ in range(7):
            rtb._track("a.example", 443, dead)
        ck.check("连续 7 次超时仍继续（阈值 8）", rtb._tripped("a.example", 443) is False)
        rtb._track("a.example", 443, dead)
        ck.check("连续 8 次超时触发熔断", rtb._tripped("a.example", 443) is True)
        ck.check("熔断记录默认低危（超时属环境因素）",
                 any(x.level == "low" and "连续超时" in x.title for x in rtb.findings),
                 str([(x.level, x.title) for x in rtb.findings]))
        rtb.log.close()

        # ---- 进度语义与目标过滤 ----
        import io as _io
        from ui import UI as _UI
        buf2 = _io.StringIO()
        u2 = _UI(color=False, stream=buf2)
        u2.progress(5, 5)
        out2 = buf2.getvalue()
        ck.check("进度条收尾保留满格行", "5/5" in out2 and out2.endswith("\n"), repr(out2[-40:]))
        buf2b = _io.StringIO()
        u2b = _UI(color=False, stream=buf2b)
        u2b.stage(1, 18, "M1", "资产解析", "DNS")
        ck.check("阶段头不再显示百分比（避免误读）", "%" not in buf2b.getvalue(), repr(buf2b.getvalue()))

        tmp_args = recon.parse_args(["--targets", "a.example,b.example", "--ports", "443",
                                     "--outdir", tmpdir])
        rtest = recon.Recon(tmp_args, recon.Logger(os.path.join(tmpdir, "logs", "t.log"), echo=False))
        rtest.records["fingerprints"] = [
            {"target": "a.example", "port": 443, "status": 200, "length": 100},
            {"target": "b.example", "port": 443, "status": 403, "length": 199}]
        combos = rtest.usable_endpoints()
        ck.check("403/301 目标被跳过（省掉无效请求）", combos == [("a.example", 443)], str(combos))
        rtest.log.close()

        # ---- 被动模式数据源与超时 ----
        import types as _types
        fake = _types.SimpleNamespace(args=_types.SimpleNamespace(sources="", deep=False))
        ck.check("默认数据源 rd+cs+crt（快的优先）", recon.Recon.pick_sources(fake) == ["rd", "cs", "crt"],
                 str(recon.Recon.pick_sources(fake)))
        fake2 = _types.SimpleNamespace(args=_types.SimpleNamespace(sources="", deep=True))
        ck.check("--deep 追加档案馆", "wb" in recon.Recon.pick_sources(fake2))
        fake3 = _types.SimpleNamespace(args=_types.SimpleNamespace(sources="rd", deep=False))
        ck.check("--sources 指定单一源", recon.Recon.pick_sources(fake3) == ["rd"])
        fake4 = _types.SimpleNamespace(args=_types.SimpleNamespace(sources="bogus", deep=False))
        ck.check("非法源回落到 rd", recon.Recon.pick_sources(fake4) == ["rd"])

        t_dns = time.time()
        ips, err = recon.resolve_host("no-such-host.invalid", timeout=2.0)
        cost = time.time() - t_dns
        ck.check("DNS 解析有硬超时（4 秒内返回）", cost <= 4.0, "耗时 %.1fs" % cost)
        ck.check("解析失败返回空列表并有原因", ips == [] and bool(err), "%s / %s" % (ips, err))

        a_new = recon.parse_args(["--source-timeout", "7", "--sources", "crt,rd",
                                  "--dns-timeout", "3"])
        ck.check("新参数解析正确",
                 a_new.source_timeout == 7.0 and a_new.sources == "crt,rd" and a_new.dns_timeout == 3.0,
                 "%s %s %s" % (a_new.source_timeout, a_new.sources, a_new.dns_timeout))

        # ---- 批处理编码 ----
        bat_path = os.path.join(HERE, "run_all.bat")
        raw_bat = open(bat_path, "rb").read()
        bat_text = ""
        try:
            bat_text = raw_bat.decode("gb18030")
            bat_ok = True
        except Exception:
            bat_ok = False
        ck.check("BAT 可按 GBK 解码（cmd 936 下中文正常）", bat_ok)
        ck.check("BAT 菜单为中文", "被动模式" in bat_text and "主动模式" in bat_text)
        ck.check("BAT 每次调用后切回 936", bat_text.count("chcp 936") >= 4, str(bat_text.count("chcp 936")))
        ck.check("BAT 不切 65001（否则中文菜单乱码）", "chcp 65001" not in bat_text)
        ck.check("BAT 有 Python 缺失提示", "没有找到 Python" in bat_text)
        try:
            raw_bat.decode("utf-8")
            utf8_ok = True
        except UnicodeDecodeError:
            utf8_ok = False
        ck.check("BAT 未被误存为 UTF-8", not utf8_ok)

        # ---- 控制台 UI ----
        import io as _io
        from ui import UI as _UI
        buf = _io.StringIO()
        u = _UI(color=False, stream=buf)
        u.stage(3, 18, "M4", "敏感路径", "55 条字典")
        u.progress(10, 55, "命中 1")
        u.hit("high", "敏感路径可访问: /.git/config", "www.fjou.cn:443")
        u.stage_done(2)
        u.summary([("严重", 1, "critical"), ("高危", 2, "high")])
        u.done(12.5)
        out = buf.getvalue()
        ck.check("UI 显示阶段序号", "[ 3/18]" in out, repr(out[:80]))
        ck.check("UI 显示进度计数", "10/55" in out)
        ck.check("UI 命中带等级标签", "高危" in out and ".git/config" in out)
        ck.check("UI 汇总含计数", "严重" in out and "合计" in out)
        ck.check("UI 完成提示", "全部完成" in out)
        ck.check("UI 无颜色时不带转义符", "\033[" not in out)

        recon.safe_stdout()
        recon.safe_stdout()
        ck.check("safe_stdout 连续调用不报错", True)
        try:
            print("编码回归：中文输出测试 ✓ 福建开放大学")
            ck.check("编码回归：中文 print 正常", True)
        except Exception as exc:
            ck.check("编码回归：中文 print 正常", False, str(exc))

    except Exception:
        traceback.print_exc()
        ck.failed += 1
    finally:
        server.shutdown()
        server.server_close()

    print("")
    print("通过 %d 项，失败 %d 项" % (ck.passed, ck.failed))
    print("临时输出：%s" % tmpdir)
    return 0 if ck.failed == 0 else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)