"""主循环：采集 -> 识别 -> 更新状态 -> 交给 AI -> 执行 -> 验证。

轮次推断是这个文件里最脏的部分，说明一下思路，免得以后看不懂：

    斗地主里"谁该出牌"只有两个信息源——
      (a) 出牌区的牌变了        -> 有人真的出了牌
      (b) 出牌区一直没变        -> 当前这个人过了

    所以这里不依赖 UI 上任何高亮/倒计时（那些每个 App 都不一样），
    只用"出牌区内容的指纹 + 超时"来推进轮次。代价是 pass 需要等一个超时，
    好处是换游戏、换皮肤都不用改代码。

    每次判断都会在日志里标 `inferred: true`，出错时能查到是哪一步推歪的。
"""
from __future__ import annotations

import hashlib
import json
import os
import time
from collections import Counter
from typing import List, Optional, Sequence, Tuple

import numpy as np

from . import cards as C
from . import config as cfgmod
from . import imaging as im
from . import rules as R
from . import serialize as S
from .board import Board
from .executor import Executor
from .journal import Journal
from .recognizer import Reading, Recognizer, detect_slots
from .templates import TemplateStore


class Runtime:
    """把一次对局的运行期状态收在一处。"""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        rt = os.path.join(self.dir, "runtime")
        os.makedirs(rt, exist_ok=True)
        self.rt_dir = rt
        self.state_md = os.path.join(rt, "state.md")
        self.state_json = os.path.join(rt, "state.json")
        self.action_txt = os.path.join(rt, "action.txt")
        self.action_seq = 0

    def publish_state(self, board: Board, prompt: str, moves: Sequence[R.Move],
                      allow_pass: bool, meta: Optional[dict] = None) -> None:
        """把当前局面写给 AI。整份覆盖，不追加。"""
        self.action_seq += 1
        with open(self.state_md, "w", encoding="utf-8") as f:
            f.write(prompt)
        payload = {
            "seq": self.action_seq,
            "board": board.snapshot(),
            "moves": [
                {"id": i, "text": m.play.to_text(), "type": m.play.type.name,
                 "cards": list(m.play.cards), "score": round(m.score, 2), "note": m.note}
                for i, m in enumerate(moves)
            ],
            "pass_id": S.pass_id(moves) if allow_pass else None,
            "allow_pass": allow_pass,
            "written_at": time.time(),
        }
        if meta:
            payload.update(meta)
        with open(self.state_json, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        # 清掉上一轮的动作，避免读到陈旧输入
        if os.path.exists(self.action_txt):
            try:
                os.remove(self.action_txt)
            except OSError:
                pass

    def wait_action(self, timeout: float) -> Optional[int]:
        """等待 AI 把编号写进 action.txt。"""
        deadline = time.time() + timeout
        while time.time() < deadline:
            if os.path.exists(self.action_txt):
                try:
                    with open(self.action_txt, "r", encoding="utf-8") as f:
                        raw = f.read().strip()
                    if raw:
                        return int(raw.split()[0].lstrip("#"))
                except Exception:
                    pass
            time.sleep(0.08)
        return None


class Runner:
    def __init__(self, cfg: dict, source, store: TemplateStore,
                 journal: Journal, runtime: Runtime, verbose: bool = True):
        self.cfg = cfg
        self.src = source
        self.rec = Recognizer(store, cfg.get("recognizer", {}))
        self.jrn = journal
        self.runtime = runtime
        self.board = Board(cfg.get("seat_order", [0, 1, 2]))
        self.seat_order = tuple(cfg.get("seat_order", [0, 1, 2]))
        self.exec_ = Executor(source, cfg, journal)
        self.verbose = verbose

        self.prev_hand: Optional[List[int]] = None
        self.stable_hand: Optional[List[int]] = None
        self._stable_n = 0
        self.prev_play_sig: Optional[str] = None
        self.last_play_change_ts = time.time()
        self.last_action_seq = 0
        self.frame_seq = 0
        self._pending_my_play: Optional[List[int]] = None
        self._last_hand: Optional[Reading] = None
        self._last_ready_ts = 0.0

        b = cfg.get("boxes", {})
        self.box_hand = b.get("hand")
        self.box_play = b.get("play")
        self.pass_timeout = float(cfg.get("pass_timeout_s", 5.0))
        self.poll = tuple(cfg.get("stealth", {}).get("poll_interval_s", (0.45, 0.95)))
        self.react = tuple(cfg.get("stealth", {}).get("reaction_s", (0.55, 1.7)))

    # ---------------- 工具 ----------------

    def log(self, msg: str, **kw) -> None:
        if self.verbose:
            print(msg, **kw)

    @staticmethod
    def _sig(reading: Reading) -> str:
        return hashlib.md5((",".join(map(str, sorted(reading.cards)))
                            + f"|{reading.empty}").encode()).hexdigest()[:12]

    def _sleep(self, rng: Tuple[float, float]) -> None:
        time.sleep(float(np.random.uniform(*rng)))

    # ---------------- 识别一次 ----------------

    def observe(self, frame: np.ndarray) -> Tuple[Reading, Reading]:
        hand = self.rec.read_hand(frame, self.box_hand) if self.box_hand else Reading(empty=True)
        play = self.rec.read_play(frame, self.box_play) if self.box_play else Reading(empty=True)
        self._last_hand = hand
        self.frame_seq += 1
        self.jrn.frame(self.frame_seq, hand,
                       extra={"play": play.cards, "play_empty": play.empty,
                              "play_conf": round(play.confidence, 3)})
        return hand, play

    # ---------------- 状态推进 ----------------

    def update_hand(self, hand: Reading) -> Optional[List[int]]:
        """手牌稳定化。连续两帧一致才采纳，滤掉出牌动画的中间态。"""
        if hand.empty or hand.uncertain:
            return None
        cards = sorted(hand.cards)
        if cards == self.prev_hand:
            self._stable_n += 1
        else:
            self._stable_n = 1
            self.prev_hand = cards
        if self._stable_n < 2:
            return None

        if self.stable_hand != cards:
            old = self.stable_hand
            self.stable_hand = cards
            if old is None:
                self.board.set_hand(cards)
                self.jrn.note("首次识别手牌", count=len(cards))
            else:
                removed = list((Counter(old) - Counter(cards)).elements())
                if removed:
                    # 手牌变少 = 我刚才出了这些牌
                    self._pending_my_play = removed
                    self.jrn.note("手牌减少(推断我出牌)", cards=removed, inferred=True)
                else:
                    self.board.set_hand(cards, note="重排/纠错")
        return self.stable_hand

    def update_play_zone(self, play: Reading) -> Optional[List[int]]:
        """出牌区变化检测。带合理性校验：张数离谱或置信度低的读数当噪声丢掉。"""
        sig = self._sig(play)
        if play.empty:
            if self.prev_play_sig not in (None, "EMPTY"):
                self.prev_play_sig = "EMPTY"
                self.last_play_change_ts = time.time()
            return None
        # 合理性闸门：出牌最多 8 张（王炸+接炸），超过就是识别噪声
        if len(play.cards) > 8:
            return None
        if sig == self.prev_play_sig:
            return None
        self.prev_play_sig = sig
        self.last_play_change_ts = time.time()
        return sorted(play.cards)

    # ---------------- 交给 AI ----------------

    def ask(self, moves: Sequence[R.Move], allow_pass: bool,
            timeout: Optional[float] = None) -> Tuple[int, str]:
        if timeout is None:
            # 等外部 AI 的时长可配；纯自动模式调小让启发式立即接管
            timeout = float(self.cfg.get("ask_timeout_s", 90.0))
        prompt = S.decision_prompt(self.board, moves, allow_pass)
        self.runtime.publish_state(self.board, prompt, moves, allow_pass)
        if self.verbose:
            print()
            print(prompt)
            print()
        got = self.runtime.wait_action(timeout)
        if got is None:
            idx, why = S.heuristic_pick(self.board, moves, allow_pass)
            return idx, f"等待超时，改用启发式：{why}"
        if got == S.pass_id(moves) and allow_pass:
            return S.PASS_ID, "AI 选择不出"
        if 0 <= got < min(len(moves), 40):
            return got, "AI 选择"
        idx, why = S.heuristic_pick(self.board, moves, allow_pass)
        return idx, f"编号无效({got})，改用启发式：{why}"

    # ---------------- 一步 ----------------

    def advance(self, frame: Optional[np.ndarray] = None) -> str:
        """只推进状态，不做决策。

        给"由外部 Agent 控制节奏"的场景用：Agent 先 advance 看局面，
        自己决定之后再调 do()。返回值告诉你现在是什么情况。
        """
        if frame is None:
            frame = self.src.grab()
        hand, play = self.observe(frame)
        self.update_hand(hand)

        new_play = self.update_play_zone(play)
        if new_play is not None and self.board.phase != "unknown":
            seat = self.board.turn
            if self._pending_my_play and sorted(self._pending_my_play) == sorted(new_play):
                self.board.play(0, new_play)
                self._pending_my_play = None
            else:
                self.board.play(seat, new_play)
            if self.board.turn != 0:
                return "opponent_play"
        elif new_play is None and self.board.phase == "playing":
            if self.board.turn != 0 and time.time() - self.last_play_change_ts > self.pass_timeout:
                self.board.passed(self.board.turn)
                self.last_play_change_ts = time.time()
                return "opponent_pass"

        if self.board.phase != "playing":
            return "idle"
        if self.stable_hand is None:
            return "hand_unknown"
        if self.board.turn != 0:
            return "wait"
        return "my_turn"

    def step(self) -> str:
        """处理一帧，返回本次结果标签。"""
        state = self.advance()
        if state != "my_turn":
            return state

        # ---- 轮到我 ----
        self._sleep(self.react)
        last = self.board.last_play
        moves = R.enumerate_moves(self.board.my_hand, last)
        allow_pass = last is not None
        if not moves and allow_pass:
            self.log("    没有能压过的牌，只能过")
            self.exec_.pass_()
            self.board.passed(0)
            return "auto_pass"
        if not moves:
            if not self.stable_hand:
                # 手牌已空 = 本局打完（通常是我出完了），重置进新一局
                self.log("    手牌已空，本局结束，重置状态")
                self.reset_board()
                return "idle"
            return "no_move"

        idx, why = self.ask(moves, allow_pass)
        self.jrn.note("决策", move_id=idx, why=why)

        if idx == S.PASS_ID:
            self.jrn.decision(S.PASS_ID, "不出")
            self.exec_.pass_()
            self.board.passed(0)
            self._sleep(self.poll)
            return "pass"

        mv = moves[idx]
        self.jrn.decision(idx, mv.play.to_text())
        hand = self._last_hand or Reading(cards=self.stable_hand or [], slots=[])
        ok = self.exec_.play(mv.play.cards, hand)
        if ok:
            self.board.play(0, list(mv.play.cards))
            self._pending_my_play = None
            self._sleep(tuple(x / 1000 for x in self.exec_.post))
        else:
            self.jrn.note("执行失败，状态未推进", cards=list(mv.play.cards))
        return "play"

    # ---------------- 主循环 ----------------

    def reset_board(self) -> None:
        """本局结束后清空状态，回到 unknown/idle，等自动点开始。"""
        self.board = Board(self.seat_order)
        self.prev_hand = None
        self.stable_hand = None
        self._stable_n = 0
        self.prev_play_sig = None
        self._pending_my_play = None
        self.last_play_change_ts = time.time()

    def _auto_ready(self) -> None:
        """空闲时自动点"开始/继续游戏"，进入下一局。至少间隔 6 秒。

        候选点来自 cfg["ready_points"]（[[x,y],...]，结算页/等待房按钮位置不同），
        每次轮换一个点，轮流覆盖各场景。
        """
        if time.time() - self._last_ready_ts < 6.0:
            return
        pts = [tuple(p) for p in self.cfg.get("ready_points", [])]
        if self.exec_._box("btn_ready"):
            pts.insert(0, self.exec_.center_of("btn_ready"))
        if not pts:
            return
        self._last_ready_ts = time.time()
        idx = getattr(self, "_ready_idx", 0) % len(pts)
        bx, by = pts[idx]
        self._ready_idx = idx + 1
        self.log(f"    空闲：点开始/继续游戏 @{bx},{by}")
        self.exec_._tap(bx, by)

    def run(self, duration: Optional[float] = None) -> None:
        t0 = time.time()
        self.log("开始循环。Ctrl+C 结束。")
        try:
            while True:
                if duration and time.time() - t0 > duration:
                    break
                try:
                    tag = self.step()
                except Exception as e:
                    self.jrn.note(f"step 异常: {e!r}")
                    if self.verbose:
                        print(f"  !! step 异常: {e!r}")
                    tag = "error"
                if self.verbose and tag not in ("wait",):
                    print(f"  [{self.frame_seq}] {tag}")
                if tag in ("wait", "hand_unknown", "opponent_play", "opponent_pass"):
                    self._sleep(self.poll)
                elif tag == "idle":
                    self._auto_ready()
                # 连续长时间读不到手牌：多半是结算/新局过渡，重置后点开始
                if tag == "hand_unknown":
                    self._hu_n = getattr(self, "_hu_n", 0) + 1
                    if self._hu_n >= 40:      # 约 20~40 秒
                        self.log("    手牌长时间未知，判定本局结束，重置")
                        self.reset_board()
                        self._hu_n = 0
                        self._auto_ready()
                else:
                    self._hu_n = 0
        except KeyboardInterrupt:
            self.log("\n已停止。")
