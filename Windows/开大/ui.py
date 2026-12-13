#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ui.py —— 控制台实时显示层（开大工具包 v1.3）

目标：运行时一眼能看出"现在在干什么、进度到哪、发现了什么"。

特性：
    * Windows 10/11 自动开启 ANSI 虚拟终端（颜色）；失败自动降级为纯文本
    * 阶段头 [ 7/18] M10 未授权暴露面  带序号、耗时、说明
    * 单行刷新的进度条，日志仍完整记录，不刷屏
    * 命中即时高亮：严重/高危/中危/低危/信息 各一色
    * 结束时的汇总面板：等级计数、模块耗时与产出
    * 终端过窄自动缩短；输出被重定向到文件时自动关闭颜色与动态刷新
"""

import os
import shutil
import sys
import time

RESET = "\033[0m"

LEVEL_COLOR = {
    "critical": "\033[1;97;41m",
    "high": "\033[1;91m",
    "medium": "\033[1;93m",
    "low": "\033[1;96m",
    "info": "\033[90m",
    "ok": "\033[1;92m",
    "warn": "\033[1;93m",
    "err": "\033[1;91m",
    "accent": "\033[1;95m",
}

LEVEL_BAR = {"critical": "▇", "high": "▆", "medium": "▅", "low": "▄", "info": "▁"}


def enable_ansi():
    """Windows 控制台开启 VT100 转义；返回是否支持颜色。"""
    if os.environ.get("NO_COLOR"):
        return False
    try:
        if not sys.stdout.isatty():
            return False
    except Exception:
        return False
    if os.name != "nt":
        return True
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)
        mode = ctypes.c_uint32()
        if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            return False
        if not kernel32.SetConsoleMode(handle, mode.value | 0x0004):
            return False
        return True
    except Exception:
        return False


def bar_text(ratio, width=24):
    """纯文本进度条，供无颜色环境与测试使用。"""
    ratio = max(0.0, min(1.0, float(ratio)))
    filled = int(round(ratio * width))
    return "█" * filled + "░" * (width - filled)


class UI(object):
    def __init__(self, color=None, stream=None):
        self._last_done = None
        self._last_total = None
        self.stream = stream or sys.stdout
        try:
            self.tty = bool(self.stream.isatty())
        except Exception:
            self.tty = False
        if color is None:
            self.color = enable_ansi() if self.tty else False
        else:
            self.color = bool(color) and self.tty
        self.t0 = time.time()
        self.width = self._term_width()
        self._progress_active = False
        self._stage_t0 = time.time()

    def _term_width(self):
        try:
            cols = shutil.get_terminal_size((100, 24)).columns
        except Exception:
            cols = 100
        return max(60, min(cols, 140))

    def c(self, text, key):
        if not self.color:
            return text
        return "%s%s%s" % (LEVEL_COLOR.get(key, ""), text, RESET)

    def w(self, text=""):
        try:
            self.stream.write(text + "\n")
            self.stream.flush()
        except Exception:
            pass

    def _clear_line(self):
        if self.tty:
            try:
                self.stream.write("\r\033[K")
                self.stream.flush()
            except Exception:
                pass

    # ---------------- 结构 ----------------
    def header(self, title, subtitle="", tag=""):
        line = "─" * self.width
        self.w(self.c(line, "accent"))
        self.w("  " + self.c(title, "accent") + ("   " + self.c(subtitle, "info") if subtitle else ""))
        if tag:
            self.w("  " + self.c(tag, "info"))
        self.w(self.c(line, "accent"))
        self.w("")

    def stage(self, index, total, code, name, desc=""):
        """只打印「第几个模块 / 共几个」，进度百分比交给模块内部那条，
        避免把「模块序号进度」误读成「本模块完成度」。"""
        self._finish_progress()
        head = "[%2d/%2d] %-4s %-24s" % (index, total, code, name)
        self.w(self.c(head, "ok") + ("   " + self.c(desc, "info") if desc else ""))
        self._stage_t0 = time.time()
        self._last_done = None
        self._last_total = None

    def progress(self, done, total, extra=""):
        total = max(1, int(total))
        done = max(0, min(int(done), total))
        ratio = done / float(total)
        if not self.tty:
            step = max(1, total // 10)
            if done == total or done % step == 0:
                self.w("       进度 %d/%d（%d%%）%s" % (done, total, int(ratio * 100), extra))
            return
        bar_w = max(12, min(32, self.width - 50))
        text = "       %s %3d/%3d %3d%%  %s" % (self.c(bar_text(ratio, bar_w), "accent"),
                                               done, total, int(ratio * 100), extra)
        self._clear_line()
        try:
            self.stream.write(text)
            self.stream.flush()
        except Exception:
            pass
        self._progress_active = True
        self._last_done = done
        self._last_total = total
        if done >= total:
            # 收尾时补一个换行，把满格那行留在屏幕上
            try:
                self.stream.write("\n")
                self.stream.flush()
            except Exception:
                pass
            self._progress_active = False

    def _finish_progress(self):
        if self._progress_active:
            self._clear_line()
            self._progress_active = False

    def stage_done(self, hits=0, extra=""):
        cost = time.time() - self._stage_t0
        msg = "       └ 完成 %.1fs" % cost
        if hits:
            msg += "，新增 %s 条" % self.c(str(hits), "warn")
        if extra:
            msg += "，" + extra
        if self._last_total and self._last_done is not None and self._last_done < self._last_total:
            msg += "（内部进度 %d/%d 即收尾：命中即停或字典截断，属设计）" % (
                self._last_done, self._last_total)
        self._finish_progress()
        self.w(self.c(msg, "info"))

    # ---------------- 事件 ----------------
    def hit(self, level, title, target):
        tag = {"critical": "严重", "high": "高危", "medium": "中危",
               "low": "低危", "info": "信息"}.get(level, level)
        self._finish_progress()
        line = "       %s %s %s   ← %s" % (
            self.c(LEVEL_BAR.get(level, "•"), level),
            self.c("[%s]" % tag, level),
            self.c(title, level if level in ("critical", "high") else "info"),
            self.c(target, "info"))
        self.w(line)

    def ok(self, msg):
        self.w("       " + self.c("✔ ", "ok") + msg)

    def warn(self, msg):
        self.w("       " + self.c("▲ ", "warn") + msg)

    def err(self, msg):
        self.w("       " + self.c("✘ ", "err") + msg)

    def note(self, msg):
        self.w("       " + self.c("· ", "info") + msg)

    # ---------------- 汇总 ----------------
    def summary(self, rows, title="发现汇总"):
        line = "─" * self.width
        self.w("")
        self.w(self.c(line, "accent"))
        self.w("  " + self.c(title, "accent"))
        self.w(self.c(line, "accent"))
        total = sum(r[1] for r in rows) or 1
        for name, count, key in rows:
            width = int(round(count / float(total) * 28)) if count else 0
            self.w("  %s %-6s %3d  %s" % (self.c(LEVEL_BAR.get(key, "•"), key),
                                          self.c(name, key), count, self.c("▇" * width, key)))
        self.w("  " + self.c("-" * (self.width - 6), "info"))
        self.w("  %-6s %3d" % ("合计", sum(r[1] for r in rows)))
        self.w(self.c(line, "accent"))

    def modules(self, items):
        if not items:
            return
        self.w("")
        self.w("  " + self.c("模块耗时与产出", "accent"))
        self.w("  %-6s %-24s %9s %7s" % ("编号", "模块", "耗时", "产出"))
        self.w("  " + "-" * 52)
        for code, name, sec, hits in items:
            self.w("  %-6s %-24s %8.1fs %7d" % (code, name, sec, hits))

    def done(self, elapsed=None, note=""):
        cost = elapsed if elapsed is not None else (time.time() - self.t0)
        self.w("")
        self.w(self.c("  ✔ 全部完成，用时 %.1f 秒" % cost, "ok") + ("   " + note if note else ""))
        self.w("")