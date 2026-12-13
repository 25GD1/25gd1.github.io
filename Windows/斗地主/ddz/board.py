"""牌局状态与记牌器。

座位编号：0 = 我，1 = 右家（我的下家），2 = 左家（我的上家）。
出牌顺序默认 0 -> 1 -> 2 -> 0，可在 config.seat_order 里改。

记牌器是这个框架里最容易被低估的部分：文本模型看不到牌面，
"外面还剩哪些牌没出现"必须由我们来算好直接喂给它，
否则它每回合都要自己做一遍 54 张牌的减法，而且会算错。
"""
from __future__ import annotations

import time
from collections import Counter
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence

from . import cards as C
from . import rules as R


@dataclass
class Event:
    seq: int
    ts: float
    kind: str                      # deal / play / pass / bottom / start / end / note
    seat: Optional[int] = None
    cards: List[int] = field(default_factory=list)
    note: str = ""

    def to_dict(self) -> dict:
        return {
            "seq": self.seq, "ts": round(self.ts, 3), "kind": self.kind,
            "seat": self.seat, "cards": self.cards,
            "text": C.fmt(self.cards) if self.cards else "",
            "note": self.note,
        }


class Board:
    def __init__(self, seat_order: Sequence[int] = (0, 1, 2)):
        self.seat_order = list(seat_order)
        self.my_hand: Counter = Counter()
        self.seats_left: List[int] = [17, 17, 17]
        self.roles: List[str] = ["?", "?", "?"]     # landlord / farmer
        self.bottom: List[int] = []
        self.seen: Counter = Counter()               # 已经出现过的所有牌（不含我的明牌）
        self.last_play: Optional[R.Play] = None
        self.last_seat: Optional[int] = None
        self.pass_streak = 0
        self.turn = 0
        self.phase = "unknown"                       # unknown / playing / over
        self.events: List[Event] = []
        self._seq = 0
        self.round_index = 0

    # ---------------- 事件 ----------------

    def _log(self, kind: str, seat: Optional[int] = None,
             cards: Optional[Sequence[int]] = None, note: str = "") -> Event:
        self._seq += 1
        ev = Event(self._seq, time.time(), kind, seat, list(cards or []), note)
        self.events.append(ev)
        if len(self.events) > 4000:
            self.events = self.events[-2000:]
        return ev

    # ---------------- 状态变更 ----------------

    def set_hand(self, cards: Sequence[int], note: str = "") -> None:
        self.my_hand = Counter(cards)
        self._log("note", 0, [], f"手牌更新({len(cards)}张) {note}".strip())

    def deal(self, my_cards: Sequence[int], bottom: Sequence[int] = (),
             landlord_seat: Optional[int] = None) -> None:
        self.my_hand = Counter(my_cards)
        self.bottom = list(bottom)
        self.seen = Counter(bottom)
        self.phase = "playing"
        n = len(my_cards)
        self.seats_left = [0, 0, 0]
        if landlord_seat is None:
            self.seats_left = [n, 17, 17]
        else:
            for i in range(3):
                self.seats_left[i] = 20 if i == landlord_seat else 17
            self.roles[landlord_seat] = "landlord"
            for i in range(3):
                if i != landlord_seat:
                    self.roles[i] = "farmer"
        self._log("deal", 0, list(my_cards),
                  f"手牌{n}张 底牌[{C.fmt(bottom)}] 地主={landlord_seat}")

    def play(self, seat: int, cards: Sequence[int]) -> Optional[R.Play]:
        p = R.classify(cards)
        if p is None:
            self._log("note", seat, list(cards), "出牌无法识别为合法牌型")
            return None
        self.seen.update(cards)
        self.seats_left[seat] = max(0, self.seats_left[seat] - len(cards))
        if seat == 0:
            for r in cards:
                self.my_hand[r] -= 1
            self.my_hand = Counter({r: v for r, v in self.my_hand.items() if v > 0})
        self.last_play = p
        self.last_seat = seat
        self.pass_streak = 0
        self.turn = self._next(seat)
        self._log("play", seat, list(cards), p.to_text())
        if self.seats_left[seat] <= 0:
            self.phase = "over"
            self._log("end", seat, [], f"座位{seat}出完")
        return p

    def passed(self, seat: int) -> None:
        self.pass_streak += 1
        self._log("pass", seat, [], "不出")
        if self.pass_streak >= 2:
            # 两家都过，出牌权回到最后出牌者，可以自由出牌
            self.turn = self.last_seat if self.last_seat is not None else seat
            self.last_play = None
            self.pass_streak = 0
            self.round_index += 1
            self._log("note", self.turn, [], "新一轮，自由出牌")
        else:
            self.turn = self._next(seat)

    def _next(self, seat: int) -> int:
        try:
            i = self.seat_order.index(seat)
        except ValueError:
            return (seat + 1) % 3
        return self.seat_order[(i + 1) % 3]

    # ---------------- 记牌器 ----------------

    def remaining(self) -> Counter:
        """还没出现过的牌（含我手上的）。"""
        full = C.full_deck()
        rest = Counter()
        for r in full:
            v = full[r] - self.seen[r] - self.my_hand[r]
            if v > 0:
                rest[r] = v
        return rest

    def unseen_outside(self) -> Counter:
        """别人手里可能有的牌（排除我的明牌和已出的牌）。"""
        return self.remaining()

    def bomb_risk(self) -> str:
        """提示外部可能的炸弹，给模型一个直观的风险信号。"""
        rem = self.remaining()
        bombs = [C.name(r) for r, v in rem.items() if v >= 4]
        if C.SMALL_JOKER in rem and C.BIG_JOKER in rem:
            bombs.append("王炸")
        return " ".join(bombs) if bombs else "无"

    # ---------------- 视图 ----------------

    def next_bid(self, seat: int) -> str:
        return {0: "我", 1: "右家", 2: "左家"}.get(seat, f"座位{seat}")

    def summary_text(self) -> str:
        """给模型看的紧凑状态。信息密度优先，不要花哨排版。"""
        lines: List[str] = []
        hand_txt = C.fmt(self.my_hand.elements()) if self.my_hand else "(空)"
        lines.append(f"我的手牌({sum(self.my_hand.values())}张): {hand_txt}")

        role = {"landlord": "地主", "farmer": "农民", "?": "未知"}.get(self.roles[0], "?")
        lines.append(f"我的身份: {role}")

        others = []
        for s in (1, 2):
            r = {"landlord": "地主", "farmer": "农民", "?": "?"}[self.roles[s]]
            others.append(f"{self.next_bid(s)}({r}) 剩{self.seats_left[s]}张")
        lines.append("对手: " + "  ".join(others))

        if self.last_play is not None and self.last_seat is not None:
            who = "我" if self.last_seat == 0 else self.next_bid(self.last_seat)
            lines.append(f"待压牌面: {self.last_play.to_text()}  来自{who}")
        else:
            lines.append("待压牌面: 无（可自由出牌）")

        lines.append(f"下一家出牌: {self.next_bid(self.turn)}")
        lines.append(f"底牌: {C.fmt(self.bottom) if self.bottom else '未获取'}")

        rem = self.remaining()
        lines.append("外部未现的牌: " + (C.fmt(rem.elements()) if rem else "无"))
        lines.append(f"外部可能炸弹: {self.bomb_risk()}")
        return "\n".join(lines)

    def snapshot(self) -> Dict:
        return {
            "hand": list(self.my_hand.elements()),
            "hand_count": sum(self.my_hand.values()),
            "seats_left": self.seats_left,
            "roles": self.roles,
            "last_play": None if self.last_play is None else {
                "type": self.last_play.type.name,
                "text": self.last_play.to_text(),
                "cards": list(self.last_play.cards),
                "seat": self.last_seat,
            },
            "turn": self.turn,
            "bottom": self.bottom,
            "unseen_outside": list(self.remaining().elements()),
            "phase": self.phase,
        }

    # ---------------- 持久化（供单次命令行调用之间接续状态） ----------------

    def to_state(self) -> Dict:
        lp = None
        if self.last_play is not None:
            lp = {"type": int(self.last_play.type), "key": self.last_play.key,
                  "length": self.last_play.length, "cards": list(self.last_play.cards)}
        return {
            "my_hand": dict(self.my_hand),
            "seats_left": self.seats_left,
            "roles": self.roles,
            "bottom": self.bottom,
            "seen": dict(self.seen),
            "last_play": lp,
            "last_seat": self.last_seat,
            "pass_streak": self.pass_streak,
            "turn": self.turn,
            "phase": self.phase,
            "seat_order": self.seat_order,
        }

    def from_state(self, d: Dict) -> None:
        self.my_hand = Counter({int(k): int(v) for k, v in (d.get("my_hand") or {}).items()})
        self.seats_left = list(d.get("seats_left") or [17, 17, 17])
        self.roles = list(d.get("roles") or ["?", "?", "?"])
        self.bottom = list(d.get("bottom") or [])
        self.seen = Counter({int(k): int(v) for k, v in (d.get("seen") or {}).items()})
        lp = d.get("last_play")
        if lp:
            self.last_play = R.Play(R.PType(int(lp["type"])), int(lp["key"]),
                                    int(lp["length"]), tuple(lp["cards"]))
        else:
            self.last_play = None
        self.last_seat = d.get("last_seat")
        self.pass_streak = int(d.get("pass_streak", 0))
        self.turn = int(d.get("turn", 0))
        self.phase = d.get("phase", "unknown")
        self.seat_order = list(d.get("seat_order") or [0, 1, 2])
