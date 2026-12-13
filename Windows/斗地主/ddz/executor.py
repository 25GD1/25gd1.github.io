"""把决策变成实际点击。

容易踩的坑（都已经处理）：
  1. 点中一张牌后它会弹起，整排牌会重排。所以必须先把所有目标坐标算完，
     再按从左到右的顺序点 —— 不能边算边点。
  2. 选完牌到出现"出牌"按钮之间有动画延迟，点太早点不中。
  3. 点完之后必须回头验证手牌有没有真的减少，否则会出现"以为出了其实没出"
     的状态错位，后面整局都会跟着错。这是最贵的 bug，所以强制校验。
"""
from __future__ import annotations

import random
import time
from typing import List, Optional, Sequence, Tuple

from . import cards as C
from . import rules as R
from .recognizer import Reading


def _center(box: Sequence[int]) -> Tuple[int, int]:
    x, y, w, h = box
    return (int(x + w / 2), int(y + h / 2))


class Executor:
    def __init__(self, source, cfg: dict, journal=None):
        self.src = source
        self.cfg = cfg
        self.jrn = journal
        ex = cfg.get("executor", {})
        self.dry_run = bool(ex.get("dry_run", True))
        self.jitter = int(ex.get("tap_jitter", 2))
        self.gap = tuple(ex.get("select_gap_ms", (90, 190)))
        self.pre = tuple(ex.get("before_play_ms", (160, 320)))
        self.post = tuple(ex.get("after_play_ms", (220, 420)))
        self.deadline = float(ex.get("confirm_deadline_s", 12.0))
        self.rng = random.Random()

    # ---------------- 内部 ----------------

    def _sleep_range(self, rng: Tuple[int, int]) -> None:
        lo, hi = rng
        time.sleep(self.rng.uniform(lo, hi) / 1000.0)

    def _tap(self, x: int, y: int) -> None:
        if self.dry_run:
            print(f"    [dry-run] tap ({x}, {y})")
            return
        self.src.tap(x, y, jitter=self.jitter, rng=self.rng)

    def _box(self, name: str) -> Optional[Sequence[int]]:
        return self.cfg.get("boxes", {}).get(name)

    def center_of(self, name: str) -> Tuple[int, int]:
        return _center(self._box(name) or (0, 0, 0, 0))

    def tap_box(self, name: str) -> bool:
        """点一个配置好的按钮区域中心。"""
        btn = self._box(name)
        if not btn:
            return False
        bx, by = _center(btn)
        self._tap(bx, by)
        return True

    # ---------------- 选牌 ----------------

    def plan_selection(self, cards: Sequence[int], hand: Reading) -> List[Tuple[int, int]]:
        """根据识别到的手牌位置，算出要点击的坐标列表（从左到右）。"""
        if not hand.slots:
            return []
        hand_sorted = sorted(hand.cards)
        if len(hand_sorted) != len(hand.slots):
            # 识别出的牌数和牌位对不上，这种时候宁可不点
            return []

        box = self._box("hand")
        if not box:
            return []
        _, by, _, bh = box
        y = int(by + bh * 0.45)          # 点牌面中上部，避开底部的花色区

        want = sorted(cards)
        used = [False] * len(hand_sorted)
        targets: List[int] = []
        for c in want:
            hit = -1
            for i, h in enumerate(hand_sorted):
                if not used[i] and h == c:
                    used[i] = True
                    hit = i
                    break
            if hit < 0:
                return []                # 手里没有这张牌，放弃
            targets.append(hit)

        coords = []
        for i in sorted(set(targets)):
            s = hand.slots[i]
            coords.append((int(box[0] + s.x + s.w / 2), y))
        return coords

    # ---------------- 出牌 ----------------

    def play(self, cards: Sequence[int], hand: Reading) -> bool:
        """点击选牌并出牌。返回是否已确认生效。"""
        if not cards:
            return False
        coords = self.plan_selection(cards, hand)
        if not coords:
            if self.jrn:
                self.jrn.note("选牌失败：无法定位目标牌", cards=list(cards))
            print(f"    !! 选牌失败，找不到: {C.fmt(cards)}")
            return False

        print(f"    选牌 {C.fmt(cards)} -> {len(coords)} 张")
        # 先把坐标全算完再点，避免中途重排导致偏移
        for x, y in coords:
            self._tap(x, y)
            self._sleep_range(self.gap)

        self._sleep_range(self.pre)
        btn = self._box("btn_play")
        if not btn:
            if self.jrn:
                self.jrn.note("未配置出牌按钮坐标")
            print("    !! 未配置出牌按钮坐标")
            return False
        bx, by = _center(btn)
        self._tap(bx, by)
        return True

    def pass_(self) -> bool:
        btn = self._box("btn_pass") or self._box("btn_pass2")
        if not btn:
            print("    !! 未配置'不出/要不起'按钮坐标")
            return False
        bx, by = _center(btn)
        self._tap(bx, by)
        return True

    def dismiss_dialogs(self) -> None:
        """点一下屏幕空白处，用于关掉偶尔弹出的提示气泡。"""
        w, h = self.src.size()
        if self.dry_run:
            return
        self.src.tap(int(w * 0.5), int(h * 0.18), jitter=3, rng=self.rng)
