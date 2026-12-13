#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
20_analyze.py —— 结果汇总 v1.3

把 recon_*.json 汇总成三份产物：
    1) ai_summary_*.md   给分析方看的摘要（utf-8-sig，记事本可直开）
    2) findings_*.csv    Excel 台账（utf-8-sig，双击不乱码）
    3) report_*.html     单文件可视化报告：暗色主题、等级分布图、搜索 / 筛选 /
                         排序 / 展开全部，离线双击即用，无任何外链依赖

终端同步打印彩色汇总（通过 ui.py）。

用法：
    python 20_analyze.py                 处理最新一份 recon_*.json
    python 20_analyze.py --all           处理全部
    python 20_analyze.py --input 某文件  指定文件
"""

import argparse
import csv
import datetime
import json
import os
import sys

try:
    from ui import UI
except Exception:
    UI = None

VERSION = "2.3"

LEVEL_CN = {"critical": "严重", "high": "高危", "medium": "中危", "low": "低危", "info": "信息"}
LEVEL_ORDER = ["critical", "high", "medium", "low", "info"]
LEVEL_COLOR = {"critical": "#ff4d4f", "high": "#ff7a45", "medium": "#ffc53d",
               "low": "#40a9ff", "info": "#8c9bb5"}


def safe_stdout():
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
                stream.reconfigure(encoding="utf-8", errors="replace")
            elif enc in ("cp936", "gbk", "gb2312", "cp950", "big5", "ms936"):
                stream.reconfigure(errors="replace")
            else:
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def esc(text):
    return (str(text).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def load_reports(outdir, only=None, all_files=False):
    reports = os.path.join(outdir, "reports")
    if not os.path.isdir(reports):
        return []
    if only:
        path = only if os.path.isabs(only) else os.path.join(outdir, only)
        return [path] if os.path.exists(path) else []
    files = sorted(f for f in os.listdir(reports)
                   if f.startswith(("recon_", "deep_", "auth_")) and f.endswith(".json"))
    if not files:
        return []
    if all_files:
        return [os.path.join(reports, f) for f in files]
    return [os.path.join(reports, files[-1])]


def summarize(payload):
    findings = payload.get("findings", []) or []
    counter = dict((lv, 0) for lv in LEVEL_ORDER)
    for f in findings:
        lv = f.get("level", "info")
        counter[lv] = counter.get(lv, 0) + 1
    return findings, counter


def write_md(path, payload, findings, counter, stamp):
    args = payload.get("args", {})
    stats = payload.get("stats", {})
    lines = ["# 侦察结果摘要（给分析方）", "",
             "- 生成时间: %s" % stamp,
             "- 脚本版本: %s" % payload.get("version", "-"),
             "- 模式: %s" % ("被动（公开数据源）" if args.get("passive") else "主动"),
             "- 目标: %s" % ", ".join(args.get("targets", [])),
             "- 端口: %s" % ",".join(str(p) for p in args.get("ports", [])),
             "- 请求/失败/重试: %s / %s / %s" % (stats.get("requests", 0),
                                                stats.get("errors", 0), stats.get("retried", 0)),
             "", "## 等级统计", "",
             "| 等级 | 数量 |", "|---|---|"]
    for lv in LEVEL_ORDER:
        lines.append("| %s | %d |" % (LEVEL_CN[lv], counter.get(lv, 0)))
    lines.append("| 合计 | %d |" % len(findings))
    lines.append("")

    for lv in LEVEL_ORDER:
        group = [f for f in findings if f.get("level") == lv]
        if not group:
            continue
        lines.append("## %s（%d 条）" % (LEVEL_CN[lv], len(group)))
        lines.append("")
        for idx, f in enumerate(group, 1):
            lines.append("### %s-%d %s" % (LEVEL_CN[lv], idx, f.get("title", "")))
            lines.append("")
            lines.append("- 目标: `%s`" % f.get("target", ""))
            lines.append("- 判定: %s" % ("已验证" if f.get("confidence") == "verified" else "推断，待复核"))
            lines.append("- 证据: %s" % f.get("evidence", ""))
            lines.append("- 复核: %s" % f.get("verify", ""))
            lines.append("- 修复: %s" % f.get("fix", ""))
            lines.append("- 模块: %s" % f.get("module", ""))
            lines.append("")

    records = payload.get("records", {})
    lines.append("## 资产记录")
    lines.append("")
    for t in records.get("targets", []) or []:
        lines.append("- %s → %s %s" % (t.get("host", ""),
                                       ",".join(t.get("ips") or []) or "-",
                                       t.get("error", "")))
    lines.append("")
    for fp in records.get("fingerprints", []) or []:
        lines.append("- %s:%s 状态 %s 长度 %s Server %s 标题 %s" % (
            fp.get("target"), fp.get("port"), fp.get("status"), fp.get("length"),
            fp.get("server") or "-", fp.get("title") or "-"))
    lines.append("")
    passive = records.get("passive") or {}
    if passive:
        lines.append("## 被动收集")
        lines.append("")
        for dom, info in passive.items():
            lines.append("### %s（子域 %d 个，历史 URL %d 条）" % (
                dom, len(info.get("subdomains", [])), len(info.get("urls", []))))
            lines.append("")
            for s in info.get("subdomains", [])[:120]:
                lines.append("- %s" % s)
            lines.append("")
    with open(path, "w", encoding="utf-8-sig", newline="\n") as fh:
        fh.write("\n".join(lines))


def write_csv(path, findings):
    cols = ["等级", "标题", "目标", "判定", "证据", "复核建议", "修复建议", "模块"]
    with open(path, "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(cols)
        for f in findings:
            writer.writerow([LEVEL_CN.get(f.get("level"), f.get("level", "")),
                             f.get("title", ""), f.get("target", ""),
                             "已验证" if f.get("confidence") == "verified" else "推断待复核",
                             f.get("evidence", ""), f.get("verify", ""),
                             f.get("fix", ""), f.get("module", "")])


CSS = """
:root{
  --bg:#070b14; --bg2:#0c1424; --panel:rgba(255,255,255,.045);
  --line:rgba(255,255,255,.09); --txt:#e8eefc; --dim:#93a1bb;
  --critical:#ff4d4f; --high:#ff7a45; --medium:#ffc53d; --low:#40a9ff; --info:#8c9bb5;
  --accent:#6d8cff; --accent2:#22d3ee;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  overflow-x:hidden;
  background:radial-gradient(1200px 600px at 12% -10%, #16203a 0%, transparent 60%),
             radial-gradient(900px 500px at 100% 0%, #131a33 0%, transparent 55%),
             var(--bg);
  color:var(--txt);
  font-family:"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",system-ui,-apple-system,sans-serif;
  font-size:15px; line-height:1.65; -webkit-font-smoothing:antialiased;
  padding:0 20px 60px;
}
.wrap{max-width:1180px;margin:0 auto}
.hero{padding:52px 0 26px}
.brand{display:flex;align-items:center;gap:10px;color:var(--dim);font-size:13px;letter-spacing:.14em}
.dot{width:8px;height:8px;border-radius:50%;background:var(--accent2);box-shadow:0 0 12px var(--accent2)}
h1{font-size:clamp(26px,4vw,40px);line-height:1.2;margin:16px 0 8px;font-weight:800;letter-spacing:-.5px;
   background:linear-gradient(100deg,#fff 10%,#9db4ff 55%,#5eead4 100%);
   -webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--dim);margin:0 0 18px;font-size:15px}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:26px}
.pill{border:1px solid var(--line);background:rgba(255,255,255,.03);color:var(--dim);
      padding:5px 12px;border-radius:999px;font-size:12.5px}
.pill b{color:var(--txt);font-weight:600}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.stat{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:18px;
      background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02));
      padding:18px 20px;transition:transform .18s ease,border-color .18s ease}
.stat:hover{transform:translateY(-3px);border-color:rgba(109,140,255,.45)}
.stat .k{color:var(--dim);font-size:12.5px;letter-spacing:.06em}
.stat .v{font-size:34px;font-weight:800;margin-top:6px;font-variant-numeric:tabular-nums}
.stat .bar{position:absolute;left:0;top:0;width:3px;height:100%}
.panel{border:1px solid var(--line);border-radius:22px;background:var(--panel);
       backdrop-filter:blur(14px);padding:24px;margin:20px 0}
.panel h2{font-size:15px;letter-spacing:.1em;color:var(--dim);font-weight:600;margin:0 0 18px;text-transform:uppercase}
.dist{display:grid;grid-template-columns:78px 1fr 48px;gap:10px 14px;align-items:center}
.dist .lb{color:var(--dim);font-size:13px}
.dist .track{height:10px;border-radius:999px;background:rgba(255,255,255,.07);overflow:hidden}
.dist .fill{height:100%;border-radius:999px}
.dist .n{text-align:right;font-variant-numeric:tabular-nums;font-size:13.5px}
.toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:16px}
#q{flex:1 1 260px;min-width:200px;background:rgba(10,16,30,.85);border:1px solid var(--line);
   color:var(--txt);border-radius:12px;padding:11px 14px;font-size:14px;outline:none}
#q:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(109,140,255,.18)}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chip{cursor:pointer;user-select:none;border:1px solid var(--line);background:rgba(255,255,255,.03);
      color:var(--dim);padding:8px 14px;border-radius:999px;font-size:13px;transition:.16s}
.chip:hover{color:var(--txt);border-color:rgba(255,255,255,.22)}
.chip.on{color:#071018;font-weight:700;border-color:transparent}
select{background:rgba(10,16,30,.85);border:1px solid var(--line);color:var(--txt);
       border-radius:12px;padding:10px 12px;font-size:13.5px;outline:none}
.btn{cursor:pointer;border:1px solid var(--line);background:rgba(255,255,255,.05);color:var(--txt);
     padding:9px 14px;border-radius:12px;font-size:13px}
.btn:hover{border-color:var(--accent);color:#fff}
.count{color:var(--dim);font-size:13px;margin:2px 0 14px}
.list{display:flex;flex-direction:column;gap:12px}
.card{border:1px solid var(--line);border-radius:16px;background:rgba(255,255,255,.028);
      padding:0;overflow:hidden;transition:border-color .16s,transform .16s}
.card:hover{border-color:rgba(255,255,255,.2)}
.card>summary{display:flex;gap:12px;align-items:flex-start;padding:15px 18px;cursor:pointer;list-style:none;flex-wrap:wrap}
.card>summary::-webkit-details-marker{display:none}
.tag{flex:0 0 auto;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:7px;color:#0a0f1c;white-space:nowrap}
.tt{font-weight:600;font-size:14.5px}
.tg{color:var(--dim);font-size:12.5px;margin-top:3px;font-family:ui-monospace,Consolas,monospace}
.body{padding:2px 18px 18px;border-top:1px dashed rgba(255,255,255,.1)}
.kv{display:grid;grid-template-columns:74px 1fr;gap:8px 14px;margin-top:14px;font-size:13.5px}
.kv .k{color:var(--dim)}
.kv .v{color:var(--txt);word-break:break-word}
table{width:100%;border-collapse:collapse;font-size:13.5px}
.tw{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 -4px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.07)}
th{color:var(--dim);font-weight:600;font-size:12.5px;letter-spacing:.05em}
td.mono{font-family:ui-monospace,Consolas,monospace;color:#cfe0ff}
.subs{display:flex;flex-wrap:wrap;gap:7px;margin-top:6px}
.subs span{border:1px solid var(--line);border-radius:8px;padding:4px 9px;font-size:12.5px;
           color:#cfe0ff;font-family:ui-monospace,Consolas,monospace}
.empty{color:var(--dim);text-align:center;padding:34px 0}
footer{color:var(--dim);font-size:12.5px;text-align:center;padding:28px 0 0;border-top:1px solid var(--line);margin-top:26px}
@media (max-width:860px){.stats{grid-template-columns:repeat(2,1fr)}}
@media (max-width:560px){.stats{grid-template-columns:repeat(2,1fr)}.stat{padding:14px 16px}.stat .v{font-size:26px}.dist{grid-template-columns:58px 1fr 34px}.dist .n{font-size:12px}.panel{padding:18px}.kv{grid-template-columns:64px 1fr}}
@media print{
  body{background:#fff;color:#111;padding:0}
  h1{color:#111;-webkit-text-fill-color:#111}
  .panel,.stat{border-color:#ddd;background:#fff}
  .toolbar,.chips,.btn,select{display:none}
  .card{break-inside:avoid;border-color:#ddd}
}
"""

JS = r"""
(function(){
  var data = JSON.parse(document.getElementById('payload').textContent || '{}');
  var findings = data.findings || [];
  var levels = ['critical','high','medium','low','info'];
  var names = {critical:'严重',high:'高危',medium:'中危',low:'低危',info:'信息'};
  var colors = {critical:'#ff4d4f',high:'#ff7a45',medium:'#ffc53d',low:'#40a9ff',info:'#8c9bb5'};
  var order = {critical:0,high:1,medium:2,low:3,info:4};

  var state = {q:'', level:'all', module:'all'};
  var q = document.getElementById('q');
  var chips = document.getElementById('chips');
  var sel = document.getElementById('mod');
  var list = document.getElementById('list');
  var count = document.getElementById('count');
  var expandBtn = document.getElementById('expand');
  var expanded = false;

  function esc(s){
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function mkChip(value, label, color){
    var b = document.createElement('span');
    b.className = 'chip' + (value === state.level ? ' on' : '');
    b.textContent = label;
    if (value === state.level && color){ b.style.background = color; }
    b.addEventListener('click', function(){
      state.level = value;
      Array.prototype.forEach.call(chips.children, function(c){ c.className='chip'; c.style.background=''; });
      b.className = 'chip on';
      if (color) b.style.background = color;
      render();
    });
    return b;
  }

  var modSelect = document.getElementById('mod');
  function fillModules(){
    var seen = {};
    findings.forEach(function(f){ if (f.module) seen[f.module] = 1; });
    var keys = Object.keys(seen).sort();
    keys.forEach(function(k){
      var o = document.createElement('option');
      o.value = k; o.textContent = k;
      modSelect.appendChild(o);
    });
  }

  function match(f){
    if (state.level !== 'all' && f.level !== state.level) return false;
    if (state.module !== 'all' && f.module !== state.module) return false;
    if (!state.q) return true;
    var hay = (f.title||'') + ' ' + (f.target||'') + ' ' + (f.evidence||'') + ' ' + (f.module||'');
    return hay.toLowerCase().indexOf(state.q) >= 0;
  }

  function render(){
    var rows = findings.filter(match).sort(function(a,b){
      return (order[a.level] - order[b.level]) || String(a.target).localeCompare(String(b.target));
    });
    list.innerHTML = '';
    if (!rows.length){
      list.innerHTML = '<div class="empty">没有匹配的条目，清空搜索条件试试</div>';
    }
    rows.forEach(function(f, i){
      var d = document.createElement('details');
      d.className = 'card';
      if (expanded) d.open = true;
      var color = colors[f.level] || '#8c9bb5';
      d.innerHTML =
        '<summary>' +
          '<span class="tag" style="background:' + color + '">' + (names[f.level]||f.level) + '</span>' +
          '<span style="flex:1 1 auto">' +
            '<div class="tt">' + esc(f.title) + '</div>' +
            '<div class="tg">' + esc(f.target) + '</div>' +
          '</span>' +
          '<span class="tag" style="background:rgba(255,255,255,.1);color:#cfe0ff">' + esc(f.module||'-') + '</span>' +
        '</summary>' +
        '<div class="body"><div class="kv">' +
          '<div class="k">判定</div><div class="v">' + (f.confidence === 'verified' ? '已验证' : '推断，待复核') + '</div>' +
          '<div class="k">证据</div><div class="v">' + esc(f.evidence) + '</div>' +
          '<div class="k">复核</div><div class="v">' + esc(f.verify) + '</div>' +
          '<div class="k">修复</div><div class="v">' + esc(f.fix) + '</div>' +
        '</div></div>';
      list.appendChild(d);
    });
    count.textContent = '共 ' + findings.length + ' 条，当前显示 ' + rows.length + ' 条';
  }

  q.addEventListener('input', function(e){ state.q = e.target.value.trim().toLowerCase(); render(); });
  modSelect.addEventListener('change', function(e){ state.module = e.target.value; render(); });
  expandBtn.addEventListener('click', function(){
    expanded = !expanded;
    expandBtn.textContent = expanded ? '收起全部' : '展开全部';
    Array.prototype.forEach.call(list.querySelectorAll('details'), function(d){ d.open = expanded; });
  });
  document.addEventListener('keydown', function(e){
    if (e.key === '/' && document.activeElement !== q){ e.preventDefault(); q.focus(); }
    if (e.key === 'Escape' && document.activeElement === q){ q.value=''; state.q=''; q.blur(); render(); }
  });

  chips.appendChild(mkChip('all','全部',null));
  levels.forEach(function(lv){ chips.appendChild(mkChip(lv, names[lv], colors[lv])); });

  fillModules();
  render();
})();
"""


def build_html(payload, findings, counter, stamp):
    args = payload.get("args", {})
    stats = payload.get("stats", {})
    records = payload.get("records", {})
    passive = records.get("passive") or {}
    total = len(findings)
    high_crit = counter.get("critical", 0) + counter.get("high", 0)
    medium = counter.get("medium", 0)
    lowinfo = counter.get("low", 0) + counter.get("info", 0)
    modes = "被动（公开数据源）" if args.get("passive") else "主动（只读探测）"

    dist_rows = []
    max_n = max([counter.get(lv, 0) for lv in LEVEL_ORDER] + [1])
    for lv in LEVEL_ORDER:
        n = counter.get(lv, 0)
        pct = int(round(n / float(max_n) * 100))
        dist_rows.append(
            '<div class="lb">%s</div><div class="track"><div class="fill" style="width:%d%%;background:%s"></div></div>'
            '<div class="n">%d</div>' % (LEVEL_CN[lv], pct, LEVEL_COLOR[lv], n))
    dist_html = "\n".join(dist_rows)

    rows_html = []
    for t in records.get("targets", []) or []:
        rows_html.append("<tr><td class='mono'>%s</td><td class='mono'>%s</td><td>%s</td></tr>" % (
            esc(t.get("host", "")), esc(",".join(t.get("ips") or []) or "-"), esc(t.get("error", ""))))
    if not rows_html:
        rows_html.append("<tr><td colspan='3' style='color:#93a1bb'>无解析记录</td></tr>")

    fp_html = []
    for fp in records.get("fingerprints", []) or []:
        fp_html.append(
            "<tr><td class='mono'>%s:%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>" % (
                esc(fp.get("target")), esc(fp.get("port")), esc(fp.get("status")),
                esc(fp.get("length")), esc(fp.get("server") or "-"),
                esc((fp.get("title") or "-")[:46]), esc(",".join(fp.get("vsb_markers") or []) or "-")))
    if not fp_html:
        fp_html.append("<tr><td colspan='6' style='color:#93a1bb'>无指纹记录</td></tr>")

    passive_html = ""
    if passive:
        blocks = []
        for dom, info in passive.items():
            subs = info.get("subdomains", [])[:150]
            chips = "".join("<span>%s</span>" % esc(s) for s in subs) or "<span>无</span>"
            blocks.append(
                "<div style='margin-top:14px'><div style='color:#93a1bb;font-size:13px'>%s · 子域 %d 个 · 历史 URL %d 条</div>"
                "<div class='subs'>%s</div></div>" % (
                    esc(dom), len(info.get("subdomains", [])), len(info.get("urls", [])), chips))
        passive_html = ("<section class='panel'><h2>被动收集</h2>%s</section>" % "".join(blocks))

    data_json = json.dumps({"findings": findings, "counter": counter}, ensure_ascii=False)
    data_json = data_json.replace("</", "<\\/")

    html_doc = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>开大 Web 暴露面侦察报告 · __STAMP__</title>
<style>__CSS__</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div class="brand"><span class="dot"></span>福建开放大学 · 授权安全测试</div>
    <h1>Web 暴露面侦察报告</h1>
    <p class="sub">fjou.cn / fjou.edu.cn / fjrtvu.cn / fjrtvu.edu.cn　全程只读探测</p>
    <div class="meta">
      <span class="pill">生成时间 <b>__STAMP__</b></span>
      <span class="pill">模式 <b>__MODE__</b></span>
      <span class="pill">目标 <b>__NTARGET__</b></span>
      <span class="pill">端口 <b>__PORTS__</b></span>
      <span class="pill">请求 <b>__REQ__</b> 次</span>
      <span class="pill">失败 <b>__ERR__</b></span>
    </div>
    <div class="stats">
      <div class="stat"><div class="bar" style="background:#6d8cff"></div><div class="k">发现总数</div><div class="v">__TOTAL__</div></div>
      <div class="stat"><div class="bar" style="background:#ff4d4f"></div><div class="k">严重 + 高危</div><div class="v" style="color:#ff7a45">__HIGHC__</div></div>
      <div class="stat"><div class="bar" style="background:#ffc53d"></div><div class="k">中危</div><div class="v" style="color:#ffc53d">__MED__</div></div>
      <div class="stat"><div class="bar" style="background:#40a9ff"></div><div class="k">低危 + 信息</div><div class="v" style="color:#40a9ff">__LOW__</div></div>
    </div>
  </header>

  <section class="panel">
    <h2>等级分布</h2>
    <div class="dist">__DIST__</div>
  </section>

  <section class="panel">
    <h2>发现明细</h2>
    <div class="toolbar">
      <input id="q" placeholder="搜索标题 / 目标 / 证据 / 模块　（按 / 聚焦）">
      <div class="chips" id="chips"></div>
      <select id="mod"><option value="all">全部模块</option></select>
      <button class="btn" id="expand">展开全部</button>
    </div>
    <div class="count" id="count"></div>
    <div class="list" id="list"></div>
  </section>

  <section class="panel">
    <h2>资产解析</h2>
    <div class="tw"><table><thead><tr><th>主机</th><th>IP</th><th>说明</th></tr></thead>
    <tbody>__ROWS__</tbody></table></div>
  </section>

  <section class="panel">
    <h2>指纹与产品</h2>
    <div class="tw"><table><thead><tr><th>目标</th><th>状态</th><th>长度</th><th>Server</th><th>标题</th><th>VSB 特征</th></tr></thead>
    <tbody>__FPS__</tbody></table></div>
  </section>
  __PASSIVE__

  <footer>本报告由本地脚本生成，单文件离线可看　·　发现项均标注复核建议，未做任何写操作</footer>
</div>
<script id="payload" type="application/json">__DATA__</script>
<script>__JS__</script>
</body>
</html>"""

    return (html_doc
            .replace("__CSS__", CSS)
            .replace("__JS__", JS)
            .replace("__DATA__", data_json)
            .replace("__DIST__", dist_html)
            .replace("__ROWS__", "\n".join(rows_html))
            .replace("__FPS__", "\n".join(fp_html))
            .replace("__PASSIVE__", passive_html)
            .replace("__STAMP__", stamp)
            .replace("__MODE__", modes)
            .replace("__NTARGET__", str(len(args.get("targets", []))))
            .replace("__PORTS__", ",".join(str(p) for p in args.get("ports", [])))
            .replace("__REQ__", str(stats.get("requests", 0)))
            .replace("__ERR__", str(stats.get("errors", 0)))
            .replace("__TOTAL__", str(total))
            .replace("__HIGHC__", str(high_crit))
            .replace("__MED__", str(medium))
            .replace("__LOW__", str(lowinfo)))


def main(argv=None):
    safe_stdout()
    here = os.path.dirname(os.path.abspath(__file__))
    parser = argparse.ArgumentParser(description="开大侦察结果汇总 v%s" % VERSION)
    parser.add_argument("--outdir", default=here)
    parser.add_argument("--input", default="")
    parser.add_argument("--all", action="store_true")
    args = parser.parse_args(argv)
    args.outdir = os.path.abspath(args.outdir)

    ui = UI() if UI else None
    if ui:
        ui.header("结果汇总 v%s" % VERSION, "把 recon_*.json 变成报告", "")

    files = load_reports(args.outdir, args.input or None, args.all)
    if not files:
        if ui:
            ui.err("没有找到 recon_*.json，先跑 10_recon.py")
        else:
            print("没有找到 recon_*.json，先跑 10_recon.py")
        return 1

    total_all = 0
    for path in files:
        with open(path, "r", encoding="utf-8") as fh:
            payload = json.load(fh)
        stamp = payload.get("stamp") or datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        findings, counter = summarize(payload)
        total_all += len(findings)

        reports = os.path.join(args.outdir, "reports")
        md_path = os.path.join(reports, "ai_summary_%s.md" % stamp)
        csv_path = os.path.join(reports, "findings_%s.csv" % stamp)
        html_path = os.path.join(reports, "report_%s.html" % stamp)

        write_md(md_path, payload, findings, counter, stamp)
        write_csv(csv_path, findings)
        with open(html_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(build_html(payload, findings, counter, stamp))

        if ui:
            rows = [("严重", counter.get("critical", 0), "critical"),
                    ("高危", counter.get("high", 0), "high"),
                    ("中危", counter.get("medium", 0), "medium"),
                    ("低危", counter.get("low", 0), "low"),
                    ("信息", counter.get("info", 0), "info")]
            ui.summary(rows, title="等级统计 · %s" % os.path.basename(path))
            ui.ok("Markdown  %s" % md_path)
            ui.ok("CSV       %s" % csv_path)
            ui.ok("HTML      %s" % html_path)
        else:
            print("摘要: %s" % md_path)
            print("表格: %s" % csv_path)
            print("HTML: %s" % html_path)

    if ui:
        ui.done(note="共处理 %d 份报告，%d 条发现" % (len(files), total_all))
    print("")
    print("把 ai_summary_*.md 和 recon_*.json 发给我；report_*.html 双击即可看可视化报告。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)