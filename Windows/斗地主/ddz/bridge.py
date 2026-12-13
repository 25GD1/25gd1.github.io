"""给"电脑 Agent"用的同步驱动接口。

和 `main.py run` 的区别：
    run  —— 框架自己跑循环，把局面写文件，等 AI 写回编号（框架驱动）
    Bridge —— Agent 主动调用，看一眼 / 想一下 / 落一子（Agent 驱动）

后者更适合能操作电脑的 Agent：它可以用 Bash 或 Python 直接执行，
每回合调一次，节奏完全由 Agent 掌握，不需要轮询文件、不需要等超时。

典型用法（Agent 一侧）：

    from ddz.bridge import Bridge
    b = Bridge(live=False)          # 干跑
    while True:
        st = b.advance()            # 抓帧 + 识别 + 推进状态
        if st != "my_turn":
            continue                # 还没轮到我
        print(b.state_text())       # 局面 + 记牌器
        print(b.moves_text())       # 带编号的合法动作
        b.do(0)                     # 出第 0 号动作
"""
from __future__ import annotations

import os
from typing import List, Optional

from . import cards as C
from . import config as cfgmod
from . import rules as R
from . import serialize as S
from .journal import Journal
from .recognizer import Reading
from .runner import Runner, Runtime
from .templates import TemplateStore


class Bridge:
    def __init__(self, config_path: Optional[str] = None, live: bool = False,
                 log: bool = True):
        self.cfg = cfgmod.load(config_path or cfgmod.CONFIG_PATH)
        if live:
            self.cfg.setdefault("executor", {})["dry_run"] = False
        self.live = live

        tpl = cfgmod.resolve_path(self.cfg.get("templates", "templates/cards.npz"))
        if not os.path.exists(tpl):
            raise FileNotFoundError(f"模板库不存在: {tpl}（先运行 main.py learn）")
        self.store = TemplateStore.load(tpl)

        from .sources import AdbSource
        a = self.cfg.get("adb", {})
        self.src = AdbSource(a.get("path"), a.get("serial"), stream=True)

        self.jrn = Journal(cfgmod.resolve_path(self.cfg.get("logs", "logs")),
                           max_mb=float(self.cfg.get("log_max_mb", 24)), tag="bridge")
        self.rt = Runtime(self.cfg)
        self.runner = Runner(self.cfg, self.src, self.store, self.jrn, self.rt,
                             verbose=False)
        self.board = self.runner.board
        self._moves: List[R.Move] = []
        self._allow_pass = False

    # ---------------- 观测 ----------------

    def advance(self) -> str:
        """抓一帧并推进状态。返回 my_turn / wait / opponent_play / ..."""
        state = self.runner.advance()
        if state == "my_turn":
            self._refresh_moves()
        return state

    def is_my_turn(self) -> bool:
        return self.board.turn == 0 and self.board.phase == "playing"

    def _refresh_moves(self) -> None:
        last = self.board.last_play
        self._moves = R.enumerate_moves(self.board.my_hand, last)
        self._allow_pass = last is not None

    # ---------------- 查询 ----------------

    def state_text(self) -> str:
        return self.board.summary_text()

    def snapshot(self) -> dict:
        return self.board.snapshot()

    def moves(self) -> List[R.Move]:
        if not self._moves and self.is_my_turn():
            self._refresh_moves()
        return self._moves

    def moves_text(self) -> str:
        return S.moves_text(self.moves(), self._allow_pass)

    def prompt(self) -> str:
        return S.decision_prompt(self.board, self.moves(), self._allow_pass)

    def pass_id(self) -> int:
        return S.pass_id(self.moves())

    # ---------------- 动作 ----------------

    def do(self, move_id: int) -> bool:
        """执行一个动作。move_id == pass_id 表示不出。"""
        moves = self.moves()
        allow_pass = self._allow_pass
        if move_id == S.PASS_ID or (allow_pass and move_id == S.pass_id(moves)):
            return self.pass_out()
        if not (0 <= move_id < len(moves)):
            raise IndexError(f"编号 {move_id} 越界，合法范围 0~{len(moves)-1}")
        mv = moves[move_id]
        hand = self.runner._last_hand or Reading(cards=list(self.board.my_hand.elements()),
                                                 slots=[])
        self.jrn.decision(move_id, mv.play.to_text(), source="agent")
        ok = self.runner.exec_.play(mv.play.cards, hand)
        if ok:
            self.board.play(0, list(mv.play.cards))
            self.runner._pending_my_play = None
            self._moves = []
        else:
            self.jrn.note("执行失败", cards=list(mv.play.cards))
        return ok

    def pass_out(self) -> bool:
        self.jrn.decision(S.PASS_ID, "不出", source="agent")
        ok = self.runner.exec_.pass_()
        self.board.passed(0)
        self._moves = []
        return ok

    # ---------------- 手动纠正 ----------------

    def force_hand(self, cards) -> None:
        """识别出错时，人工/AI 直接设定手牌。"""
        lst = C.parse(cards) if isinstance(cards, str) else list(cards)
        self.board.set_hand(lst, note="external override")
        self.runner.stable_hand = sorted(lst)
        self.runner.prev_hand = sorted(lst)
        self.runner.board.phase = "playing"
        self.jrn.note("手牌被外部纠正", cards=lst)
        self._refresh_moves()

    def force_seat(self, seat: int) -> None:
        """纠正"现在该谁出牌"。"""
        self.board.turn = int(seat)
        self._refresh_moves()

    # ---------------- 生命周期 ----------------

    def save(self) -> None:
        """把牌局状态存盘，供下一次单次调用接续。"""
        import json
        os.makedirs(self.rt.rt_dir, exist_ok=True)
        with open(os.path.join(self.rt.rt_dir, "board_state.json"), "w",
                  encoding="utf-8") as f:
            json.dump(self.board.to_state(), f, ensure_ascii=False)

    def restore(self) -> bool:
        import json
        p = os.path.join(self.rt.rt_dir, "board_state.json")
        if not os.path.exists(p):
            return False
        try:
            with open(p, "r", encoding="utf-8") as f:
                self.board.from_state(json.load(f))
            self.runner.stable_hand = sorted(self.board.my_hand.elements())
            self.runner.prev_hand = list(self.runner.stable_hand)
            return True
        except Exception:
            return False

    def close(self) -> None:
        try:
            self.save()
        finally:
            try:
                self.jrn.close()
            finally:
                self.src.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
