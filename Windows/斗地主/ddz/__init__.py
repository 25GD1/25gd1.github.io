"""ddz — 屏幕驱动斗地主框架。

对外只暴露最常用的入口，避免调用方到处摸内部模块。
"""
from . import cards, rules

__all__ = ["cards", "rules"]
__version__ = "0.1.0"
