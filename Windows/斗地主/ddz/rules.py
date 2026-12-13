"""斗地主规则引擎。

职责：
  1. 牌型判定  classify(cards)
  2. 大小比较  beats(a, b)
  3. 合法动作枚举 enumerate_moves(hand, last)  —— 让文本模型不必自己推理规则
  4. 手数估算  est_hands(counter)              —— 给每个候选打分，模型只看排序

这一层不碰任何图像，UI 改版不会有影响。
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from enum import IntEnum
from typing import Iterable, List, Optional, Sequence, Tuple

from . import cards as C


class PType(IntEnum):
    SINGLE = 1
    PAIR = 2
    TRIPLE = 3
    TRIPLE_SINGLE = 4        # 三带一
    TRIPLE_PAIR = 5          # 三带二
    STRAIGHT = 6             # 顺子
    PAIRS_CHAIN = 7          # 连对
    PLANE = 8                # 飞机（不带）
    PLANE_SINGLE = 9         # 飞机带单
    PLANE_PAIR = 10          # 飞机带对
    FOUR_TWO_SINGLE = 11     # 四带二单
    FOUR_TWO_PAIR = 12       # 四带二对
    BOMB = 13
    ROCKET = 14


TYPE_CN = {
    PType.SINGLE: "单张", PType.PAIR: "对子", PType.TRIPLE: "三张",
    PType.TRIPLE_SINGLE: "三带一", PType.TRIPLE_PAIR: "三带二",
    PType.STRAIGHT: "顺子", PType.PAIRS_CHAIN: "连对", PType.PLANE: "飞机",
    PType.PLANE_SINGLE: "飞机带单", PType.PLANE_PAIR: "飞机带对",
    PType.FOUR_TWO_SINGLE: "四带二", PType.FOUR_TWO_PAIR: "四带两对",
    PType.BOMB: "炸弹", PType.ROCKET: "王炸",
}

# 炸弹类，用于"是否压过一切"
_KICKERS = {PType.TRIPLE_SINGLE, PType.TRIPLE_PAIR,
            PType.PLANE_SINGLE, PType.PLANE_PAIR,
            PType.FOUR_TWO_SINGLE, PType.FOUR_TWO_PAIR}


@dataclass(frozen=True)
class Play:
    type: PType
    key: int                      # 比较用主牌点数
    length: int                   # 顺子=张数/连对=对数/飞机=组数，其余=1
    cards: Tuple[int, ...]

    def __str__(self) -> str:
        return f"{TYPE_CN[self.type]}[{C.fmt(self.cards)}]"

    def to_text(self) -> str:
        if self.type in (PType.SINGLE, PType.PAIR, PType.TRIPLE, PType.BOMB):
            return f"{TYPE_CN[self.type]} {C.fmt(self.cards)}"
        return f"{TYPE_CN[self.type]}({self.length}) {C.fmt(self.cards)}"


# --------------------------------------------------------------------------
# 内部工具
# --------------------------------------------------------------------------

def _consecutive(rs: Sequence[int]) -> bool:
    return all(b - a == 1 for a, b in zip(rs, rs[1:]))


def _runs(rs: Sequence[int]) -> List[List[int]]:
    """把有序点数切成连续段。"""
    out: List[List[int]] = []
    cur: List[int] = []
    for r in rs:
        if cur and r == cur[-1] + 1:
            cur.append(r)
        else:
            if cur:
                out.append(cur)
            cur = [r]
    if cur:
        out.append(cur)
    return out


def _mk(ptype: PType, key: int, length: int, cs: Iterable[int]) -> Play:
    return Play(ptype, key, length, tuple(sorted(cs)))


# --------------------------------------------------------------------------
# 牌型判定
# --------------------------------------------------------------------------

def classify(cs: Iterable[int]) -> Optional[Play]:
    """识别牌型；不是合法牌型返回 None。"""
    cs = tuple(sorted(cs))
    n = len(cs)
    if n == 0:
        return None
    c = Counter(cs)
    distinct = sorted(c)

    # 王炸
    if n == 2 and c.get(C.SMALL_JOKER) == 1 and c.get(C.BIG_JOKER) == 1:
        return Play(PType.ROCKET, C.BIG_JOKER, 1, cs)

    # 同点数集合
    if len(distinct) == 1:
        r = distinct[0]
        if n == 1:
            return Play(PType.SINGLE, r, 1, cs)
        if n == 2:
            return Play(PType.PAIR, r, 1, cs)
        if n == 3:
            return Play(PType.TRIPLE, r, 1, cs)
        if n == 4:
            return Play(PType.BOMB, r, 1, cs)
        return None

    # 顺子
    if n >= 5 and len(distinct) == n and distinct[-1] <= C.CHAIN_MAX and _consecutive(distinct):
        return Play(PType.STRAIGHT, distinct[-1], n, cs)

    # 连对
    if (n >= 6 and n % 2 == 0 and len(distinct) == n // 2
            and all(c[r] == 2 for r in distinct)
            and distinct[-1] <= C.CHAIN_MAX and _consecutive(distinct)):
        return Play(PType.PAIRS_CHAIN, distinct[-1], n // 2, cs)

    # 三带一 / 三带二
    if n == 4 and len(distinct) == 2:
        tri = [r for r in distinct if c[r] == 3]
        if len(tri) == 1:
            return Play(PType.TRIPLE_SINGLE, tri[0], 1, cs)
    if n == 5 and len(distinct) == 2:
        tri = [r for r in distinct if c[r] == 3]
        pr = [r for r in distinct if c[r] == 2]
        if len(tri) == 1 and len(pr) == 1:
            return Play(PType.TRIPLE_PAIR, tri[0], 1, cs)

    # 飞机系列
    plane = _classify_plane(c, n, cs)
    if plane:
        return plane

    # 四带二
    ft = _classify_four_two(c, n, cs)
    if ft:
        return ft

    return None


def _classify_plane(c: Counter, n: int, cs: Tuple[int, ...]) -> Optional[Play]:
    """主体必须是恰好 3 张的点（4 张同点视为炸弹，不拆）。"""
    triples = sorted(r for r in c if c[r] == 3 and r <= C.CHAIN_MAX)
    if len(triples) < 2:
        return None
    for run in _runs(triples):
        if len(run) < 2:
            continue
        # 长的优先，长的更能解释整体结构
        for length in range(len(run), 1, -1):
            for start in range(0, len(run) - length + 1):
                seg = run[start:start + length]
                k = length
                rest = c.copy()
                for r in seg:
                    del rest[r]
                rest_n = sum(rest.values())
                if n == 3 * k and rest_n == 0:
                    return _mk(PType.PLANE, seg[-1], k, cs)
                if n == 4 * k and rest_n == k:
                    return _mk(PType.PLANE_SINGLE, seg[-1], k, cs)
                if (n == 5 * k and rest_n == 2 * k
                        and all(v == 2 for v in rest.values())):
                    return _mk(PType.PLANE_PAIR, seg[-1], k, cs)
    return None


def _classify_four_two(c: Counter, n: int, cs: Tuple[int, ...]) -> Optional[Play]:
    for r in c:
        if c[r] != 4:
            continue
        rest = c.copy()
        del rest[r]
        rest_n = sum(rest.values())
        if n == 6 and rest_n == 2:
            return _mk(PType.FOUR_TWO_SINGLE, r, 1, cs)
        if n == 8 and rest_n == 4 and all(v == 2 for v in rest.values()):
            return _mk(PType.FOUR_TWO_PAIR, r, 1, cs)
    return None


def is_valid(cs: Iterable[int]) -> bool:
    return classify(cs) is not None


# --------------------------------------------------------------------------
# 大小比较
# --------------------------------------------------------------------------

def beats(a: Play, b: Optional[Play]) -> bool:
    """a 能否压过 b。b 为 None 表示自由出牌。"""
    if b is None:
        return True
    if a.type == PType.ROCKET:
        return b.type != PType.ROCKET
    if b.type == PType.ROCKET:
        return False
    if a.type == PType.BOMB and b.type != PType.BOMB:
        return True
    if b.type == PType.BOMB and a.type != PType.BOMB:
        return False
    if a.type != b.type:
        return False
    if a.length != b.length:
        return False
    return a.key > b.key


# --------------------------------------------------------------------------
# 手数估算（启发式，用于给候选排序）
# --------------------------------------------------------------------------

def est_hands(counter: Counter) -> int:
    """估算把这些牌打空大约需要多少手。越少越好。"""
    c = Counter({r: v for r, v in counter.items() if v > 0})
    hands = 0

    if c.get(C.SMALL_JOKER) and c.get(C.BIG_JOKER):
        hands += 1
        c[C.SMALL_JOKER] -= 1
        c[C.BIG_JOKER] -= 1
        c = Counter({r: v for r, v in c.items() if v > 0})

    for r in list(c.keys()):
        while c[r] >= 4:
            hands += 1
            c[r] -= 4
    c = Counter({r: v for r, v in c.items() if v > 0})

    # 贪心抽连续结构
    while True:
        seg = _longest_chain(c, min_count=1, min_len=5)
        if not seg:
            break
        hands += 1
        for r in seg:
            c[r] -= 1
        c = Counter({r: v for r, v in c.items() if v > 0})

    while True:
        seg = _longest_chain(c, min_count=2, min_len=3)
        if not seg:
            break
        hands += 1
        for r in seg:
            c[r] -= 2
        c = Counter({r: v for r, v in c.items() if v > 0})

    while True:
        seg = _longest_chain(c, min_count=3, min_len=2)
        if not seg:
            break
        hands += 1
        for r in seg:
            c[r] -= 3
        # 顺带带走一张单牌，模拟三带一
        c = Counter({r: v for r, v in c.items() if v > 0})
        singles = [r for r, v in c.items() if v == 1]
        if singles:
            c[singles[0]] -= 1
        c = Counter({r: v for r, v in c.items() if v > 0})

    for r in list(c.keys()):
        while c[r] >= 3:
            hands += 1
            c[r] -= 3
            singles = [x for x, v in c.items() if v == 1]
            if singles:
                c[singles[0]] -= 1
    c = Counter({r: v for r, v in c.items() if v > 0})

    while True:
        pairs = [r for r in sorted(c) if c[r] >= 2]
        if not pairs:
            break
        hands += 1
        c[pairs[0]] -= 2
        c = Counter({r: v for r, v in c.items() if v > 0})

    hands += sum(c.values())
    return hands


def _longest_chain(c: Counter, min_count: int, min_len: int) -> Optional[List[int]]:
    ok = sorted(r for r in c if c[r] >= min_count and r <= C.CHAIN_MAX)
    if len(ok) < min_len:
        return None
    best: Optional[List[int]] = None
    for run in _runs(ok):
        if len(run) >= min_len and (best is None or len(run) > len(best)):
            best = run
    return best


# --------------------------------------------------------------------------
# 合法动作枚举
# --------------------------------------------------------------------------

@dataclass
class Move:
    play: Play
    score: float          # 越大越好（启发式参考值，不是真理）
    note: str = ""        # 给模型看的语义标签

    def __str__(self) -> str:
        return f"{self.play.to_text()}" + (f"  ({self.note})" if self.note else "")


def _cheapest_singles(c: Counter, exclude: set, k: int) -> Optional[List[int]]:
    """挑 k 张最"没用"的单牌，优先拆散牌、从小牌开始，不动炸弹。"""
    pool = []
    for r in sorted(c):
        if r in exclude:
            continue
        v = c[r]
        if v >= 4:
            continue                       # 不拆炸弹
        if r in (C.SMALL_JOKER, C.BIG_JOKER):
            pool.append((99, r))           # 王尽量留着
        elif v == 1:
            pool.append((0, r))
        elif v == 2:
            pool.append((10, r))           # 拆对有点痛
        else:
            pool.append((20, r))           # 拆三张很痛
    pool.sort()
    if len(pool) < k:
        return None
    picked: List[int] = []
    used = Counter()
    for _, r in pool:
        if len(picked) >= k:
            break
        picked.append(r)
        used[r] += 1
    return picked


def _cheapest_pairs(c: Counter, exclude: set, k: int) -> Optional[List[int]]:
    pool = []
    for r in sorted(c):
        if r in exclude or c[r] < 2 or c[r] >= 4:
            continue
        cost = 0 if c[r] == 2 else 25
        if r in (C.SMALL_JOKER, C.BIG_JOKER):
            continue
        pool.append((cost, r))
    pool.sort()
    if len(pool) < k:
        return None
    return [r for _, r in pool[:k]]


def enumerate_moves(hand: Counter, last: Optional[Play], limit: int = 48) -> List[Move]:
    """枚举所有合法出牌，按启发式排序后截断到 limit。

    last=None 表示自己自由出牌。
    """
    c = Counter({r: v for r, v in hand.items() if v > 0})
    out: List[Move] = []
    need = last.type if last else None
    need_len = last.length if last else None
    need_key = last.key if last else None

    def add(cs: List[int]) -> None:
        p = classify(cs)
        if p is None:
            return
        if last is not None and not beats(p, last):
            return
        rest = c.copy()
        for r in cs:
            rest[r] -= 1
        rest = Counter({r: v for r, v in rest.items() if v > 0})

        # 评分目标：优先让自己"剩得更少手"，其次不要浪费大牌，
        # 最后才是"先出小牌探路"。三项量级刻意错开，保证主次分明。
        # 跟牌时把"用最小的牌压"的权重调高 —— 这是斗地主的铁律，
        # 只有抢牌权时才值得动用大牌。
        w = 2.5 if last is not None else 0.6
        score = -12.0 * est_hands(rest)
        score -= w * min(p.key, 15)            # 压大牌扣分，保留控制权
        note = ""
        if p.type == PType.ROCKET:
            score -= 14
            note = "王炸"
        elif p.type == PType.BOMB:
            score -= 8
            note = "炸弹"
        if rest and est_hands(rest) == 1:
            note = (note + "|剩一手").strip("|")
        out.append(Move(p, score, note))

    # ---- 单张 / 对子 / 三张 ----
    if need in (None, PType.SINGLE):
        for r in sorted(c):
            if need_key is not None and r <= need_key:
                continue
            add([r])

    if need in (None, PType.PAIR):
        for r in sorted(c):
            if c[r] < 2:
                continue
            if need_key is not None and r <= need_key:
                continue
            add([r, r])

    if need in (None, PType.TRIPLE):
        for r in sorted(c):
            if c[r] < 3:
                continue
            if need_key is not None and r <= need_key:
                continue
            add([r, r, r])

    # ---- 三带一 / 三带二 ----
    if need in (None, PType.TRIPLE_SINGLE):
        for r in sorted(c):
            if c[r] < 3:
                continue
            if need_key is not None and r <= need_key:
                continue
            ks = _cheapest_singles(c, {r}, 1)
            if ks:
                add([r, r, r] + ks)

    if need in (None, PType.TRIPLE_PAIR):
        for r in sorted(c):
            if c[r] < 3:
                continue
            if need_key is not None and r <= need_key:
                continue
            kp = _cheapest_pairs(c, {r}, 1)
            if kp:
                add([r, r, r] + [kp[0], kp[0]])

    # ---- 顺子 ----
    if need in (None, PType.STRAIGHT):
        runs = _runs(sorted(r for r in c if c[r] >= 1 and r <= C.CHAIN_MAX))
        for run in runs:
            maxlen = len(run)
            for L in range(5, maxlen + 1):
                if need is not None and L != need_len:
                    continue
                for s in range(0, maxlen - L + 1):
                    seg = run[s:s + L]
                    if need_key is not None and seg[-1] <= need_key:
                        continue
                    add(list(seg))

    # ---- 连对 ----
    if need in (None, PType.PAIRS_CHAIN):
        runs = _runs(sorted(r for r in c if c[r] >= 2 and r <= C.CHAIN_MAX))
        for run in runs:
            maxlen = len(run)
            for L in range(3, maxlen + 1):
                if need is not None and L != need_len:
                    continue
                for s in range(0, maxlen - L + 1):
                    seg = run[s:s + L]
                    if need_key is not None and seg[-1] <= need_key:
                        continue
                    add([r for r in seg for _ in range(2)])

    # ---- 飞机 ----
    if need in (None, PType.PLANE, PType.PLANE_SINGLE, PType.PLANE_PAIR):
        runs = _runs(sorted(r for r in c if c[r] >= 3 and r <= C.CHAIN_MAX))
        for run in runs:
            maxlen = len(run)
            for L in range(2, maxlen + 1):
                if need in (PType.PLANE, PType.PLANE_SINGLE, PType.PLANE_PAIR) and L != need_len:
                    continue
                for s in range(0, maxlen - L + 1):
                    seg = run[s:s + L]
                    if need_key is not None and seg[-1] <= need_key:
                        continue
                    body = [r for r in seg for _ in range(3)]
                    if need in (None, PType.PLANE):
                        add(body)
                    if need in (None, PType.PLANE_SINGLE):
                        ks = _cheapest_singles(c, set(seg), L)
                        if ks:
                            add(body + ks)
                    if need in (None, PType.PLANE_PAIR):
                        kp = _cheapest_pairs(c, set(seg), L)
                        if kp:
                            add(body + [r for r in kp for _ in range(2)])

    # ---- 四带二 ----
    if need in (None, PType.FOUR_TWO_SINGLE):
        for r in sorted(c):
            if c[r] < 4:
                continue
            ks = _cheapest_singles(c, {r}, 2)
            if ks:
                add([r, r, r, r] + ks)
    if need in (None, PType.FOUR_TWO_PAIR):
        for r in sorted(c):
            if c[r] < 4:
                continue
            kp = _cheapest_pairs(c, {r}, 2)
            if kp:
                add([r, r, r, r] + [x for x in kp for _ in range(2)])

    # ---- 炸弹 / 王炸 ----
    if need != PType.ROCKET:
        for r in sorted(c):
            if c[r] >= 4:
                add([r, r, r, r])
    if c.get(C.SMALL_JOKER) and c.get(C.BIG_JOKER):
        add([C.SMALL_JOKER, C.BIG_JOKER])

    # 去重
    seen = set()
    uniq: List[Move] = []
    for m in out:
        k = (m.play.type, m.play.key, m.play.length, m.play.cards)
        if k in seen:
            continue
        seen.add(k)
        uniq.append(m)

    # 排序：先按分数（含剩余手数优势），同分时小牌优先（保留大牌控制权）
    uniq.sort(key=lambda m: (-m.score, m.play.key))
    return uniq[:limit]
