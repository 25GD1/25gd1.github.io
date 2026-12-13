"""配置。

全部用 JSON，不做 yaml 依赖。坐标统一用模拟器内部像素（截图坐标系），
跟窗口在屏幕上的位置无关 —— 这也是用 adb 而不是截窗口的好处之一。
"""
from __future__ import annotations

import copy
import json
import os
from typing import Any, Dict

CONFIG_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                           "config.json")

DEFAULTS: Dict[str, Any] = {
    "adb": {
        "path": r"E:\软件\leidian\LDPlayer9\adb.exe",
        "serial": None,              # None = 自动挑 emulator-xxxx
        "stream": True,              # 常驻截屏流；关掉会是 ~220ms/帧
    },

    # 区域坐标 (x, y, w, h)，由标定工具生成，单位=截图像素
    "boxes": {
        "hand":       None,          # 我的手牌区（整排）
        "play":       None,          # 桌面中央最近一手出牌
        "play_left":  None,          # 左上家自己的出牌区（可选）
        "play_right": None,          # 右上家自己的出牌区（可选）
        "bottom":     None,          # 底牌展示区（可选）
        "btn_play":   None,          # "出牌"按钮
        "btn_pass":   None,          # "不出/要不起"按钮
        "btn_ready":  None,          # "准备/开始"按钮（可选）
        "seat_left":  None,          # 左上家头像区（用于识别剩余牌数，可选）
        "seat_right": None,
    },

    "recognizer": {
        "hand_overlap": 0.0,         # 手牌重叠比例 0~0.85；层叠摆放填 0.4~0.6
        "hand_step": None,           # 直接指定步长(px)，优先于 overlap
        "play_step": None,
        "min_card_w": 10,
        "empty_std": 9.0,            # 出牌区标准差低于此值视为"空"
        # 每张牌取哪一块来比对：(相对牌左边缘的 x, y, 宽, 高)
        # 指向左上角的点数角标。留 None 则取整条可见边（必须与学习方式一致）
        "corner": None,
        "hand_count": None,          # 固定张数（一般留空，让程序自动推断）
    },

    "executor": {
        "dry_run": True,             # 默认干跑：只打印要做什么，不动鼠标
        "tap_jitter": 2,             # 点击坐标抖动半径(px)
        "select_gap_ms": (90, 190),  # 连续选牌之间的间隔
        "before_play_ms": (160, 320),
        "after_play_ms": (220, 420),
        "confirm_deadline_s": 12.0,  # 点出牌后等画面变化的最长时间
    },

    "stealth": {
        "enabled": True,             # 联网对局建议开启
        "poll_interval_s": (0.45, 0.95),
        "reaction_s": (0.55, 1.7),   # 轮到我之后的"思考"时长
    },

    "seat_order": [0, 1, 2],         # 出牌顺序：0=我 1=右 2=左
    "templates": "templates/cards.npz",
    "logs": "logs",
    "log_max_mb": 24,
}


def deep_merge(base: Dict[str, Any], over: Dict[str, Any]) -> Dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load(path: str = CONFIG_PATH) -> Dict[str, Any]:
    if not os.path.exists(path):
        return copy.deepcopy(DEFAULTS)
    with open(path, "r", encoding="utf-8") as f:
        user = json.load(f)
    return deep_merge(DEFAULTS, user)


def save(cfg: Dict[str, Any], path: str = CONFIG_PATH) -> None:
    # 只存用户显式设置过的部分，保持文件干净可读
    os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


def resolve_path(p: str, base: str = None) -> str:
    if os.path.isabs(p):
        return p
    base = base or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, p)
