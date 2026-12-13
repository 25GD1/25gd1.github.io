#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
00_env_check.py —— 开大安全测试环境自检（Windows 10 / Python 标准库，零第三方依赖）

用途：
    在跑主侦察脚本之前，确认本机是否具备完整执行条件：
    1) Python 版本与编码
    2) 脚本目录写权限（logs / reports / evidence / tmp）
    3) 目标网络连通性（TCP 443 / 80 + TLS 握手）
    4) 系统 DNS 解析能力
    5) 本机时间与时区（证据时间戳需要可信）
    6) 可选外部工具探测（nmap / curl / ffuf，仅报告存在与否）

输出：
    reports/env_report_<时间戳>.json
    reports/env_report_<时间戳>.md
    logs/env_<时间戳>.log

用法：
    python 00_env_check.py
    python 00_env_check.py --targets fjou.cn,fjrtvu.cn --outdir "D:\\桌面\\开大"
"""

import argparse
import datetime
import json
import os
import platform
import socket
import ssl
import subprocess
import sys
import time

VERSION = "2.3"

DEFAULT_TARGETS = [
    "www.fjou.cn",
    "www.fjrtvu.cn",
    "bank.fjou.cn",
    "sso.fjrtvu.cn",
]

SUBDIRS = ["logs", "reports", "evidence", "tmp"]


def now_stamp():
    return datetime.datetime.now().strftime("%Y%m%d_%H%M%S")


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



class Recorder:
    def __init__(self):
        self.items = []

    def add(self, name, ok, detail):
        self.items.append({"check": name, "ok": bool(ok), "detail": str(detail)})
        flag = "PASS" if ok else "FAIL"
        print("[%s] %-28s %s" % (flag, name, detail))

    def failed(self):
        return [i for i in self.items if not i["ok"]]


def run_text(cmd, timeout=8):
    """子进程输出按本地编码安全解码：Windows 中文系统 where/which 输出为 GBK。"""
    try:
        res = subprocess.run(cmd, capture_output=True, timeout=timeout)
    except Exception:
        return -1, ""
    raw = res.stdout or b""
    for enc in ("utf-8-sig", "gb18030", "utf-8"):
        try:
            return res.returncode, raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return res.returncode, raw.decode("utf-8", "replace")


def check_python(rec):
    ver = sys.version_info
    ok = ver >= (3, 7)
    rec.add("python_version", ok, "Python %d.%d.%d (%s)" % (ver[0], ver[1], ver[2], platform.machine()))
    rec.add("platform", True, "%s %s" % (platform.system(), platform.release()))
    enc = "utf-8"
    try:
        "中文编码测试".encode(enc)
        rec.add("utf8_encode", True, "UTF-8 编码可用")
    except Exception as exc:
        rec.add("utf8_encode", False, "UTF-8 编码异常: %s" % exc)


def prepare_dirs(base, rec):
    created = []
    for name in SUBDIRS:
        path = os.path.join(base, name)
        try:
            os.makedirs(path, exist_ok=True)
            probe = os.path.join(path, ".write_probe")
            with open(probe, "w", encoding="utf-8") as fh:
                fh.write("ok")
            os.remove(probe)
            created.append(name)
        except Exception as exc:
            rec.add("dir_" + name, False, "目录不可写: %s" % exc)
            return None
    rec.add("outdir_writable", True, "已准备子目录: %s" % ", ".join(created))
    return True


def check_dns(rec, targets):
    good, bad = [], []
    for host in targets:
        try:
            infos = socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)
            ips = sorted({i[4][0] for i in infos})
            good.append("%s->%s" % (host, ",".join(ips)))
        except Exception:
            bad.append(host)
    ok = bool(good)
    detail = "解析成功 %d 个: %s" % (len(good), "; ".join(good[:4])) if good else "全部解析失败: %s" % ",".join(bad)
    if bad and good:
        detail += " | 失败: %s" % ",".join(bad)
    rec.add("dns_resolve", ok, detail)


def tcp_probe(host, port, timeout=6.0):
    start = time.time()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True, round((time.time() - start) * 1000, 1), ""
    except Exception as exc:
        return False, round((time.time() - start) * 1000, 1), str(exc)


def check_connectivity(rec, targets):
    reachable = []
    for host in targets:
        ok443, ms443, err443 = tcp_probe(host, 443)
        ok80, ms80, err80 = tcp_probe(host, 80)
        if ok443 or ok80:
            reachable.append(host)
            rec.add("tcp_" + host, True, "443=%s(%sms) 80=%s(%sms)" % (ok443, ms443, ok80, ms80))
        else:
            rec.add("tcp_" + host, False, "超时或被拦: 443(%s) 80(%s)" % (err443 or "-", err80 or "-"))
    rec.add("net_reachable", bool(reachable), "可连通目标 %d/%d" % (len(reachable), len(targets)))
    return reachable


def check_tls(rec, hosts):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    any_ok = False
    for host in hosts:
        try:
            with socket.create_connection((host, 443), timeout=8) as sock:
                with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                    cert = ssock.getpeercert() or {}
                    ver = ssock.version()
                    rec.add("tls_" + host, True, "TLS=%s 证书解析=%s" % (ver, bool(cert) or "自签名/未验证"))
                    any_ok = True
                    break
        except Exception as exc:
            rec.add("tls_" + host, False, "TLS 握手失败: %s" % exc)
    rec.add("tls_handshake", any_ok, "至少一个目标 TLS 握手成功" if any_ok else "全部 TLS 握手失败")


def check_encoding(rec):
    """编码专项：控制台代码页、标准输出编码、中文往返写读。"""
    cp = ""
    if os.name == "nt":
        try:
            import ctypes
            cp = str(ctypes.windll.kernel32.GetConsoleOutputCP())
        except Exception:
            cp = "未知"
    else:
        cp = os.environ.get("LANG", "非 Windows")
    out_enc = (getattr(sys.stdout, "encoding", "") or "").lower()
    ok_enc = out_enc in ("utf-8", "utf8", "cp65001", "cp936", "gbk", "gb18030", "utf-8-sig")
    rec.add("console_codepage", True, "代码页 %s，标准输出编码 %s" % (cp or "-", out_enc or "-"))
    rec.add("stdout_encoding", ok_enc, "输出编码 %s %s" % (
        out_enc or "-", "可正常显示中文" if ok_enc else "存在乱码风险，建议先执行 chcp 65001"))

    probe = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tmp", "enc_probe.txt")
    text = "中文编码往返测试：福建开放大学 ㊣ ①②③ éü"
    try:
        with open(probe, "w", encoding="utf-8-sig") as fh:
            fh.write(text)
        with open(probe, "r", encoding="utf-8-sig") as fh:
            back = fh.read()
        os.remove(probe)
        rec.add("utf8_roundtrip", back == text, "中文往返一致" if back == text else "往返内容不一致")
    except Exception as exc:
        rec.add("utf8_roundtrip", False, "往返失败: %s" % exc)

    try:
        print("  控制台中文测试：福建开放大学 ✓ ①②③")
        rec.add("console_cjk_print", True, "已在控制台打印中文样例，若上方显示为方块或乱码见 console_codepage 项")
    except Exception as exc:
        rec.add("console_cjk_print", False, "打印中文失败: %s" % exc)


def check_time(rec):
    local = datetime.datetime.now()
    rec.add("local_time", True, local.strftime("%Y-%m-%d %H:%M:%S") + " 时区偏移 %s 分钟" % (-time.timezone // 60))
    drift = None
    try:
        import urllib.request
        req = urllib.request.Request("http://www.baidu.com", method="HEAD")
        start = time.time()
        with urllib.request.urlopen(req, timeout=8) as resp:
            hdr = resp.headers.get("Date")
        rtt = (time.time() - start) / 2.0
        if hdr:
            server = datetime.datetime.strptime(hdr, "%a, %d %b %Y %H:%M:%S GMT")
            server_local = server + datetime.timedelta(seconds=-time.timezone)
            drift = abs((local - server_local).total_seconds() - rtt)
            rec.add("clock_drift", drift < 300, "与本机外部时间差约 %.0f 秒" % drift)
            return
    except Exception as exc:
        rec.add("clock_drift", True, "外部时间源不可达(%s)，沿用本机时间" % exc)
        return
    rec.add("clock_drift", True, "外部时间头缺失，沿用本机时间")


def check_tools(rec):
    names = ["nmap", "curl", "ffuf", "nuclei", "httpx", "openssl"]
    found = {}
    for name in names:
        path = None
        try:
            rc, txt = run_text(["where", name])
            if rc == 0 and txt.strip():
                path = txt.strip().splitlines()[0]
        except Exception:
            try:
                rc, txt = run_text(["which", name])
                if rc == 0 and txt.strip():
                    path = txt.strip().splitlines()[0]
            except Exception:
                path = None
        found[name] = path
    present = {k: v for k, v in found.items() if v}
    rec.add("external_tools", True, "可用: %s" % (", ".join(sorted(present)) if present else "无（本套脚本仅用标准库，属正常）"))


def write_reports(base, stamp, rec):
    payload = {
        "version": VERSION,
        "stamp": stamp,
        "host": platform.node(),
        "python": sys.version,
        "outdir": base,
        "checks": rec.items,
        "failed": rec.failed(),
    }
    json_path = os.path.join(base, "reports", "env_report_%s.json" % stamp)
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    lines = ["# 环境自检报告", "", "- 时间：%s" % stamp, "- 主机：%s" % platform.node(),
             "- Python：%s" % sys.version.split()[0], "- 目录：%s" % base, ""]
    lines.append("| 检查项 | 结果 | 说明 |")
    lines.append("|---|---|---|")
    for item in rec.items:
        lines.append("| %s | %s | %s |" % (item["check"], "通过" if item["ok"] else "失败", item["detail"].replace("|", "/")))
    failed = rec.failed()
    lines.append("")
    if failed:
        lines.append("## 需要处理的项")
        for item in failed:
            lines.append("- **%s**：%s" % (item["check"], item["detail"]))
    else:
        lines.append("## 结论")
        lines.append("全部检查通过，可以进入 10_recon.py 侦察阶段。")
    md_path = os.path.join(base, "reports", "env_report_%s.md" % stamp)
    with open(md_path, "w", encoding="utf-8-sig") as fh:
        fh.write("\n".join(lines))
    return json_path, md_path


def main():
    safe_stdout()
    parser = argparse.ArgumentParser(description="开大安全测试环境自检")
    parser.add_argument("--outdir", default=os.path.dirname(os.path.abspath(__file__)),
                        help="输出根目录，默认脚本所在目录")
    parser.add_argument("--targets", default=",".join(DEFAULT_TARGETS),
                        help="逗号分隔的待测域名，用于连通性与 DNS 检查")
    args = parser.parse_args()

    base = os.path.abspath(args.outdir)
    targets = [t.strip() for t in args.targets.split(",") if t.strip()]
    stamp = now_stamp()
    rec = Recorder()

    print("=" * 62)
    print("开大安全测试环境自检 v%s" % VERSION)
    print("输出目录: %s" % base)
    print("=" * 62)

    check_python(rec)
    if prepare_dirs(base, rec) is None:
        print("\n目录准备失败，终止。")
        return 2
    check_encoding(rec)
    check_time(rec)
    check_dns(rec, targets)
    reachable = check_connectivity(rec, targets)
    if reachable:
        check_tls(rec, reachable[:2])
    check_tools(rec)

    json_path, md_path = write_reports(base, stamp, rec)
    print("-" * 62)
    print("JSON: %s" % json_path)
    print("MD  : %s" % md_path)
    failed = rec.failed()
    print("-" * 62)
    if failed:
        print("存在 %d 项需处理，详见报告。" % len(failed))
        return 1
    print("全部检查通过，可执行 10_recon.py。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)