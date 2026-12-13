#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
10_recon.py —— 开大（福建开放大学）授权范围内 Web 暴露面侦察 v1.3（实时显示 + 可视化报告）

新增：
  - 被动模式 --passive：只访问公开数据源（证书透明度 / 反向 DNS / 网页档案馆），
    完全不接触目标服务器。适配"公网可上网、目标服务器对外封端口"的情形。
  - 十个检测模块：未授权暴露面、目录穿越、CORS、HTTP 方法、目录列表、
    敏感信息提取、备份衍生名、邮件域安全、CNAME 接管、WAF/CDN 识别。

用法：
  python 10_recon.py --passive --deep
  python 10_recon.py --ports 443,80,8080
  python 10_recon.py --proxy 127.0.0.1:7890
  python 10_recon.py --dry-run
"""

import argparse
import datetime
import html
import http.client
import json
import os
import random
import re
import socket
import ssl
import string
import subprocess
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

try:
    from ui import UI
except Exception:
    UI = None

VERSION = "2.3"

DEFAULT_TARGETS = ["www.fjou.cn", "www.fjrtvu.cn", "bank.fjou.cn", "sso.fjrtvu.cn"]
DEFAULT_MAIN_IP = "218.66.49.68"

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0",
]

SENSITIVE_PATHS = [
    ".git/config", ".git/HEAD", ".svn/entries", ".svn/wc.db", ".hg/hgrc",
    "www.zip", "www.rar", "wwwroot.zip", "web.zip", "site.zip", "backup.zip",
    "bak.zip", "htdocs.zip", "db.sql", "dump.sql", "backup.sql", "data.sql",
    "web.config.bak", "config.bak", "config.php.bak", "index.jsp.bak", "index.php.bak",
    "WEB-INF/web.xml", "WEB-INF/classes/", "crossdomain.xml", "phpinfo.php",
    "info.php", "test.jsp", ".env", ".env.bak", ".DS_Store", "robots.txt", "sitemap.xml",
    ".well-known/security.txt", "admin/", "manage/", "login.jsp", "login.php",
    "cms/", "cms/h/", "console", "upload/", "uploads/", "backup/", "old/", "test/",
    "editor/", "ueditor/", "fckeditor/", "ewebeditor/", "kindeditor/",
    "phpmyadmin/", "pma/", "webstat/", "count/",
]

EXPOSURE_PATHS = [
    ("actuator", "Spring Boot Actuator 根", "high", "Spring Boot"),
    ("actuator/env", "Actuator env 环境变量", "critical", "Spring Boot"),
    ("actuator/health", "Actuator health", "low", "Spring Boot"),
    ("actuator/mappings", "Actuator mappings", "medium", "Spring Boot"),
    ("actuator/beans", "Actuator beans", "medium", "Spring Boot"),
    ("actuator/heapdump", "Actuator heapdump 堆转储", "critical", "Spring Boot"),
    ("swagger-ui.html", "Swagger UI", "medium", "Swagger"),
    ("swagger-ui/index.html", "Swagger UI 新版", "medium", "Swagger"),
    ("v2/api-docs", "Swagger v2 api-docs", "medium", "Swagger"),
    ("v3/api-docs", "OpenAPI v3 api-docs", "medium", "Swagger"),
    ("swagger-resources", "Swagger resources", "low", "Swagger"),
    ("doc.html", "Knife4j 文档", "medium", "Knife4j"),
    ("druid/index.html", "Druid 监控台", "high", "Druid"),
    ("druid/websession.html", "Druid 会话监控", "high", "Druid"),
    ("nacos/", "Nacos 控制台", "critical", "Nacos"),
    ("nacos/v1/auth/users", "Nacos 用户接口", "critical", "Nacos"),
    ("eureka/", "Eureka 注册中心", "medium", "Eureka"),
    ("consul/ui/", "Consul UI", "high", "Consul"),
    ("apollo/", "Apollo 配置中心", "high", "Apollo"),
    ("jenkins/", "Jenkins", "high", "Jenkins"),
    ("jenkins/login", "Jenkins 登录", "medium", "Jenkins"),
    ("manager/html", "Tomcat Manager", "critical", "Tomcat"),
    ("host-manager/html", "Tomcat Host Manager", "high", "Tomcat"),
    ("console/login/LoginForm.jsp", "Weblogic 控制台", "critical", "Weblogic"),
    ("jmx-console/", "JBoss JMX Console", "critical", "JBoss"),
    ("web-console/", "JBoss Web Console", "high", "JBoss"),
    ("minio/", "MinIO 控制台", "high", "MinIO"),
    ("minio/login", "MinIO 登录", "medium", "MinIO"),
    ("solr/", "Solr 管理台", "high", "Solr"),
    ("_cat/indices", "Elasticsearch 索引列表", "critical", "Elasticsearch"),
    ("_cluster/health", "Elasticsearch 集群状态", "high", "Elasticsearch"),
    ("app/kibana", "Kibana", "medium", "Kibana"),
    ("login", "Grafana 登录", "low", "Grafana"),
    ("zabbix/", "Zabbix", "high", "Zabbix"),
    ("gitlab/", "GitLab", "high", "GitLab"),
    ("users/sign_in", "GitLab 登录", "low", "GitLab"),
    ("confluence/", "Confluence", "high", "Confluence"),
    ("wiki/", "Wiki", "low", "Wiki"),
    ("server-status", "Apache server-status", "medium", "Apache"),
    ("nginx_status", "Nginx stub_status", "medium", "Nginx"),
    ("metrics", "Prometheus metrics", "medium", "Prometheus"),
    ("api/", "API 根路径", "low", "API"),
    ("graphql", "GraphQL 端点", "medium", "GraphQL"),
]

BACKUP_SUFFIXES = [".bak", ".rar", ".zip", ".7z", ".tar.gz", ".old", ".swp", ".save",
                   ".tmp", ".copy", ".orig", "~", ".1"]

DIRLIST_SIGNATURE = re.compile(r"<title>\s*(Index of|Directory listing)", re.I)
DIRLIST_SIGNATURE2 = re.compile(r"<h1>\s*Index of\s*/", re.I)

WAF_SIGNATURES = [
    ("server", r"(cloudflare|akamai|safedog|yunsuo|yundun|360wzws|wangzhan\.360|tengine)", "CDN/WAF 中间层"),
    ("x-powered-by", r"(waf|safedog)", "WAF 标识"),
    ("set-cookie", r"(safedog|yunsuo|__jsluid|acw_tc|wzws)", "WAF Cookie"),
    ("x-protected-by", r".", "防护设备标识头"),
    ("x-waf-status", r".", "WAF 状态头"),
]
WAF_BODY_SIGNATURES = [
    (r"(安全狗|云锁|玄武盾|网站卫士|访问被拒绝|Request blocked|Access Denied|412 Precondition)", "拦截页特征"),
]

INFO_PATTERNS = [
    (re.compile(r"\b(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b"), "内网 IP 地址", "low"),
    (re.compile(r"(?i)(jdbc:(?:mysql|oracle|sqlserver|postgresql)://[^\s\"'<>]{6,120})"), "JDBC 连接串", "high"),
    (re.compile(r"(?i)((?:mongodb|redis|amqp)://[^\s\"'<>]{6,120})"), "中间件连接串", "high"),
    (re.compile(r"(?i)(?:password|passwd|pwd)\s*[=:]\s*[\"']([^\"'\s]{6,40})[\"']"), "疑似口令明文", "high"),
    (re.compile(r"(?i)(?:access[_-]?key|secret[_-]?key|app[_-]?secret|api[_-]?key)[\"'\s:=]{1,4}([A-Za-z0-9/+]{16,64})"), "疑似 AK/SK", "high"),
    (re.compile(r"(?i)-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"), "私钥块", "critical"),
    (re.compile(r"\b1[3-9]\d{9}\b"), "手机号", "low"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]{2,}"), "邮箱地址", "low"),
    (re.compile(r"(?i)struts.{0,40}?(2\.\d\.\d+)"), "Struts2 版本号", "medium"),
]

TRAVERSAL_PARAMS = ["file", "filename", "path", "url", "download", "attach", "attachment",
                    "doc", "img", "src", "include", "page", "template", "view", "load",
                    "read", "open", "resource", "dir", "folder"]
TRAVERSAL_PAYLOADS = ["../../../../etc/passwd", "..%2f..%2f..%2f..%2fetc%2fpasswd",
                      "..\\..\\..\\..\\windows\\win.ini", "/etc/passwd", "C:\\Windows\\win.ini"]
TRAVERSAL_MARKERS = ["root:x:0:0", "[extensions]", "[fonts]", "daemon:x:", "bin/bash"]

DANGEROUS_METHODS = ["PUT", "DELETE", "TRACE", "PATCH", "PROPFIND"]

TAKEOVER_SUFFIXES = ["cloudfront.net", "herokuapp.com", "github.io", "azurewebsites.net",
                     "trafficmanager.net", "s3.amazonaws.com", "aliyuncs.com", "cos.ap-",
                     "qiniucdn.com", "myqcloud.com", "bcebos.com", "netlify.app",
                     "vercel.app", "readthedocs.io", "statuspage.io"]

LEVEL_CN = {"critical": "严重", "high": "高危", "medium": "中危", "low": "低危", "info": "信息"}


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



def stamp_now():
    return datetime.datetime.now().strftime("%Y%m%d_%H%M%S")


def resolve_host(host, timeout=8.0):
    """带超时的 DNS 解析。getaddrinfo 本身不可中断，放进线程里等结果，避免卡住界面。"""
    box = {}

    def work():
        try:
            box["infos"] = socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)
        except Exception as exc:
            box["error"] = exc

    th = threading.Thread(target=work, daemon=True)
    th.start()
    th.join(timeout)
    if th.is_alive():
        return [], "DNS 解析超时（%.0f 秒，可能是校内专用 DNS 或网络受限）" % timeout
    if "error" in box:
        return [], str(box["error"])
    return sorted({i[4][0] for i in box.get("infos", [])}), ""


def rand_str(n=12):
    alphabet = string.ascii_lowercase + string.digits
    return "".join(random.choice(alphabet) for _ in range(n))


def read_text_lines(path):
    """多编码回退读取文本，兼容记事本存成 ANSI(GBK) 或 UTF-8 带 BOM 的清单文件。"""
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            with open(path, "r", encoding=enc) as fh:
                return fh.read().splitlines()
        except UnicodeDecodeError:
            continue
        except OSError:
            return []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read().splitlines()
    except OSError:
        return []


class Logger(object):
    def __init__(self, path, echo=True):
        self.path = path
        self.lock = threading.Lock()
        self.echo = echo
        self.fh = open(path, "a", encoding="utf-8-sig")

    def log(self, msg, echo=None):
        line = "[%s] %s" % (datetime.datetime.now().strftime("%H:%M:%S"), msg)
        with self.lock:
            try:
                self.fh.write(line + "\n")
                self.fh.flush()
            except Exception:
                pass
            show = self.echo if echo is None else echo
            if show:
                print(line)

    def close(self):
        try:
            self.fh.close()
        except Exception:
            pass


class Limiter(object):
    """每 Host 的最小请求间隔；等待放在锁外，并发不被压成串行。"""

    def __init__(self, qps):
        self.gap = (1.0 / qps) if qps and qps > 0 else 0.0
        self.last = {}
        self.lock = threading.Lock()

    def wait(self, key):
        if self.gap <= 0:
            return
        with self.lock:
            now = time.time()
            due = self.last.get(key, 0.0) + self.gap
            sleep_for = max(0.0, due - now)
            self.last[key] = max(now, due)
        if sleep_for > 0:
            time.sleep(sleep_for)


class Response(object):
    __slots__ = ("url", "status", "reason", "headers", "body", "elapsed", "error")

    def __init__(self, url, status=0, reason="", headers=None, body=b"", elapsed=0.0, error=None):
        self.url = url
        self.status = status
        self.reason = reason
        self.headers = headers or {}
        self.body = body
        self.elapsed = elapsed
        self.error = error

    @property
    def text(self):
        enc = "utf-8"
        m = re.search(r"charset=([\w\-]+)", (self.headers.get("content-type") or ""), re.I)
        if m:
            enc = m.group(1)
        try:
            return self.body.decode(enc, errors="replace")
        except Exception:
            return self.body.decode("utf-8", errors="replace")

    @property
    def length(self):
        cl = self.headers.get("content-length")
        if cl and cl.isdigit():
            return int(cl)
        return len(self.body)

    @property
    def title(self):
        m = re.search(r"<title[^>]*>(.*?)</title>", self.text, re.S | re.I)
        if not m:
            return ""
        return html.unescape(re.sub(r"\s+", " ", m.group(1))).strip()[:120]


class HttpClient(object):
    def __init__(self, timeout=12.0, qps=2.0, proxy=None, insecure=True, max_bytes=200000,
                 retry=1, fail_fast=True, fail_threshold=3):
        self.fail_streak = 0
        self.aborted = False
        self.fail_fast = fail_fast
        self.fail_threshold = fail_threshold
        self.timeout = timeout
        self.limiter = Limiter(qps)
        self.proxy = proxy
        self.insecure = insecure
        self.max_bytes = max_bytes
        self.retry = retry
        self.stats = {"requests": 0, "errors": 0, "retried": 0}

    def _ctx(self):
        ctx = ssl.create_default_context()
        if self.insecure:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        try:
            ctx.set_ciphers("DEFAULT@SECLEVEL=1")
        except Exception:
            pass
        return ctx

    def _note_result(self, status):
        """连续失败计数：目标整体不可达时立刻停手，避免几百次空等超时。"""
        if status == 0:
            self.fail_streak += 1
            if self.fail_fast and self.fail_streak >= self.fail_threshold:
                self.aborted = True
        else:
            self.fail_streak = 0

    def request(self, scheme, host, path="/", port=None, host_header=None, headers=None,
                method="GET", force_ip=None, timeout=None, retry=None, body=None):
        if self.aborted:
            return Response("", 0, "", {}, b"", 0.0, "aborted: 目标连续不可达，本轮已中止")
        attempts = self.retry if retry is None else max(0, int(retry))
        attempt = 0
        last = None
        while attempt <= attempts:
            last = self._request_once(scheme, host, path, port, host_header, headers,
                                      method, force_ip, timeout, body)
            self._note_result(last.status)
            if last.status != 0:
                return last
            err = (last.error or "").lower()
            if ("timed out" in err or "timeout" in err) and attempt < attempts:
                attempt += 1
                self.stats["retried"] += 1
                time.sleep(1.0)
                continue
            return last
        return last

    def _request_once(self, scheme, host, path, port, host_header, headers, method, force_ip,
                      timeout, body=None):
        port = port or (443 if scheme == "https" else 80)
        hh = host_header or host
        conn_host = force_ip or host
        url = "%s://%s%s%s" % (scheme, host, ("" if port in (80, 443) else ":%d" % port), path)
        timeout = timeout or self.timeout
        self.limiter.wait(hh)
        start = time.time()
        conn = None
        try:
            if scheme == "https":
                ctx = self._ctx()
                if self.proxy:
                    conn = http.client.HTTPSConnection(self.proxy[0], self.proxy[1],
                                                       timeout=timeout, context=ctx)
                    conn.set_tunnel(hh, port)
                else:
                    sock = socket.create_connection((conn_host, port), timeout=timeout)
                    try:
                        wrapped = ctx.wrap_socket(sock, server_hostname=hh)
                    except Exception:
                        sock.close()
                        raise
                    conn = http.client.HTTPSConnection(hh, port, timeout=timeout, context=ctx)
                    conn.sock = wrapped
            else:
                if self.proxy:
                    conn = http.client.HTTPConnection(self.proxy[0], self.proxy[1], timeout=timeout)
                    path = "http://%s%s" % (conn_host, path)
                else:
                    conn = http.client.HTTPConnection(conn_host, port, timeout=timeout)

            conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
            try:
                host_val = hh if re.match(r"^[\d\.]+$", hh) else hh.encode("idna").decode("ascii")
            except Exception:
                host_val = hh
            conn.putheader("Host", host_val)
            conn.putheader("User-Agent", random.choice(USER_AGENTS))
            conn.putheader("Accept", "*/*")
            conn.putheader("Accept-Encoding", "identity")
            conn.putheader("Connection", "close")
            for k, v in (headers or {}).items():
                conn.putheader(k, v)
            if body is not None:
                conn.putheader("Content-Length", str(len(body)))
            conn.endheaders(body if body is not None else None)
            raw = conn.getresponse()
            body = raw.read(self.max_bytes)
            hdrs = {}
            for k, v in raw.getheaders():
                hdrs[k.lower()] = v
            elapsed = round((time.time() - start) * 1000, 1)
            self.stats["requests"] += 1
            return Response(url, raw.status, raw.reason, hdrs, body, elapsed)
        except Exception as exc:
            self.stats["errors"] += 1
            return Response(url, 0, "", {}, b"", round((time.time() - start) * 1000, 1),
                            "%s: %s" % (type(exc).__name__, exc))
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass


class Finding(object):
    def __init__(self, level, title, target, evidence, confidence, verify, fix, module):
        self.level = level
        self.title = title
        self.target = target
        self.evidence = evidence
        self.confidence = confidence
        self.verify = verify
        self.fix = fix
        self.module = module

    def as_dict(self):
        return {"level": self.level, "level_cn": LEVEL_CN.get(self.level, self.level),
                "title": self.title, "target": self.target, "evidence": self.evidence,
                "confidence": self.confidence, "verify": self.verify,
                "fix": self.fix, "module": self.module}


class Recon(object):
    def __init__(self, args, log):
        self.args = args
        self.log = log
        self.findings = []
        self.records = {"targets": [], "tls": [], "fingerprints": [], "paths": [],
                        "vsb": [], "headers": [], "host_enum": [], "links": [],
                        "exposure": [], "traversal": [], "cors": [], "methods": [],
                        "dirlist": [], "info_leak": [], "backup": [], "mail": [],
                        "cname": [], "waf": [], "passive": {}, "modules": {}}
        self.evidence_dir = args.evidence_dir
        self.client = HttpClient(timeout=args.timeout, qps=args.qps,
                                 proxy=getattr(args, "proxy_tuple", None),
                                 insecure=args.insecure, max_bytes=args.max_bytes)
        self.breakers = {}
        self.ui = None
        if UI is not None:
            self.ui = UI(color=False if getattr(args, "no_color", False) else None)

    def add(self, level, title, target, evidence, confidence="inferred", verify="", fix="", module=""):
        f = Finding(level, title, target, evidence, confidence, verify, fix, module)
        self.findings.append(f)
        self.log.log("[%s] %s | %s" % (LEVEL_CN.get(level, level), title, target))
        if self.ui is not None:
            self.ui.hit(level, title, target)
        return f

    def save_evidence(self, name, content):
        try:
            safe = re.sub(r"[^\w\.\-]", "_", name)[:120]
            path = os.path.join(self.evidence_dir, safe)
            with open(path, "wb") as fh:
                fh.write(content if isinstance(content, bytes) else content.encode("utf-8", "replace"))
            return safe
        except Exception as exc:
            self.log.log("证据写入失败 %s: %s" % (name, exc))
            return ""

    def scheme_for(self, port):
        return "https" if port in (443, 8443) else "http"

    def live_fingerprint(self, target, port):
        for fp in self.records["fingerprints"]:
            if fp["target"] == target and fp["port"] == port:
                return fp
        return None

    def m1_resolve(self):
        self.log.log("=== M1 资产解析 ===")
        for target in self.args.targets:
            item = {"host": target, "ips": [], "error": ""}
            ips, err = resolve_host(target, timeout=float(getattr(self.args, "dns_timeout", 8.0)))
            item["ips"] = ips
            if not ips:
                item["error"] = err
                if self.args.force_ip:
                    item["ips"] = [self.args.force_ip]
                    item["error"] += " (已用 --force-ip 兜底)"
            self.records["targets"].append(item)
            self.log.log("  %-26s -> %s %s" % (target, ",".join(item["ips"]) or "-", item["error"]))
            if not item["ips"]:
                self.add("medium", "目标域名解析失败（可能仅限校内 DNS）", target,
                         "getaddrinfo 失败: %s" % item["error"], "verified",
                         "用 --passive 走公开数据源；或在校内 DNS 环境重跑；或 --force-ip",
                         "核对 DNS 解析策略", "M1")
        self.records["modules"]["M1"] = "done"

    def m1b_tls(self):
        self.log.log("=== M1b TLS 证书 ===")
        for target in self.args.targets:
            for port in [p for p in self.args.ports if p in (443, 8443)]:
                rec = {"host": target, "port": port}
                try:
                    ctx = ssl.create_default_context()
                    ctx.check_hostname = False
                    ctx.verify_mode = ssl.CERT_NONE
                    with socket.create_connection((target, port), timeout=self.args.timeout) as sock:
                        with ctx.wrap_socket(sock, server_hostname=target) as ssock:
                            rec["version"] = ssock.version()
                            rec["cipher"] = (ssock.cipher() or ["-"])[0]
                            der = ssock.getpeercert(binary_form=True)
                            if der:
                                rec["cert_len"] = len(der)
                                stamps = []
                                for t in re.findall(rb"(\d{12}|\d{14})Z", der)[:4]:
                                    s = t.decode("ascii")
                                    if len(s) == 12:
                                        stamps.append("20%s-%s-%s" % (s[0:2], s[2:4], s[4:6]))
                                    else:
                                        stamps.append("%s-%s-%s" % (s[0:4], s[4:6], s[6:8]))
                                rec["cert_times"] = sorted(set(stamps))
                                names = set()
                                for blob in re.findall(rb"[a-z0-9\*][a-z0-9\-\.\*]{3,60}", der):
                                    try:
                                        text = blob.decode("ascii")
                                    except Exception:
                                        continue
                                    if "." in text and re.match(r"^[a-z0-9\*][a-z0-9\-\.\*]*\.[a-z]{2,}$", text):
                                        names.add(text)
                                rec["sans"] = sorted(names)[:40]
                    self.records["tls"].append(rec)
                    self.log.log("  %s:%d TLS=%s 证书时间=%s SAN=%d" % (
                        target, port, rec.get("version"), ",".join(rec.get("cert_times", [])),
                        len(rec.get("sans", []))))
                except Exception as exc:
                    rec["error"] = str(exc)
                    self.records["tls"].append(rec)
                    self.log.log("  %s:%d TLS 失败: %s" % (target, port, exc))
        self.records["modules"]["M1b"] = "done"

    def m2_fingerprint(self):
        self.log.log("=== M2 指纹识别 ===")
        for target in self.args.targets:
            for port in self.args.ports:
                try:
                    self.fingerprint(target, port)
                except Exception as exc:
                    self.log.log("  指纹异常 %s:%d %s" % (target, port, exc))
        self.records["modules"]["M2"] = "done"

    def fingerprint(self, target, port):
        scheme = self.scheme_for(port)
        resp = self.client.request(scheme, target, "/", port=port, force_ip=self.args.force_ip)
        text = resp.text
        markers = []
        for probe, label in [("con_g.jsp", "con_g.jsp 新闻详情页"),
                             ("/system/resource/", "system/resource 静态目录"),
                             ("virtual_attach_file.vsb", "vsb 附件机制"),
                             ("_sitegray", "_sitegray 变灰脚本"),
                             ("index.vsb.css", "vsb 样式表"),
                             ("/upload/article/", "upload/article 上传目录")]:
            if probe in text:
                markers.append(label)
        gen = re.search(r'<meta[^>]+name=["\']generator["\'][^>]+content=["\']([^"\']+)', text, re.I)
        rec = {"target": target, "port": port, "scheme": scheme, "status": resp.status,
               "length": resp.length, "elapsed_ms": resp.elapsed, "title": resp.title,
               "server": resp.headers.get("server", ""),
               "x_powered_by": resp.headers.get("x-powered-by", ""),
               "set_cookie": resp.headers.get("set-cookie", ""),
               "location": resp.headers.get("location", ""),
               "generator": gen.group(1) if gen else "",
               "error": resp.error or "", "vsb_markers": markers}
        self.records["fingerprints"].append(rec)
        self.log.log("  %s:%d status=%s len=%s %.0fms server=%s title=%s vsb=%s" % (
            target, port, rec["status"], rec["length"], rec["elapsed_ms"],
            rec["server"] or "-", (rec["title"] or "-")[:28], ",".join(markers) or "-"))
        if rec["status"] == 0:
            self.add("medium", "目标端口无法建立 HTTP 连接（封禁或超时）", "%s:%d" % (target, port),
                     "错误: %s" % rec["error"], "verified",
                     "① --passive 走公开数据源；② --proxy 走可用代理；③ 换 --ports；"
                     "④ 请信息中心开通测试终端访问；⑤ 脚本放到校内跳板机",
                     "核对出入口策略与端口开放", "M2")
            return rec
        if markers:
            self.add("info", "确认 VSB（维赛）网站群产品特征", "%s:%d" % (target, port),
                     "命中标记: %s" % "; ".join(markers), "verified",
                     "访问 /_sitegray/_sitegray.js 与 /system/resource/ 进一步确认",
                     "记录版本并核对厂商补丁级别", "M2")
        self.detect_waf(target, port, resp)
        return rec

    def detect_waf(self, target, port, resp):
        hits = []
        for hname, pattern, label in WAF_SIGNATURES:
            value = resp.headers.get(hname, "")
            if value and re.search(pattern, value, re.I):
                hits.append("%s=%s(%s)" % (hname, value[:40], label))
        for pattern, label in WAF_BODY_SIGNATURES:
            if re.search(pattern, resp.text[:4000], re.I):
                hits.append("响应正文含%s" % label)
        if hits:
            self.records["waf"].append({"target": target, "port": port, "hits": hits})
            self.log.log("  [WAF/CDN] %s:%d %s" % (target, port, "; ".join(hits)))
            self.add("info", "识别到 CDN 或 WAF 中间层", "%s:%d" % (target, port),
                     "; ".join(hits), "verified",
                     "若后续探测统一返回拦截页，先判断是该层拦截",
                     "记录防护设备并按厂商补丁核对；测试窗口与信息中心报备", "M20")

    def baseline_404(self, target, port):
        resp = self.client.request(self.scheme_for(port), target, "/" + rand_str() + ".html",
                                   port=port, force_ip=self.args.force_ip)
        base = {"status": resp.status, "length": resp.length, "title": resp.title}
        self.log.log("  错误页基线 %s:%d status=%s len=%s title=%s" % (
            target, port, base["status"], base["length"], (base["title"] or "-")[:24]))
        return base

    @staticmethod
    def looks_same(resp, base):
        if resp.status != base["status"]:
            return False
        if abs(resp.length - base["length"]) <= 64:
            return True
        return bool(base["title"]) and resp.title == base["title"]

    def _track(self, target, port, resp):
        """连续超时熔断：WAF 限速时请求会大批超时，继续打只会更久、更容易被封。"""
        key = "%s:%d" % (target, port)
        st = self.breakers.setdefault(key, {"timeouts": 0, "tripped": False})
        if resp.status == 0:
            st["timeouts"] += 1
        else:
            st["timeouts"] = 0
        limit = int(getattr(self.args, "max_timeouts", 8))
        if st["timeouts"] >= limit and not st["tripped"]:
            st["tripped"] = True
            self.log.log("  [熔断] %s 连续 %d 次超时，停止对它的后续探测" % (key, st["timeouts"]))
            if self.ui is not None:
                self.ui.warn("%s 连续 %d 次超时，判定被限速/封禁，跳过剩余探测" % (key, st["timeouts"]))
            level = getattr(self.args, "timeout_level", "low")
            if level not in ("info", "low", "medium"):
                level = "low"
            self.add(level, "探测被提前中断：连续超时 %d 次" % st["timeouts"], key,
                     "连续 %d 次请求无响应，后续字典探测已跳过；"
                     "成因可能是 WAF 限速、临时封禁、链路抖动或本地网络" % st["timeouts"],
                     "inferred",
                     "换时段、降 --qps 复测：若间歇出现即本地/链路问题，"
                     "若稳定在特定请求量后出现即防护策略",
                     "无需修复漏洞；如确属 WAF 限速策略，记录为环境约束", "M4")
        return st["tripped"]

    def _tripped(self, target, port):
        key = "%s:%d" % (target, port)
        return bool(self.breakers.get(key, {}).get("tripped"))

    def usable_endpoints(self):
        """只保留真正能取到内容的 目标×端口；403/301 这类没有内容基线，
        继续跑字典只会产生垃圾判定和成堆失败请求。"""
        combos = []
        skipped = []
        for target in self.args.targets:
            for port in self.args.ports:
                fp = self.live_fingerprint(target, port)
                if not fp or fp["status"] == 0:
                    skipped.append("%s:%d 无响应" % (target, port))
                    continue
                if fp["status"] in (301, 302, 401, 403, 407):
                    skipped.append("%s:%d HTTP %s 无内容基线" % (target, port, fp["status"]))
                    continue
                combos.append((target, port))
        if skipped and self.ui is not None:
            for note in skipped:
                self.ui.note("跳过 %s" % note)
        self.log.log("  可用组合 %d 个，跳过 %d 个" % (len(combos), len(skipped)))
        return combos

    def m4_sensitive_paths(self):
        self.log.log("=== M4 敏感路径探测（预算 %d 条） ===" % self.args.max_paths)
        paths = SENSITIVE_PATHS[: self.args.max_paths]
        combos = self.usable_endpoints()
        if not combos:
            self.log.log("  没有可用组合，M4 结束")
            self.records["modules"]["M4"] = "skipped"
            return
        total = len(combos) * len(paths)
        state = {"done": 0}
        lock = threading.Lock()
        for target, port in combos:
            base = self.baseline_404(target, port)
            if base["status"] == 0:
                continue
            self.probe_paths(target, port, self.scheme_for(port), paths, base, state, total, lock)
        self.records["modules"]["M4"] = "done"

    def probe_paths(self, target, port, scheme, paths, base, state, total, lock):
        def worker(path):
            if self._tripped(target, port):
                return
            resp = self.client.request(scheme, target, "/" + path, port=port,
                                       force_ip=self.args.force_ip, retry=0)
            self._track(target, port, resp)
            with lock:
                self.records["paths"].append({
                    "target": target, "port": port, "path": "/" + path,
                    "status": resp.status, "length": resp.length,
                    "title": resp.title[:60], "elapsed_ms": resp.elapsed, "error": resp.error or ""})
                state["done"] += 1
                done_now = state["done"]
                hit_now = len(self.findings)
            if self.ui is not None:
                self.ui.progress(done_now, total, "命中 %d" % hit_now)
            if resp.status == 0:
                return
            if resp.status in (401, 403):
                self.log.log("  [受保护] %s:%d %s -> %d" % (target, port, path, resp.status))
                return
            if resp.status in (200, 206) and not self.looks_same(resp, base):
                saved = self.save_evidence("%s_%d_%s.html" % (
                    target.replace(".", "_"), port, re.sub(r"[^\w\.\-]", "_", path)), resp.body)
                self.log.log("  [命中] %s:%d %s -> %d (%d bytes)" % (target, port, path, resp.status, resp.length))
                level = "high"
                if path in ("robots.txt", "sitemap.xml", ".well-known/security.txt", "crossdomain.xml"):
                    level = "info"
                elif path.endswith("/"):
                    level = "medium"
                self.add(level, "敏感路径可访问: /%s" % path, "%s:%d%s" % (target, port, "/" + path),
                         "HTTP %d，长度 %d，标题『%s』，证据 %s" % (
                             resp.status, resp.length, (resp.title or "-")[:40], saved or "未保存"),
                         "verified", "浏览器打开确认内容归属；对照错误页基线排除伪 200",
                         "源码/备份删除并轮换密钥；后台收敛内网；目录加鉴权", "M4")
            elif resp.status not in (301, 302, 404):
                self.log.log("  [关注] %s:%d %s -> %d" % (target, port, path, resp.status))

        with ThreadPoolExecutor(max_workers=self.args.concurrency) as pool:
            list(pool.map(worker, paths))

    def m5_vsb(self):
        self.log.log("=== M5 VSB 专项 ===")
        checks = [("/_sitegray/_sitegray.js", "VSB 变灰脚本（产品确认）", "info"),
                  ("/system/resource/code/auth/ipauth.htm", "IP 认证组件页面", "low"),
                  ("/system/resource/smalledit/smalledit.htm", "内置富文本编辑器入口", "medium"),
                  ("/hytg_login.jsp", "会员投稿/通行证登录入口", "medium"),
                  ("/system/resource/code/news/click/dynclicks.jsp", "点击计数接口（历史注入点）", "high"),
                  ("/system/resource/code/news/click/dynid.jsp", "点击计数接口 dynid", "high"),
                  ("/system/resource/code/medialist.jsp", "媒体列表接口", "medium"),
                  ("/searchrvs.jsp", "全站检索接口", "medium"),
                  ("/nmbgcx.jsp", "内部检索接口", "medium")]
        for target in self.args.targets:
            for port in self.args.ports:
                fp = self.live_fingerprint(target, port)
                if not fp or fp["status"] == 0:
                    continue
                scheme = self.scheme_for(port)
                for path, title, level in checks:
                    resp = self.client.request(scheme, target, path, port=port, force_ip=self.args.force_ip)
                    body = resp.text[:800]
                    hit = (resp.status in (200, 206) and resp.length > 0
                           and "无法找到" not in body and "页面不存在" not in body
                           and not body.strip().startswith("404"))
                    self.records["vsb"].append({"target": target, "port": port, "path": path,
                                                "status": resp.status, "length": resp.length, "hit": hit})
                    self.log.log("  %s:%d %-52s -> %d %s" % (target, port, path, resp.status, "命中" if hit else ""))
                    if hit:
                        self.add(level, title + " 可访问", "%s:%d%s" % (target, port, path),
                                 "HTTP %d，长度 %d" % (resp.status, resp.length),
                                 "verified" if level == "info" else "inferred",
                                 "存在性确认；注入判定交给 M6 布尔对照",
                                 "按厂商补丁升级；接口前加 WAF；上传目录禁脚本执行", "M5")
        self.records["modules"]["M5"] = "done"

    def m6_injection(self):
        self.log.log("=== M6 布尔对照（只读，成对条件差异） ===")
        for target in self.args.targets:
            for port in self.args.ports:
                fp = self.live_fingerprint(target, port)
                if not fp or fp["status"] == 0:
                    continue
                self.probe_conjsp(target, port, self.scheme_for(port))
        self.records["modules"]["M6"] = "done"

    def probe_conjsp(self, target, port, scheme):
        base_path = "/con_g.jsp?urltype=news.NewsContentUrl&wbtreeid=1327&wbnewsid=%s"
        probes = [("原值", "14257"), ("单引号", "14257%27"),
                  ("布尔真", "14257%20and%201=1"), ("布尔假", "14257%20and%201=2"),
                  ("算术真", "14257%20and%202%3E1")]
        results = []
        for label, value in probes:
            resp = self.client.request(scheme, target, base_path % value, port=port, force_ip=self.args.force_ip)
            results.append((label, resp.status, resp.length))
            self.log.log("  %s:%d con_g.jsp [%s] -> %s len=%s" % (target, port, label, resp.status, resp.length))
        ok = [r for r in results if r[1] in (200, 206)]
        if len(ok) < 3:
            self.log.log("  con_g.jsp 无有效响应，跳过布尔对照")
            return
        d = dict((r[0], r) for r in results)
        t_len, f_len = d["布尔真"][2], d["布尔假"][2]
        pair_diff = abs(t_len - f_len) >= 32 or d["布尔真"][1] != d["布尔假"][1]
        quote_diff = abs(d["单引号"][2] - d["原值"][2]) >= 32 or d["单引号"][1] != d["原值"][1]
        self.records["vsb"].append({"target": target, "port": port, "path": "con_g.jsp",
                                    "bool_pair": {"true": t_len, "false": f_len},
                                    "quote_delta": quote_diff, "bool_delta": pair_diff})
        if pair_diff and quote_diff:
            self.add("high", "con_g.jsp 参数疑似 SQL 注入（布尔条件响应差异）",
                     "%s:%d%s" % (target, port, "/con_g.jsp"),
                     "真 %d / 假 %d / 引号 %d / 原值 %d" % (t_len, f_len, d["单引号"][2], d["原值"][2]),
                     "inferred", "固定同一 wbnewsid 重复 5 次采样确认差异稳定；排除缓存与随机位",
                     "参数化查询改造；WAF 拦截 /system/resource/code/ 与 con_g.jsp", "M6")
        elif pair_diff or quote_diff:
            self.add("medium", "con_g.jsp 参数响应存在差异（待复核）",
                     "%s:%d%s" % (target, port, "/con_g.jsp"),
                     "真 %d / 假 %d / 引号 %d / 原值 %d" % (t_len, f_len, d["单引号"][2], d["原值"][2]),
                     "inferred", "重复采样确认稳定性；排除页面随机内容",
                     "参数化与 WAF", "M6")

    def m7_headers(self):
        self.log.log("=== M7 安全响应头与 Cookie 属性 ===")
        must = [("strict-transport-security", "HSTS"), ("content-security-policy", "CSP"),
                ("x-frame-options", "X-Frame-Options"),
                ("x-content-type-options", "X-Content-Type-Options"),
                ("referrer-policy", "Referrer-Policy"),
                ("permissions-policy", "Permissions-Policy")]
        for target in self.args.targets:
            for port in [p for p in self.args.ports if p in (443, 8443)] or self.args.ports[:1]:
                resp = self.client.request(self.scheme_for(port), target, "/", port=port,
                                           force_ip=self.args.force_ip)
                if resp.status == 0:
                    continue
                missing = [cn for key, cn in must if key not in resp.headers]
                cookie = resp.headers.get("set-cookie", "")
                cookie_issues = []
                if cookie:
                    low = cookie.lower()
                    for token, label in (("secure", "缺 Secure"), ("httponly", "缺 HttpOnly"),
                                         ("samesite", "缺 SameSite")):
                        if token not in low:
                            cookie_issues.append(label)
                self.records["headers"].append({"target": target, "port": port, "missing": missing,
                                                "cookie": cookie[:160], "cookie_issues": cookie_issues})
                self.log.log("  %s:%d 缺失头=%s Cookie问题=%s" % (
                    target, port, ",".join(missing) or "-", ",".join(cookie_issues) or "-"))
                if missing:
                    self.add("medium", "缺少安全响应头: " + ",".join(missing), "%s:%d" % (target, port),
                             "未出现: %s" % ", ".join(missing), "verified",
                             "对照同产品其他站点，判断全局缺失还是单站遗漏",
                             "补齐 HSTS/CSP/XFO/XCTO/Referrer-Policy；HSTS ≥15552000 秒", "M7")
                if cookie_issues:
                    self.add("medium", "会话 Cookie 安全属性缺失: " + ",".join(cookie_issues),
                             "%s:%d" % (target, port), "Set-Cookie: %s" % cookie[:120], "verified",
                             "抓取登录前后 Set-Cookie 对比", "统一加 Secure/HttpOnly/SameSite=Lax", "M7")
        self.records["modules"]["M7"] = "done"

    def m8_host_enum(self):
        if not self.args.host_enum:
            self.records["modules"]["M8"] = "skipped"
            return
        self.log.log("=== M8 Host 头枚举（固定 IP 换 Host） ===")
        if not self.args.targets:
            self.log.log("  目标列表为空，跳过")
            self.records["modules"]["M8"] = "skipped"
            return
        ip = self.args.force_ip or DEFAULT_MAIN_IP
        hosts = self.load_hosts()
        if not hosts:
            self.records["modules"]["M8"] = "skipped"
            return
        for port in self.args.ports:
            for host in hosts[: self.args.max_hosts]:
                resp = self.client.request(self.scheme_for(port), ip, "/", port=port,
                                           host_header=host, force_ip=ip)
                if resp.status == 0:
                    continue
                self.records["host_enum"].append({"ip": ip, "port": port, "host": host,
                                                  "status": resp.status, "length": resp.length,
                                                  "title": resp.title[:50]})
                if resp.status in (200, 401, 403) and resp.length > 0:
                    self.log.log("  %s:%d Host=%-32s -> %d len=%d %s" % (
                        ip, port, host, resp.status, resp.length, (resp.title or "-")[:26]))
        self.records["modules"]["M8"] = "done"

    def load_hosts(self):
        path = self.args.hosts_file
        if not os.path.isabs(path):
            path = os.path.join(os.path.dirname(os.path.abspath(__file__)), path)
        if not os.path.exists(path):
            self.log.log("  子域清单缺失: %s" % path)
            return []
        out = []
        for line in read_text_lines(path):
            line = line.strip()
            if line and not line.startswith("#"):
                out.append(line)
        self.log.log("  载入子域 %d 条" % len(out))
        return out

    def m9_links(self):
        self.log.log("=== M9 首页线索提取 ===")
        for target in self.args.targets:
            port = 443 if 443 in self.args.ports else self.args.ports[0]
            resp = self.client.request(self.scheme_for(port), target, "/", port=port,
                                       force_ip=self.args.force_ip)
            if resp.status == 0:
                continue
            text = resp.text
            hrefs = re.findall(r'(?:href|src|action)="([^"]{1,200})"', text)
            dynamic = sorted(set(re.findall(r'([\w\-]+\.(?:jsp|php|do|action|aspx))\?([^"\'#\s]{1,120})', text)))
            forms = re.findall(r'<form[^>]*action="([^"]*)"', text)
            params = sorted(set(m.group(1) for m in re.finditer(r'[?&]([\w\-]{2,20})=', text)))[:60]
            hosts = set()
            for h in hrefs:
                if h.startswith("http"):
                    net = urllib.parse.urlparse(h).netloc
                    if net:
                        hosts.add(net)
            self.records["links"].append({"target": target, "hrefs": sorted(set(hrefs))[:80],
                                          "dynamic": ["%s?%s" % (a, b) for a, b in dynamic][:60],
                                          "param_names": params, "forms": forms[:30],
                                          "external_hosts": sorted(hosts)[:40]})
            self.log.log("  %s: 链接 %d 动态入口 %d 参数名 %d 表单 %d 外部域 %d" % (
                target, len(set(hrefs)), len(dynamic), len(params), len(forms), len(hosts)))
        self.records["modules"]["M9"] = "done"

    def m10_exposure(self):
        self.log.log("=== M10 未授权暴露面（中间件/管理台/接口） ===")
        combos = self.usable_endpoints()
        if not combos:
            self.records["modules"]["M10"] = "skipped"
            return
        total = len(combos) * len(EXPOSURE_PATHS)
        run_idx = 0
        for target, port in combos:
            scheme = self.scheme_for(port)
            base = self.baseline_404(target, port)
            for path, title, level, product in EXPOSURE_PATHS:
                run_idx += 1
                if self.ui is not None:
                    self.ui.progress(run_idx, total, "%s %s" % (product, path))
                if self._tripped(target, port):
                    continue
                resp = self.client.request(scheme, target, "/" + path, port=port,
                                           force_ip=self.args.force_ip, retry=0)
                self._track(target, port, resp)
                hit = resp.status in (200, 206) and resp.length > 0 and not self.looks_same(resp, base)
                self.records["exposure"].append({"target": target, "port": port, "path": "/" + path,
                                                 "product": product, "status": resp.status,
                                                 "length": resp.length, "title": resp.title[:60],
                                                 "hit": hit})
                if hit:
                    saved = self.save_evidence("%s_%d_%s.html" % (
                        target.replace(".", "_"), port, re.sub(r"[^\w\.\-]", "_", path)), resp.body)
                    self.log.log("  [暴露] %s:%d /%s (%s) -> %d len=%d %s" % (
                        target, port, path, product, resp.status, resp.length, (resp.title or "-")[:24]))
                    self.add(level, "%s 暴露: /%s" % (product, path),
                             "%s:%d%s" % (target, port, "/" + path),
                             "HTTP %d，长度 %d，证据 %s" % (resp.status, resp.length, saved or "未保存"),
                             "verified",
                             "打开确认是否需要认证；actuator/env 与 heapdump 命中即可读配置与内存",
                             "管理面收敛内网或加鉴权；关闭无用 actuator 端点；升级维护版本", "M10")
        self.records["modules"]["M10"] = "done"

    def m11_traversal(self):
        self.log.log("=== M11 目录穿越 / 任意文件读取 ===")
        combos = self.usable_endpoints()
        if not combos:
            self.records["modules"]["M11"] = "skipped"
            return
        params = TRAVERSAL_PARAMS[:12]
        total = len(combos) * len(params)
        run_idx = 0
        for target, port in combos:
            scheme = self.scheme_for(port)
            base = self.baseline_404(target, port)
            done = False
            for param in params:
                if done:
                    break
                run_idx += 1
                if self.ui is not None:
                    self.ui.progress(run_idx, total, "参数 %s" % param)
                for payload in TRAVERSAL_PAYLOADS[:4]:
                    path = "/index.jsp?%s=%s" % (param, payload)
                    resp = self.client.request(scheme, target, path, port=port,
                                               force_ip=self.args.force_ip)
                    marked = [m for m in TRAVERSAL_MARKERS if m in resp.text[:4000]]
                    if resp.status in (200, 206) and marked and not self.looks_same(resp, base):
                        saved = self.save_evidence("%s_%d_traversal_%s.html" % (
                            target.replace(".", "_"), port, param), resp.body)
                        self.records["traversal"].append({"target": target, "port": port,
                                                          "param": param, "payload": payload,
                                                          "marker": marked[0]})
                        self.log.log("  [穿越] %s:%d %s=%s -> %d 标记 %s" % (
                            target, port, param, payload, resp.status, marked[0]))
                        self.add("high", "疑似目录穿越/任意文件读取（%s 参数）" % param,
                                 "%s:%d%s" % (target, port, path),
                                 "响应出现 %s，长度 %d，证据 %s" % (marked[0], resp.length, saved or "未保存"),
                                 "inferred",
                                 "确认内容来自系统文件而非模板文本；换读 /etc/hostname 交叉验证",
                                 "参数白名单校验；用 ID 映射代替路径；读取根目录限制", "M11")
                        done = True
                        break
        self.records["modules"]["M11"] = "done"

    def m12_cors(self):
        self.log.log("=== M12 CORS 配置检查 ===")
        combos = self.usable_endpoints()
        if not combos:
            self.records["modules"]["M12"] = "skipped"
            return
        origins = ["https://evil.example.com", "null"]
        for target, port in combos:
            scheme = self.scheme_for(port)
            for origin in origins:
                resp = self.client.request(scheme, target, "/", port=port,
                                           force_ip=self.args.force_ip,
                                           headers={"Origin": origin})
                acao = resp.headers.get("access-control-allow-origin", "")
                acac = resp.headers.get("access-control-allow-credentials", "")
                self.records["cors"].append({"target": target, "port": port, "origin": origin,
                                             "acao": acao, "acac": acac})
                if resp.status == 0 or not acao:
                    continue
                risky = acao == origin or acao == "*"
                if risky and acac.lower() == "true":
                    self.log.log("  [CORS] %s:%d Origin=%s ACAO=%s ACAC=%s" % (target, port, origin, acao, acac))
                    self.add("high", "CORS 任意源可跨域读取且带凭据", "%s:%d" % (target, port),
                             "Origin: %s -> ACAO: %s, ACAC: %s" % (origin, acao, acac), "verified",
                             "浏览器在第三方页面发带 cookie 的 fetch，观察是否返回响应体",
                             "固定白名单；带凭据时禁止通配或反射 Origin", "M12")
                elif risky:
                    self.log.log("  [CORS] %s:%d Origin=%s ACAO=%s（无凭据）" % (target, port, origin, acao))
                    self.add("medium", "CORS 允许任意源（未带凭据）", "%s:%d" % (target, port),
                             "Origin: %s -> ACAO: %s" % (origin, acao), "verified",
                             "确认接口是否返回用户数据；仅公开静态资源可忽略",
                             "改为白名单校验", "M12")
        self.records["modules"]["M12"] = "done"

    def m13_methods(self):
        self.log.log("=== M13 HTTP 方法检查 ===")
        combos = self.usable_endpoints()
        if not combos:
            self.records["modules"]["M13"] = "skipped"
            return
        for target, port in combos:
            resp = self.client.request(self.scheme_for(port), target, "/", port=port,
                                       method="OPTIONS", force_ip=self.args.force_ip)
            allow = (resp.headers.get("allow", "") + "," +
                     resp.headers.get("access-control-allow-methods", "")).upper()
            self.records["methods"].append({"target": target, "port": port,
                                            "status": resp.status, "allow": allow})
            self.log.log("  %s:%d OPTIONS=%s Allow=%s" % (target, port, resp.status, allow or "-"))
            risky = [m for m in DANGEROUS_METHODS if m in allow]
            if risky:
                self.add("medium", "开放危险 HTTP 方法: " + ",".join(risky), "%s:%d" % (target, port),
                         "Allow: %s" % allow, "verified",
                         "仅用 OPTIONS 观察，不发 PUT/DELETE 实体",
                         "关闭 TRACE/PUT/DELETE；WebDAV 仅必要路径开启并加鉴权", "M13")
        self.records["modules"]["M13"] = "done"

    def m14_dirlist(self):
        self.log.log("=== M14 目录列表检查 ===")
        combos = self.usable_endpoints()
        if not combos:
            self.records["modules"]["M14"] = "skipped"
            return
        dirs = ["upload/", "uploads/", "images/", "static/", "backup/", "temp/", "files/",
                "download/", "attach/", "res/", "cms/", "system/"]
        total = len(combos) * len(dirs)
        run_idx = 0
        for target, port in combos:
            scheme = self.scheme_for(port)
            for d in dirs:
                run_idx += 1
                if self.ui is not None:
                    self.ui.progress(run_idx, total, "目录 /%s" % d)
                if self._tripped(target, port):
                    continue
                resp = self.client.request(scheme, target, "/" + d, port=port,
                                           force_ip=self.args.force_ip, retry=0)
                self._track(target, port, resp)
                if resp.status not in (200, 206):
                    continue
                body = resp.text[:3000]
                if DIRLIST_SIGNATURE.search(body) or DIRLIST_SIGNATURE2.search(body):
                    saved = self.save_evidence("%s_%d_dirlist_%s.html" % (
                        target.replace(".", "_"), port, d.strip("/")), resp.body)
                    self.log.log("  [列目录] %s:%d /%s" % (target, port, d))
                    self.records["dirlist"].append({"target": target, "port": port,
                                                    "dir": "/" + d, "length": resp.length})
                    self.add("medium", "目录列表开放: /%s" % d, "%s:%d/%s" % (target, port, d),
                             "长度 %d，证据 %s" % (resp.length, saved or "未保存"), "verified",
                             "确认目录内是否含备份、源码、日志文件",
                             "关闭 autoindex；目录加鉴权并移出 Web 根", "M14")
        self.records["modules"]["M14"] = "done"

    def m15_info_leak(self):
        self.log.log("=== M15 页面敏感信息提取 ===")
        for target in self.args.targets:
            port = 443 if 443 in self.args.ports else self.args.ports[0]
            resp = self.client.request(self.scheme_for(port), target, "/", port=port,
                                       force_ip=self.args.force_ip)
            if resp.status == 0:
                continue
            text = resp.text
            found = {}
            for pattern, name, level in INFO_PATTERNS:
                for m in pattern.finditer(text):
                    sample = m.group(0)[:80]
                    if name == "邮箱地址" and "example" in sample:
                        continue
                    found.setdefault(name, {"level": level, "samples": []})
                    if len(found[name]["samples"]) < 5 and sample not in found[name]["samples"]:
                        found[name]["samples"].append(sample)
            for name, info in found.items():
                self.records["info_leak"].append({"target": target, "type": name,
                                                  "samples": info["samples"], "level": info["level"]})
                self.log.log("  [信息] %s %s: %s" % (target, name, "; ".join(info["samples"])[:60]))
                self.add(info["level"], "页面泄露%s" % name, "%s:%d" % (target, port),
                         "样例: %s" % "; ".join(info["samples"]), "verified",
                         "核对是否属页面必要展示；内网 IP 与连接串属异常泄露",
                         "清理模板与注释；密钥立即轮换；错误页关闭堆栈", "M15")
        self.records["modules"]["M15"] = "done"

    def m16_backup_derive(self):
        self.log.log("=== M16 备份衍生名探测 ===")
        for target in self.args.targets:
            for port in self.args.ports:
                fp = self.live_fingerprint(target, port)
                if not fp or fp["status"] == 0:
                    continue
                scheme = self.scheme_for(port)
                base = self.baseline_404(target, port)
                candidates = []
                for item in self.records["paths"]:
                    if item["target"] == target and item["port"] == port and item["status"] in (200, 206):
                        name = item["path"].strip("/").split("/")[-1]
                        if name and "." in name:
                            candidates.append(item["path"])
                for path in candidates[:12]:
                    for suffix in BACKUP_SUFFIXES[:8]:
                        probe = path + suffix
                        resp = self.client.request(scheme, target, probe, port=port,
                                                   force_ip=self.args.force_ip)
                        if resp.status in (200, 206) and not self.looks_same(resp, base) and resp.length > 20:
                            saved = self.save_evidence("%s_%d_backup.html" % (
                                target.replace(".", "_"), port), resp.body)
                            self.log.log("  [备份] %s:%d %s -> %d len=%d" % (target, port, probe, resp.status, resp.length))
                            self.records["backup"].append({"target": target, "port": port, "path": probe,
                                                           "status": resp.status, "length": resp.length})
                            self.add("high", "疑似备份/源码文件可下载: %s" % probe,
                                     "%s:%d%s" % (target, port, probe),
                                     "HTTP %d，长度 %d，证据 %s" % (resp.status, resp.length, saved or "未保存"),
                                     "verified", "核对文件头判断类型（zip/rar/sql/源码）",
                                     "备份移出 Web 根并加访问控制", "M16")
        self.records["modules"]["M16"] = "done"

    def m17_mail_dns(self):
        self.log.log("=== M17 邮件域安全（SPF/DMARC） ===")
        domains = set()
        for t in self.args.targets:
            if "." in t:
                root = t.split(".", 1)[1]
                if re.match(r"^[a-z0-9\-\.]+\.[a-z]{2,}$", root, re.I):
                    domains.add(root)
        if self.args.mail_domain:
            domains.add(self.args.mail_domain)
        if not domains:
            self.log.log("  未提供可识别的邮件域（目标为 IP 或无点主机名），跳过 M17，避免误报")
            self.records["modules"]["M17"] = "skipped"
            return
        for domain in sorted(domains):
            rec = {"domain": domain, "spf": "", "dmarc": "", "error": "", "queried": False}
            resp = self.client.request("https", "dns.google", "/resolve?name=%s&type=TXT" % domain, port=443)
            if resp.status == 200:
                rec["queried"] = True
                try:
                    texts = [a.get("data", "").strip('"') for a in json.loads(resp.text).get("Answer", [])
                             if a.get("type") == 16]
                    rec["spf"] = next((t for t in texts if t.lower().startswith("v=spf1")), "")
                except Exception as exc:
                    rec["error"] = str(exc)
            resp2 = self.client.request("https", "dns.google",
                                        "/resolve?name=_dmarc.%s&type=TXT" % domain, port=443)
            if resp2.status == 200:
                rec["queried"] = True
                try:
                    texts2 = [a.get("data", "").strip('"') for a in json.loads(resp2.text).get("Answer", [])
                              if a.get("type") == 16]
                    rec["dmarc"] = next((t for t in texts2 if t.lower().startswith("v=dmarc1")), "")
                except Exception:
                    pass
            self.records["mail"].append(rec)
            self.log.log("  %s SPF=%s DMARC=%s" % (domain, (rec["spf"] or "-")[:50], (rec["dmarc"] or "-")[:50]))
            if not rec["queried"]:
                self.log.log("  TXT 查询不可用，跳过 %s 的邮件判定，避免误报" % domain)
                continue
            if not rec["spf"]:
                self.add("medium", "邮件域缺少 SPF 记录（可被冒名发信）", domain, "TXT 查询无 v=spf1",
                         "verified", "用 dig TXT 复测；确认发信服务商",
                         "发布 SPF 并含全部发信源，结尾 -all", "M17")
            elif "-all" not in rec["spf"]:
                self.add("low", "SPF 未使用严格失败策略（-all）", domain,
                         "SPF: %s" % rec["spf"][:120], "verified",
                         "核对发信源完整性后收紧", "SPF 收尾改 -all", "M17")
            if not rec["dmarc"]:
                self.add("medium", "邮件域缺少 DMARC 记录（钓鱼可直投）", domain,
                         "TXT 查询无 v=dmarc1", "verified", "确认 _dmarc 记录",
                         "发布 DMARC 逐步升到 p=reject", "M17")
        self.records["modules"]["M17"] = "done"

    def m18_cname_takeover(self):
        self.log.log("=== M18 CNAME 接管线索 ===")
        hosts = self.load_hosts() if self.args.host_enum else self.args.targets
        limit = self.args.max_hosts if self.args.host_enum else 20
        for host in hosts[:limit]:
            cname = ""
            try:
                res = subprocess.run(["nslookup", "-type=CNAME", host],
                                     capture_output=True, timeout=8)
                raw = res.stdout or b""
                text_out = ""
                for enc in ("utf-8-sig", "gb18030", "utf-8"):
                    try:
                        text_out = raw.decode(enc)
                        break
                    except UnicodeDecodeError:
                        continue
                found = re.findall(r"canonical name\s*=\s*([^\s]+)", text_out, re.I)
                if found:
                    cname = found[-1].strip().rstrip(".")
            except Exception:
                cname = ""
            if not cname:
                continue
            try:
                resolved = bool(socket.getaddrinfo(host, None))
            except Exception:
                resolved = False
            self.records["cname"].append({"host": host, "cname": cname, "resolved": resolved})
            low = cname.lower()
            third = next((s for s in TAKEOVER_SUFFIXES if s in low), "")
            if third and not resolved:
                self.add("high", "疑似子域接管（CNAME 指向第三方且源站失效）", host,
                         "CNAME -> %s，本机解析无结果" % cname, "inferred",
                         "确认第三方服务是否已注销；浏览器访问看是否显示默认占位页",
                         "删除悬空记录；第三方服务保留期设置；子域变更审计", "M18")
            else:
                self.log.log("  %-40s -> %s%s" % (host, cname, " (第三方)" if third else ""))
        self.records["modules"]["M18"] = "done"

    SOURCE_LABEL = {"crt": "crt.sh 证书透明度", "cs": "CertSpotter 证书日志",
                    "rd": "RapidDNS 反向索引", "wb": "网页档案馆"}

    def pick_sources(self):
        """决定查哪些源：默认 crt+cs+rd，--deep 追加档案馆，--sources 可显式指定。"""
        raw = (getattr(self.args, "sources", "") or "").strip().lower()
        if raw:
            keys = [p.strip() for p in raw.split(",") if p.strip()]
        else:
            keys = ["rd", "cs", "crt"]
            if getattr(self.args, "deep", False):
                keys.append("wb")
        labels = getattr(self, "SOURCE_LABEL", None) or Recon.SOURCE_LABEL
        picked = [k for k in keys if k in labels]
        return picked or ["rd"]

    def _reachable(self, host, port=443, timeout=3.0):
        """TCP 预检，避免对着不可达的境外源白等几十秒。"""
        try:
            with socket.create_connection((host, port), timeout=timeout):
                return True
        except Exception:
            return False

    def _src_crt(self, domain, sub, timeout):
        resp = self.client.request("https", "crt.sh", "/?q=%%25.%s&output=json" % domain,
                                   port=443, timeout=timeout, retry=0)
        if resp.status != 200:
            self.log.log("    crt.sh HTTP %s %s" % (resp.status, (resp.error or "")[:60]))
            return 0
        before = len(sub)
        try:
            for entry in json.loads(resp.text):
                for name in (entry.get("name_value") or "").split("\n"):
                    name = name.strip().lower()
                    if name.endswith(domain) and "*" not in name:
                        sub.add(name)
        except Exception as exc:
            self.log.log("    crt.sh 解析失败: %s" % exc)
        return len(sub) - before

    def _src_cs(self, domain, sub, timeout):
        resp = self.client.request(
            "https", "api.certspotter.com",
            "/v1/issuances?domain=%s&include_subdomains=true&expand=dns_names" % domain,
            port=443, timeout=timeout, retry=0)
        if resp.status != 200:
            self.log.log("    certspotter HTTP %s %s" % (resp.status, (resp.error or "")[:60]))
            return 0
        before = len(sub)
        try:
            for entry in json.loads(resp.text):
                for name in entry.get("dns_names", []) or []:
                    name = name.strip().lower()
                    if name.endswith(domain) and "*" not in name:
                        sub.add(name)
        except Exception as exc:
            self.log.log("    certspotter 解析失败: %s" % exc)
        return len(sub) - before

    def _src_rd(self, domain, sub, timeout):
        resp = self.client.request("https", "rapiddns.io",
                                   "/subdomain/%s?full=1" % domain, port=443,
                                   timeout=timeout, retry=0)
        if resp.status != 200:
            self.log.log("    rapiddns HTTP %s %s" % (resp.status, (resp.error or "")[:60]))
            return 0
        before = len(sub)
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", resp.text, re.S):
            cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
            if len(cells) >= 3:
                host = html.unescape(re.sub(r"<[^>]+>", "", cells[0])).strip().lower()
                if host.endswith(domain) and re.match(r"^[a-z0-9\.\-]+$", host):
                    sub.add(host)
        return len(sub) - before

    def _src_wb(self, domain, urls, timeout):
        resp = self.client.request(
            "https", "web.archive.org",
            "/cdx/search/cdx?url=%s&matchType=domain&output=json&collapse=urlkey"
            "&fl=timestamp,original,statuscode&limit=800" % domain,
            port=443, timeout=timeout, retry=0)
        if resp.status != 200:
            self.log.log("    档案馆 HTTP %s %s" % (resp.status, (resp.error or "")[:60]))
            return 0
        before = len(urls)
        try:
            rows = json.loads(resp.text)
            for r in rows[1:]:
                urls.append({"ts": r[0], "url": r[1], "status": r[2]})
        except Exception as exc:
            self.log.log("    档案馆解析失败: %s" % exc)
        return len(urls) - before

    def m19_passive(self):
        self.log.log("=== M19 被动模式（公开数据源，不接触目标服务器） ===")
        domains = set()
        for t in self.args.targets:
            if "." in t:
                root = t.split(".", 1)[1]
                if re.match(r"^[a-z0-9\-\.]+\.[a-z]{2,}$", root, re.I):
                    domains.add(root)
        if self.args.passive_domain:
            domains.add(self.args.passive_domain)
        if not domains:
            domains = {"fjou.cn"}

        sources = self.pick_sources()
        per = float(getattr(self.args, "source_timeout", 12.0))
        host_of = {"crt": ("crt.sh", 443), "cs": ("api.certspotter.com", 443),
                   "rd": ("rapiddns.io", 443), "wb": ("web.archive.org", 443)}

        if self.ui is not None:
            self.ui.note("数据源：%s　单源超时 %.0f 秒　可随时按 Ctrl+C 中断"
                         % ("、".join(self.SOURCE_LABEL[k] for k in sources), per))

        alive = []
        for key in sources:
            host, port = host_of[key]
            label = self.SOURCE_LABEL[key]
            if self.ui is not None:
                self.ui.note("预检 %s …" % label)
            if self._reachable(host, port, timeout=3.0):
                alive.append(key)
                self.log.log("  预检 %s 可达" % label)
                if self.ui is not None:
                    self.ui.ok("%s 可达" % label)
            else:
                self.log.log("  预检 %s 不可达，跳过" % label)
                if self.ui is not None:
                    self.ui.warn("%s 不可达，已跳过（不等待）" % label)

        if not alive:
            self.log.log("  所有被动数据源均不可达")
            if self.ui is not None:
                self.ui.err("数据源都不可达：检查网络，或改用 --sources rd、或加 --proxy")
            self.add("medium", "被动数据源全部不可达（当前网络受限）", ",".join(sorted(domains)),
                     "预检失败：%s" % ", ".join(self.SOURCE_LABEL[k] for k in sources), "verified",
                     "换网络或使用代理后重跑；也可只用 --sources rd",
                     "无需处置，属网络环境限制", "M19")
            self.records["modules"]["M19"] = "failed"
            return

        result = {}
        total_steps = len(domains) * len(alive)
        step = 0
        for domain in sorted(domains):
            sub = set()
            urls = []
            for key in alive:
                label = self.SOURCE_LABEL[key]
                if self.ui is not None:
                    self.ui.progress(step, total_steps, "正在查询 %s" % label)
                t0 = time.time()
                gained = 0
                tmo = 10.0 if key == "crt" else per
                try:
                    if key == "crt":
                        gained = self._src_crt(domain, sub, tmo)
                    elif key == "cs":
                        gained = self._src_cs(domain, sub, per)
                    elif key == "rd":
                        gained = self._src_rd(domain, sub, per)
                    elif key == "wb":
                        gained = self._src_wb(domain, urls, per)
                except Exception as exc:
                    self.log.log("    %s 异常: %s" % (label, exc))
                cost = time.time() - t0
                step += 1
                if self.ui is not None:
                    self.ui.progress(step, total_steps,
                                     "%s %.1fs 新增 %d" % (label.split()[0], cost, gained))
                self.log.log("    %s 用时 %.1fs，新增 %d，累计 %d" % (label, cost, gained, len(sub)))
            if self.ui is not None:
                self.ui.ok("%s 收集到 %d 个子域" % (domain, len(sub)))
            result[domain] = {"subdomains": sorted(sub), "urls": urls,
                              "sources": [self.SOURCE_LABEL[k] for k in alive]}
            for host in sorted(sub):
                self.log.log("    [+] %s" % host)
            if sub:
                self.add("info", "被动收集到 %d 个 %s 子域" % (len(sub), domain), domain,
                         "来源: %s" % "、".join(self.SOURCE_LABEL[k] for k in alive), "verified",
                         "清单用于主动阶段 --host-enum 或交我校对归属",
                         "建立子域资产台账，未使用的立即下线", "M19")
            hist = set()
            for u in urls:
                p = urllib.parse.urlparse(u["url"]).path
                if p and p != "/":
                    hist.add(p)
            if hist:
                self.add("medium", "档案馆存在 %d 个历史路径（可作主动字典）" % len(hist), domain,
                         "样例: %s" % "; ".join(sorted(hist)[:8]), "verified",
                         "挑后台、接口、上传类路径做定点核对",
                         "清理历史遗留入口与测试页面", "M19")
        self.records["passive"] = result
        self.records["modules"]["M19"] = "done"

    def write_report(self, stamp):
        report_dir = os.path.join(self.args.outdir, "reports")
        payload = {"version": VERSION, "stamp": stamp,
                   "args": {"targets": self.args.targets, "ports": self.args.ports,
                            "force_ip": self.args.force_ip, "proxy": self.args.proxy,
                            "passive": self.args.passive, "max_paths": self.args.max_paths,
                            "qps": self.args.qps, "concurrency": self.args.concurrency},
                   "stats": self.client.stats,
                   "findings": [f.as_dict() for f in self.findings],
                   "records": self.records}
        json_path = os.path.join(report_dir, "recon_%s.json" % stamp)
        with open(json_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)

        lines = ["# 开大 Web 暴露面侦察报告（%s）" % stamp, "", "## 执行参数", "",
                 "- 目标: %s" % ", ".join(self.args.targets),
                 "- 端口: %s" % ",".join(str(p) for p in self.args.ports),
                 "- 固定 IP: %s" % (self.args.force_ip or "未指定"),
                 "- 代理: %s" % (self.args.proxy or "未使用"),
                 "- 模式: %s" % ("被动（公开数据源）" if self.args.passive else "主动"),
                 "- 请求/失败/重试: %d / %d / %d" % (
                     self.client.stats["requests"], self.client.stats["errors"],
                     self.client.stats["retried"]),
                 "", "## 发现汇总", "", "| 等级 | 数量 |", "|---|---|"]
        counter = {}
        for f in self.findings:
            counter[f.level] = counter.get(f.level, 0) + 1
        for lv in ["critical", "high", "medium", "low", "info"]:
            if counter.get(lv):
                lines.append("| %s | %d |" % (LEVEL_CN[lv], counter[lv]))
        lines.append("")
        for lv in ["critical", "high", "medium", "low", "info"]:
            group = [f for f in self.findings if f.level == lv]
            if not group:
                continue
            lines.append("## %s（%d 条）" % (LEVEL_CN[lv], len(group)))
            lines.append("")
            for idx, f in enumerate(group, 1):
                lines.append("### %s-%d %s" % (LEVEL_CN[lv], idx, f.title))
                lines.append("")
                lines.append("- 目标: `%s`" % f.target)
                lines.append("- 判定: %s" % ("已验证" if f.confidence == "verified" else "推断，待复核"))
                lines.append("- 证据: %s" % f.evidence)
                lines.append("- 复核: %s" % f.verify)
                lines.append("- 修复: %s" % f.fix)
                lines.append("- 模块: %s" % f.module)
                lines.append("")
        lines.append("## 资产记录")
        lines.append("")
        lines.append("| 主机 | IP / 说明 |")
        lines.append("|---|---|")
        for t in self.records["targets"]:
            lines.append("| %s | %s %s |" % (t["host"], ",".join(t["ips"]) or "-", t["error"]))
        lines.append("")
        if self.records["fingerprints"]:
            lines.append("| 目标 | 端口 | 状态 | 长度 | 耗时ms | Server | 标题 |")
            lines.append("|---|---|---|---|---|---|---|")
            for r in self.records["fingerprints"]:
                lines.append("| %s | %d | %s | %s | %s | %s | %s |" % (
                    r["target"], r["port"], r["status"], r["length"], r["elapsed_ms"],
                    r["server"] or "-", (r["title"] or "-").replace("|", "/")))
            lines.append("")
        if self.records["passive"]:
            lines.append("## 被动模式结果")
            lines.append("")
            for dom, info in self.records["passive"].items():
                lines.append("- **%s**：子域 %d 个，历史 URL %d 条" % (
                    dom, len(info["subdomains"]), len(info["urls"])))
                lines.append("")
                lines.append("```")
                for s in info["subdomains"][:80]:
                    lines.append(s)
                lines.append("```")
                lines.append("")
        md_path = os.path.join(report_dir, "recon_%s.md" % stamp)
        with open(md_path, "w", encoding="utf-8-sig") as fh:
            fh.write("\n".join(lines))
        return json_path, md_path

    STEPS_ACTIVE = [("M1", "资产解析", "m1_resolve", "DNS 与地址归属"),
                    ("M1b", "TLS 证书", "m1b_tls", "证书时间与 SAN"),
                    ("M2", "指纹识别", "m2_fingerprint", "产品与中间层"),
                    ("M4", "敏感路径", "m4_sensitive_paths", "55 条字典"),
                    ("M5", "VSB 专项", "m5_vsb", "9 个接口"),
                    ("M6", "布尔对照", "m6_injection", "只读成对差异"),
                    ("M7", "安全响应头", "m7_headers", "HSTS / CSP / Cookie"),
                    ("M10", "未授权暴露面", "m10_exposure", "45 条管理面"),
                    ("M11", "目录穿越", "m11_traversal", "参数 x payload"),
                    ("M12", "CORS 配置", "m12_cors", "Origin 反射"),
                    ("M13", "HTTP 方法", "m13_methods", "OPTIONS 探测"),
                    ("M14", "目录列表", "m14_dirlist", "Index of 特征"),
                    ("M15", "敏感信息", "m15_info_leak", "连接串与密钥"),
                    ("M16", "备份衍生名", "m16_backup_derive", "同名备份探测"),
                    ("M17", "邮件域安全", "m17_mail_dns", "SPF / DMARC"),
                    ("M8", "Host 头枚举", "m8_host_enum", "固定 IP 换 Host"),
                    ("M18", "CNAME 接管", "m18_cname_takeover", "悬空记录"),
                    ("M9", "首页线索", "m9_links", "入口与参数名")]

    STEPS_PASSIVE = [("M1", "资产解析", "m1_resolve", "DNS 与地址归属"),
                     ("M19", "被动数据源", "m19_passive", "证书 / 反查 / 档案馆")]

    def run(self):
        plan = self.STEPS_PASSIVE if self.args.passive else self.STEPS_ACTIVE
        total = len(plan)
        if self.ui is not None:
            self.ui.header("开大 Web 暴露面侦察 v" + VERSION,
                           "被动模式 · 不接触目标服务器" if self.args.passive else "主动模式 · 只读探测",
                           "目标 %d 个   端口 %s   限速 %.1f qps   并发 %d" % (
                               len(self.args.targets),
                               ",".join(str(p) for p in self.args.ports),
                               self.args.qps, self.args.concurrency))
        modules = []
        aborted_at = None
        for idx, (code, name, attr, desc) in enumerate(plan, 1):
            if self.client.aborted:
                aborted_at = code
                if self.ui is not None:
                    break
            before = len(self.findings)
            if self.ui is not None:
                self.ui.stage(idx, total, code, name, desc)
            t0 = time.time()
            try:
                getattr(self, attr)()
            except Exception as exc:
                self.log.log("模块异常 %s: %s" % (attr, exc))
                if self.ui is not None:
                    self.ui.err("%s 执行异常：%s" % (code, exc))
            cost = time.time() - t0
            gained = len(self.findings) - before
            modules.append((code, name, cost, gained))
            if self.ui is not None:
                self.ui.stage_done(gained)
        if self.client.aborted:
            aborted_at = aborted_at or "中途"
            self.log.log("本轮中止：目标连续 %d 次不可达（停在 %s 之前）"
                         % (self.client.fail_streak, aborted_at))
            self.add("info", "本轮中止：目标连续不可达", ",".join(self.args.targets),
                     "连续失败 %d 次后判定不可达，停在 %s；已发请求 %d 次、失败 %d 次" % (
                         self.client.fail_streak, aborted_at,
                         self.client.stats["requests"], self.client.stats["errors"]),
                     "verified",
                     "等 15-30 分钟解封后，用 --qps 0.5 --concurrency 1 只测 443 重跑；"
                     "或换网络出口（手机热点）对比",
                     "如确认是 WAF 限速，记录为环境约束；不需要修复漏洞", "NET")
            if self.ui is not None:
                self.ui.err("目标连续不可达，本轮在 %s 前中止：等解封后用 --qps 0.5 重跑" % aborted_at)
        if self.ui is not None:
            rows = [("严重", sum(1 for f in self.findings if f.level == "critical"), "critical"),
                    ("高危", sum(1 for f in self.findings if f.level == "high"), "high"),
                    ("中危", sum(1 for f in self.findings if f.level == "medium"), "medium"),
                    ("低危", sum(1 for f in self.findings if f.level == "low"), "low"),
                    ("信息", sum(1 for f in self.findings if f.level == "info"), "info")]
            self.ui.summary(rows)
            self.ui.modules(modules)
            self.ui.done(note="请求 %d 次 · 失败 %d · 重试 %d" % (
                self.client.stats["requests"], self.client.stats["errors"],
                self.client.stats["retried"]))
        return self.write_report(stamp_now())


def parse_args(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    parser = argparse.ArgumentParser(description="开大 Web 暴露面侦察 v%s（只读）" % VERSION)
    parser.add_argument("--targets", default=",".join(DEFAULT_TARGETS))
    parser.add_argument("--ports", default="443,80")
    parser.add_argument("--outdir", default=here)
    parser.add_argument("--force-ip", default="")
    parser.add_argument("--proxy", default="")
    parser.add_argument("--passive", action="store_true")
    parser.add_argument("--deep", action="store_true")
    parser.add_argument("--passive-domain", default="")
    parser.add_argument("--mail-domain", default="")
    parser.add_argument("--host-enum", action="store_true")
    parser.add_argument("--hosts-file", default="assets/subdomains.txt")
    parser.add_argument("--max-hosts", type=int, default=80)
    parser.add_argument("--max-paths", type=int, default=len(SENSITIVE_PATHS))
    parser.add_argument("--qps", type=float, default=2.0)
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--max-timeouts", type=int, default=8,
                        help="同一目标连续超时多少次后熔断，默认 8")
    parser.add_argument("--no-fail-fast", action="store_true",
                        help="目标连续不可达时继续硬跑（默认自动中止）")
    parser.add_argument("--fail-threshold", type=int, default=3,
                        help="连续失败多少次判定目标不可达，默认 3")
    parser.add_argument("--timeout-level", default="low",
                        choices=["info", "low", "medium"],
                        help="熔断记录的等级，默认 low（超时属环境因素）")
    parser.add_argument("--timeout", type=float, default=12.0)
    parser.add_argument("--max-bytes", type=int, default=200000)
    parser.add_argument("--insecure", action="store_true", default=True)
    parser.add_argument("--sources", default="",
                        help="被动模式数据源，逗号分隔：crt,cs,rd,wb（默认 crt,cs,rd）")
    parser.add_argument("--source-timeout", type=float, default=12.0,
                        help="单个数据源超时秒数，默认 12")
    parser.add_argument("--dns-timeout", type=float, default=8.0,
                        help="DNS 解析超时秒数，默认 8")
    parser.add_argument("--no-color", action="store_true", help="关闭彩色输出")
    parser.add_argument("--quiet", action="store_true", help="（默认已是静默，保留兼容）")
    parser.add_argument("--verbose", action="store_true", help="控制台同时打印逐条明细")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    args.targets = [t.strip() for t in str(args.targets).split(",") if t.strip()]
    raw_ports = args.ports
    if isinstance(raw_ports, (list, tuple)):
        raw_ports = ",".join(str(x) for x in raw_ports)
    args.ports = []
    for piece in str(raw_ports).split(","):
        piece = piece.strip()
        if not piece:
            continue
        try:
            port = int(piece)
        except ValueError:
            continue
        if 0 < port < 65536 and port not in args.ports:
            args.ports.append(port)
    if not args.ports:
        args.ports = [443, 80]

    args.proxy_tuple = None
    if args.proxy:
        host, _, ptext = args.proxy.partition(":")
        try:
            args.proxy_tuple = (host, int(ptext or 8080))
        except ValueError:
            args.proxy_tuple = (host, 8080)
    args.outdir = os.path.abspath(args.outdir)
    args.logs_dir = os.path.join(args.outdir, "logs")
    args.evidence_dir = os.path.join(args.outdir, "evidence")
    return args


def ensure_dirs(args):
    for d in (args.outdir, args.logs_dir, args.evidence_dir,
              os.path.join(args.outdir, "reports"), os.path.join(args.outdir, "tmp")):
        os.makedirs(d, exist_ok=True)


def main(argv=None):
    safe_stdout()
    args = parse_args(argv)
    ensure_dirs(args)
    log = Logger(os.path.join(args.logs_dir, "recon_%s.log" % stamp_now()),
                 echo=bool(getattr(args, "verbose", False)))
    log.log("开大侦察脚本 v%s 启动" % VERSION)
    log.log("模式: %s | 目标: %s | 端口: %s | 固定IP: %s | 代理: %s" % (
        "被动" if args.passive else "主动", ",".join(args.targets), args.ports,
        args.force_ip or "-", args.proxy or "-"))

    ui = UI(color=False if args.no_color else None) if UI else None

    if args.dry_run:
        log.log("dry-run：仅打印计划，不发起请求")
        plan = (Recon.STEPS_PASSIVE if args.passive else Recon.STEPS_ACTIVE)
        if ui:
            ui.header("开大 Web 暴露面侦察 v%s（演练）" % VERSION,
                      "被动模式" if args.passive else "主动模式",
                      "演练模式：不会发出任何网络请求")
            for i, (code, name, attr, desc) in enumerate(plan, 1):
                ui.w("  %2d. %-4s %-20s %s" % (i, code, name, desc))
            ui.w("")
            ui.ok("共 %d 个模块，参数与目标配置已就绪" % len(plan))
        else:
            for code, name, attr, desc in plan:
                log.log("  计划: %s %s" % (code, name))
        log.close()
        return 0

    recon = Recon(args, log)
    try:
        json_path, md_path = recon.run()
    except KeyboardInterrupt:
        log.log("用户中断，已保留当前结果")
        json_path, md_path = recon.write_report(stamp_now())
    log.log("完成：请求 %d，失败 %d，重试 %d" % (
        recon.client.stats["requests"], recon.client.stats["errors"], recon.client.stats["retried"]))
    log.log("JSON: %s" % json_path)
    log.log("MD  : %s" % md_path)
    log.close()
    print("")
    print("报告已生成：")
    print("  " + json_path)
    print("  " + md_path)
    print("把这两个文件与 logs 下最新日志发给我。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)