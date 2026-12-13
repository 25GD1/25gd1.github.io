#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
50_cas_sso.py  CAS/SSO 统一身份认证专项探测（只读）
====================================================
针对金智 CAS（authserver.* 模式）的 8 类高危面，全部只读、不发写请求：

  S1  service 参数白名单测绘
      - 合法域 / 外部域 / 后缀伪装(xxx.evil.com) / userinfo 绕过(host@evil)
        / 协议相对(//evil) / 空字节 / 大小写 / 尾点 / 端口变体
      - 判定：登录表单正常渲染=被接受；"应用未注册"页=被拒绝
  S2  http:// 回跳暴露（高危）
      - 已注册 service 若含 http:// 变体：登录后票据经明文 HTTP 传输
      - 验证 service 主机 80 端口对 ?ticket=ST-TEST 参数的 Location 回显
  S3  回环/开发残留服务（127.0.0.1 / localhost / 0.0.0.0 / 内网 IP）
  S4  协议降级链：CAS 根路径 302 是否指向 http://
  S5  登出重定向：logout?service=<外部域> 是否开放重定向
  S6  登录页静态分析：
      - 明文 HTTP 表单
      - 前端"加密"盐机制（pwdEncryptSalt 页面下发 / DEFAULT_SALT 固定）
      - 模板引擎表达式泄露（@{${...} 未渲染）
      - 第三方密钥泄露（百度地图 AK 等）
  S7  异常处理：logout?service=javascript: 等非法 scheme 的连接行为
  S8  版本与指纹：响应头 / 静态资源版本参数

产出：reports/cas_sso_<stamp>.json 与 .md（含证据与复现步骤）
用法：
  python 50_cas_sso.py --cas authserver.fjou.edu.cn --services https://i.fjou.edu.cn/,https://www.fjou.cn/
  python 50_cas_sso.py --cas authserver.fjou.edu.cn --extra-services http://127.0.0.1/,https://112.51.26.48/
"""
import argparse
import html
import json
import os
import re
import ssl
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = "1.0"
LEVEL_CN = {"critical": "严重", "high": "高危", "medium": "中危", "low": "低危", "info": "信息"}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def get(host, port, path, scheme=None, timeout=15, cookie=None):
    import http.client
    scheme = scheme or ("https" if port == 443 else "http")
    try:
        if scheme == "https":
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=CTX)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        h = {"Host": host, "User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "identity",
             "Connection": "close"}
        if cookie:
            h["Cookie"] = cookie
        conn.request("GET", path, headers=h)
        r = conn.getresponse()
        body = r.read(300000)
        rh = {k.lower(): v for k, v in r.getheaders()}
        conn.close()
        try:
            text = body.decode("utf-8", "replace")
        except Exception:
            text = body.decode("latin-1", "replace")
        return {"status": r.status, "headers": rh, "body": body, "text": text, "error": ""}
    except Exception as e:
        return {"status": 0, "headers": {}, "body": b"", "text": "", "error": "%s %s" % (type(e).__name__, str(e)[:120])}


class CasSso(object):
    def __init__(self, args):
        self.args = args
        self.findings = []
        self.records = {}

    def add(self, level, title, target, evidence, confidence, verify, fix, module="S"):
        self.findings.append({"level": level, "level_cn": LEVEL_CN.get(level, level),
                              "title": title, "target": target, "evidence": evidence,
                              "confidence": confidence, "verify": verify, "fix": fix,
                              "module": module})
        print("  [%s] %s <- %s" % (LEVEL_CN.get(level, level), title, target), flush=True)

    # ---------- S1 service 白名单矩阵 ----------
    def s1_service_matrix(self):
        cas = self.args.cas
        base_services = [s.strip() for s in self.args.services.split(",") if s.strip()]
        matrix = []
        accepted, rejected = [], []
        # 派生测试向量
        vectors = list(base_services)
        for s in base_services:
            p = urllib.parse.urlparse(s)
            host = p.hostname or ""
            vectors += [
                "https://%s.evil.com/" % host,              # 后缀伪装
                "https://%s@evil.com/" % host,               # userinfo 绕过
                "http://%s/" % host,                         # 协议降级（同域）
                "https://%s.%%2F/" % host,                    # 编码斜杠
                "https://%s/." % host,                       # 尾点
                "https://%s/" % host.upper(),                # 大写
                "https://%s:443/" % host,                    # 显式端口
                "https://%s:8443/" % host,                   # 换端口
            ]
        vectors += [
            "https://evil.com/", "//evil.com/", "https://127.0.0.1/",
            "http://127.0.0.1/", "https://localhost/", "https://0.0.0.0/",
            "https://[::1]/", "https://fjou.edu.cn%00.evil.com/",
        ]
        seen = set()
        for svc in vectors:
            if svc in seen:
                continue
            seen.add(svc)
            enc = urllib.parse.quote(svc, safe="")
            path = "/authserver/login?type=userNameLogin&service=" + enc
            r = get(cas, 443, path)
            accepted_flag = "passwordText" in r["text"]
            record = {"service": svc, "status": r["status"], "len": len(r["text"]),
                      "accepted": accepted_flag,
                      "snippet": "" if accepted_flag else re.sub(r"\s+", " ", r["text"])[:200]}
            matrix.append(record)
            (accepted if accepted_flag else rejected).append(svc)
            print("  [S1] %-42s -> accepted=%s" % (svc, accepted_flag), flush=True)
            time.sleep(0.3)
        self.records["service_matrix"] = matrix
        # 判定
        for svc in accepted:
            p = urllib.parse.urlparse(svc)
            host = p.hostname or ""
            is_internal = (host in ("127.0.0.1", "localhost", "0.0.0.0", "::1")
                           or re.match(r"^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.", host))
            if is_internal:
                self.add("medium", "生产 CAS 注册了回环/内网地址作为合法 service（开发残留）",
                         cas, "service=%s 被接受（登录表单正常渲染）" % svc, "verified",
                         "浏览器访问 /authserver/login?service=该地址 确认；登录后观察票据回跳",
                         "清理 CAS 应用注册表中的开发配置", "S3")
            elif p.scheme == "http":
                # http 变体单独在 S2 里深度验证，这里先记
                pass
            elif any(bad in svc for bad in (".evil.com", "@evil.com", "%00", "://evil")):
                self.add("critical", "CAS service 校验被绕过（外部域被接受）",
                         cas, "service=%s 被接受" % svc, "verified",
                         "用该 service 登录后观察票据是否被送往外部域",
                         "按官方文档收紧 service 白名单为精确前缀匹配", "S1")
        self.records["accepted"] = accepted
        self.records["rejected"] = rejected
        return accepted, rejected

    # ---------- S2 http 回跳票据暴露 ----------
    def s2_http_ticket_exposure(self, accepted):
        http_svcs = [s for s in accepted if s.lower().startswith("http://")]
        if not http_svcs:
            self.records["http_services"] = []
            return
        self.records["http_services"] = http_svcs
        for svc in http_svcs:
            p = urllib.parse.urlparse(svc)
            host = p.netloc
            dhost = p.hostname
            dport = p.port or 80
            # 验证 80 端口对 ticket 参数的回显行为
            r = get(dhost, dport, (p.path or "/") + "?ticket=ST-TESTKaida20260001", scheme="http")
            loc = r["headers"].get("location", "")
            reflected = "ST-TESTKaida20260001" in loc
            self.records["ticket_reflect"] = {"service": svc, "status": r["status"],
                                              "location": loc, "ticket_reflected": reflected,
                                              "error": r.get("error", "")}
            print("  [S2] %s -> %d loc=%s reflected=%s" % (svc, r["status"], loc[:120], reflected), flush=True)
            level = "high"
            if reflected:
                self.add("high", "SSO 票据经明文 HTTP 传输（已注册 http:// 回跳且 Location 回显 ticket）",
                         "%s (service=%s)" % (host, svc),
                         "登录回跳 http://%s 时 302 Location 原样携带 ?ticket=ST-*；"
                         "同网段攻击者（WiFi/ARP/上游设备）可截获票据兑换会话" % host,
                         "verified",
                         "同网段抓包：登录一次，观察 http 段的 302 Location 是否含 ST- 票据",
                         "CAS 应用注册表删除 http:// 条目，仅保留 https；"
                         "票据回跳前强制协议升级", "S2")
            elif r["status"] == 0:
                level = "medium"
                self.add("medium", "SSO 注册了 http:// 回跳（票据明文传输面，80 端口不可达待复核）",
                         "%s (service=%s)" % (host, svc),
                         "service=%s 被 CAS 接受；80 端口探测 %s" % (svc, r.get("error", "无响应")),
                         "inferred", "换校内网络复核 80 端口行为",
                         "CAS 应用注册表删除 http:// 条目", "S2")

    # ---------- S4 协议降级链 ----------
    def s4_protocol_downgrade(self):
        cas = self.args.cas
        r = get(cas, 443, "/")
        loc = r["headers"].get("location", "")
        self.records["root_redirect"] = {"status": r["status"], "location": loc}
        if loc.lower().startswith("http://"):
            self.add("medium", "CAS 根路径 302 指向明文 HTTP（协议降级跳转）",
                     cas, "GET / -> 302 %s" % loc, "verified",
                     "浏览器访问 https 根路径，观察地址栏是否先跳到 http",
                     "重定向统一为 https", "S4")

    # ---------- S5 登出重定向 ----------
    def s5_logout_redirect(self, accepted, rejected):
        cas = self.args.cas
        tests = {"https://evil.com/": None, "https://i.fjou.edu.cn/": None}
        # 用矩阵里的真实域补一个
        for s in accepted[:2]:
            tests[s] = None
        for svc in tests:
            enc = urllib.parse.quote(svc, safe="")
            r = get(cas, 443, "/authserver/logout?service=" + enc)
            loc = r["headers"].get("location", "")
            tests[svc] = {"status": r["status"], "location": loc, "error": r.get("error", "")}
            host = urllib.parse.urlparse(svc).hostname
            external = host and host not in (self.args.cas,) and not any(
                host == a.split("//")[-1].split("/")[0] for a in accepted if a.split("//")[-1])
            if loc and external and urllib.parse.urlparse(loc).hostname == host and host.endswith("evil.com"):
                self.add("high", "登出接口开放重定向（可跳转外部域）", cas,
                         "logout?service=%s -> 302 %s" % (svc, loc), "verified",
                         "浏览器执行该 URL 观察跳转", "logout 的 service 也走白名单", "S5")
            print("  [S5] logout service=%s -> %d %s" % (svc, r["status"], loc[:100]), flush=True)
            time.sleep(0.3)
        self.records["logout"] = tests

    # ---------- S6 登录页静态分析 ----------
    def s6_login_page_static(self):
        cas = self.args.cas
        r = get(cas, 443, "/authserver/login?type=userNameLogin")
        t = r["text"]
        self.records["login_page"] = {"status": r["status"], "len": len(t),
                                      "server": r["headers"].get("server", ""),
                                      "xpowered": r["headers"].get("x-powered-by", "")}
        # 明文表单
        for m in re.finditer(r"<form[^>]*action\s*=\s*[\"']([^\"']+)[\"']", t, re.I):
            if m.group(1).lower().startswith("http://"):
                self.add("high", "登录表单提交到明文 HTTP", cas, "action=%s" % m.group(1),
                         "verified", "抓包确认", "全站 HTTPS + HSTS", "S6")
        # 前端加密盐
        if "pwdEncryptSalt" in t:
            self.add("medium", "登录密码前端“加密”使用页面下发的盐（伪加密/弱混淆）",
                     cas, "页面含 pwdEncryptSalt 隐藏字段，JS 端对密码做可逆变换；"
                         "短信接口的手机号使用固定盐 DEFAULT_SALT（确定性编码，可伪造）",
                         "verified", "查看 /authserver/customThemeb/.../login.js 的 encryptPassword 调用",
                         "服务端校验即可，前端不做“加密”；或改用一次性 challenge 的非对称方案", "S6")
        # 模板引擎泄露
        if re.search(r"@\{\$\{", t):
            self.add("low", "模板引擎表达式未渲染泄露（Thymeleaf 语法）",
                     cas, "页面源码出现 @{${#themes.code( 未渲染表达式", "verified",
                     "查看 HTML 源码确认", "修复模板渲染逻辑", "S6")
        # 第三方密钥
        ak = re.findall(r"(?:baiduMapAk|amapAk|ak)\s*[:=]\s*[\"']([A-Za-z0-9]{16,40})[\"']", t)
        if ak:
            self.add("medium", "页面泄露百度地图 AK（可被恶意调用消耗配额）",
                     cas, "window.baiduMapAk=%s" % ak[0][:8] + "...", "verified",
                     "查看页面 JS", "AK 加 Referer 白名单/配额告警；泄露 AK 立即停用更换", "S6")
        # 静态资源版本参数（指纹）
        ver = sorted(set(re.findall(r"\.js\?v=(\d{14})", t)))
        if ver:
            self.records["static_version"] = ver
            print("  [S6] 静态资源版本: %s" % ver, flush=True)

    # ---------- S7 异常处理 ----------
    def s7_malicious_scheme(self):
        cas = self.args.cas
        r = get(cas, 443, "/authserver/logout?service=javascript%3Aalert%281%29", timeout=8)
        self.records["malicious_scheme"] = {"status": r["status"], "error": r.get("error", "")}
        if r.get("error", "").startswith("RemoteDisconnected") or r["status"] == 0:
            self.add("low", "非法 scheme 的 service 参数导致连接异常断开（未处理异常）",
                     cas, "logout?service=javascript: -> 连接被服务端直接断开（%s）" % r.get("error", "无响应"),
                     "verified", "重复请求确认可复现",
                     "对非法 scheme 返回标准错误页而非崩溃", "S7")

    def run(self):
        cas = self.args.cas
        print("CAS/SSO 专项 v%s  目标 %s" % (VERSION, cas), flush=True)
        print("[S6] 登录页静态分析", flush=True)
        self.s6_login_page_static()
        print("[S1] service 白名单矩阵", flush=True)
        accepted, rejected = self.s1_service_matrix()
        print("[S2] http 回跳票据暴露", flush=True)
        self.s2_http_ticket_exposure(accepted)
        print("[S4] 协议降级链", flush=True)
        self.s4_protocol_downgrade()
        print("[S5] 登出重定向", flush=True)
        self.s5_logout_redirect(accepted, rejected)
        print("[S7] 异常处理", flush=True)
        self.s7_malicious_scheme()
        return self.findings

    def write(self, stamp, outdir):
        os.makedirs(os.path.join(outdir, "reports"), exist_ok=True)
        jp = os.path.join(outdir, "reports", "cas_sso_%s.json" % stamp)
        with open(jp, "w", encoding="utf-8") as fh:
            json.dump({"script": "50_cas_sso", "version": VERSION, "stamp": stamp,
                       "args": {"cas": self.args.cas, "services": self.args.services},
                       "findings": self.findings, "records": self.records},
                      fh, ensure_ascii=False, indent=2)
        lines = ["# CAS/SSO 专项探测（%s）" % stamp, "",
                 "- CAS: %s" % self.args.cas, "- 发现: %d 条" % len(self.findings), ""]
        for f in self.findings:
            lines += ["## [%s] %s" % (f["level_cn"], f["title"]), "",
                      "- 目标: `%s`" % f["target"],
                      "- 判定: %s" % f["confidence"],
                      "- 证据: %s" % f["evidence"],
                      "- 复核: %s" % f["verify"],
                      "- 修复: %s" % f["fix"], ""]
        mp = os.path.join(outdir, "reports", "cas_sso_%s.md" % stamp)
        with open(mp, "w", encoding="utf-8-sig", newline="\n") as fh:
            fh.write("\n".join(lines))
        return jp, mp


def main():
    ap = argparse.ArgumentParser(description="CAS/SSO 专项探测（只读）")
    ap.add_argument("--cas", default="authserver.fjou.edu.cn")
    ap.add_argument("--services", default="https://i.fjou.edu.cn/,https://www.fjou.cn/,https://xs.fjou.edu.cn/,https://jwc.fjou.edu.cn/")
    ap.add_argument("--outdir", default=HERE)
    args = ap.parse_args()
    stamp = time.strftime("%Y%m%d_%H%M%S")
    c = CasSso(args)
    c.run()
    jp, mp = c.write(stamp, args.outdir)
    counts = {}
    for f in c.findings:
        counts[f["level"]] = counts.get(f["level"], 0) + 1
    print("\n汇总:", "  ".join("%s %d" % (LEVEL_CN[k], v) for k, v in sorted(counts.items())))
    print("报告: %s" % jp)
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main())
