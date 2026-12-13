"""牌编码。

斗地主共 54 张牌。花色不参与任何规则判定，因此内部只保留点数(rank)，
这样识别层只需要认 15 个类别，不必区分黑桃/红桃/梅花/方块 —— 识别难度直接砍掉 4 倍。

rank 取值:
    3..10  ->  3..10
    J=11  Q=12  K=13  A=14  2=15
    小王=16  大王=17
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Iterable, List

RANK_MIN = 3
RANK_MAX = 17
SMALL_JOKER = 16
BIG_JOKER = 17

# 顺子/连对/飞机的最大可用点数上限（A），2 和王不能连
CHAIN_MAX = 14

_NAME = {
    3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 15: "2",
    16: "小王", 17: "大王",
}
_TO_RANK = {v: k for k, v in _NAME.items()}
# 常见别名，方便人手输入和日志解析
_TO_RANK.update({
    "T": 10, "t": 10, "0": 10,
    "j": 11, "q": 12, "k": 13, "a": 14,
    "W": 17, "w": 16, "wj": 16, "WJ": 17,
    "小王": 16, "大王": 17, "王": 17, "xw": 16, "dw": 17,
})


def name(rank: int) -> str:
    return _NAME.get(rank, str(rank))


def parse_token(tok: str) -> int:
    tok = tok.strip()
    if not tok:
        raise ValueError("empty token")
    if tok.isdigit():
        v = int(tok)
        if v == 1:
            return 14          # 有人把 A 写成 1
        if v == 2:
            return 15          # 牌面 "2" 实际是 rank 15
        if RANK_MIN <= v <= 15:
            return v
        if v in (SMALL_JOKER, BIG_JOKER):
            return v           # 数字直写 16/17 表示大小王
        raise ValueError(f"bad rank {tok}")
    if tok in _TO_RANK:
        return _TO_RANK[tok]
    upper = tok.upper()
    if upper in _TO_RANK:
        return _TO_RANK[upper]
    raise ValueError(f"unknown card token: {tok!r}")


# 正则里 "10"/"16"/"17" 和中文王 必须排在单字符之前，否则会被拆成两个数字
_TOKEN_RE = re.compile(r"(10|16|17|小王|大王|W|w|[3456789TJQKA2])", re.I)


def parse(text: str) -> List[int]:
    """把 '3 4 5 J Q K' / '345JQK' / '3334 5' / '10JQKA' 解析成 rank 列表。

    分隔符（空格/逗号/斜杠等）会被自动跳过，粘连写法也能正确切开。
    """
    if not text:
        return []
    raw = _TOKEN_RE.findall(text)
    if not raw:
        raise ValueError(f"无法解析牌面: {text!r}")
    return sorted(parse_token(t) for t in raw)


def parse_order(text: str) -> List[int]:
    """同 parse()，但保留输入顺序（用于按屏幕从左到右给手牌贴标签）。"""
    if not text:
        return []
    raw = _TOKEN_RE.findall(text)
    if not raw:
        raise ValueError(f"无法解析牌面: {text!r}")
    return [parse_token(t) for t in raw]


def fmt(cards: Iterable[int]) -> str:
    """紧凑展示，2 以上多字符用空格隔开。"""
    return " ".join(name(r) for r in sorted(cards))


def fmt_compact(cards: Iterable[int]) -> str:
    """给模型看的更短形式：10 写成 T，王 写成 w/W。"""
    m = {10: "T", 16: "w", 17: "W"}
    return "".join(m.get(r, _NAME[r]) for r in sorted(cards))


def full_deck() -> Counter:
    c = Counter()
    for r in range(RANK_MIN, 16):
        c[r] = 4
    c[SMALL_JOKER] = 1
    c[BIG_JOKER] = 1
    return c


def counts(cards: Iterable[int]) -> Counter:
    return Counter(cards)


def total_cards() -> int:
    return 54
