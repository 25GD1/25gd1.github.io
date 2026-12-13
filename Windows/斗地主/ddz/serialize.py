"""把牌局压缩成文本，把决策压缩成"选编号"。

这是整个框架里最关键的一层。文本大模型很容易在斗地主上翻车的三个原因：
  1. 牌型规则记不全（我是不是能出三带二？飞机带对行不行？）
  2. 记牌器算不准（外面还剩几张 2？）
  3. 组合爆炸（17 张牌能拆出上千种出法，模型没法逐一评估）

对应地，这里做三件事：
  - 规则由引擎兜底：只把"合法且能压过"的动作列出来，模型不需要判断合法性
  - 记牌器由引擎算好：直接告诉它外面还剩什么牌、有没有炸弹
  - 候选压缩到 20~40 个并排好序：模型只需要选一个编号

于是模型的任务从"推理斗地主规则"降级成"在几个选项里挑一个"，
这才是文本模型做得到的难度。
"""
from __future__ import annotations

import re
from typing import List, Optional, Sequence, Tuple

from . import cards as C
from . import rules as R
from .board import Board

PASS_ID = -1


def state_text(board: Board, compact: bool = False) -> str:
    return board.summary_text()


def moves_text(moves: Sequence[R.Move], allow_pass: bool, limit: int = 40) -> str:
    """把候选动作排成带编号的菜单。"""
    lines: List[str] = []
    for i, m in enumerate(moves[:limit]):
        note = f"  <{m.note}>" if m.note else ""
        lines.append(f"  #{i}  {m.play.to_text()}{note}")
    if allow_pass:
        nid = min(len(moves), limit)
        lines.append(f"  #{nid}  不出")
    return "\n".join(lines) if lines else "  (无合法动作)"


def pass_id(moves: Sequence[R.Move], limit: int = 40) -> int:
    return min(len(moves), limit)


def decision_prompt(board: Board, moves: Sequence[R.Move], allow_pass: bool,
                    limit: int = 40, extra_hint: str = "") -> str:
    """给文本模型的完整输入。"""
    parts: List[str] = []
    parts.append("=== 斗地主当前局面 ===")
    parts.append(board.summary_text())
    parts.append("")
    parts.append("=== 可选动作（合法性已校验，按推荐度排序）===")
    parts.append(moves_text(moves, allow_pass, limit))
    parts.append("")
    parts.append("=== 回复格式 ===")
    parts.append("只回复一个编号，例如 `#3`；若选择不出，回复 `不出` 或对应的编号。")
    if extra_hint:
        parts.append("")
        parts.append(extra_hint)
    return "\n".join(parts)


# --------------------------------------------------------------------------
# 决策解析
# --------------------------------------------------------------------------

_ID_RE = re.compile(r"#?\s*(-?\d+)")
_PASS_WORDS = ("不出", "不要", "过", "pass", "Pass", "PASS", "skip", "过牌")


def parse_action(text: str, moves: Sequence[R.Move], allow_pass: bool,
                 limit: int = 40) -> Tuple[Optional[int], str]:
    """把模型回复解析成动作编号。

    返回 (编号, 错误说明)。编号为 PASS_ID(-1) 表示不出。
    宽容策略：接受 "#3" / "3" / "PLAY 3" / "不出" / "PASS"。
    """
    if text is None:
        return None, "空回复"
    t = text.strip()
    if not t:
        return None, "空回复"

    pid = pass_id(moves, limit)
    low = t.lower()
    if any(w.lower() in low for w in _PASS_WORDS) and not _ID_RE.search(t):
        return (PASS_ID, "") if allow_pass else (None, "当前不能不出")

    m = _ID_RE.search(t)
    if not m:
        return None, f"没找到编号: {t[:40]!r}"
    idx = int(m.group(1))

    if idx == PASS_ID or (allow_pass and idx == pid):
        return PASS_ID, ""

    if 0 <= idx < min(len(moves), limit):
        return idx, ""
    if allow_pass and idx == pid:
        return PASS_ID, ""
    if 0 <= idx < min(len(moves), limit):
        return idx, ""
    hi = min(len(moves), limit) - 1
    return None, f"编号越界: {idx}（有效范围 0~{hi}）"


def describe_move(m: R.Move) -> str:
    return m.play.to_text()


# --------------------------------------------------------------------------
# 单机/调试用：内置一个启发式"AI"，不需要外部模型也能跑通全流程
# --------------------------------------------------------------------------

def heuristic_pick(board: Board, moves: Sequence[R.Move],
                   allow_pass: bool) -> Tuple[int, str]:
    """纯启发式选牌。用途是让整条链路在没有接模型时也能自测通。

    策略很简单但不弱：直接取得分最高的候选；但如果这一手会耗掉炸弹/王炸
    而手上还有非炸弹的可选动作，就跳过它。
    """
    if not moves:
        return (PASS_ID if allow_pass else -1), "无牌可出"

    scored = list(enumerate(moves))
    safe = [(i, m) for i, m in scored if m.play.type not in (R.PType.BOMB, R.PType.ROCKET)]
    pool = safe if safe and allow_pass else scored

    # 出完直接赢，不管是不是炸弹
    for i, m in scored:
        if sum(board.my_hand.values()) == len(m.play.cards):
            return i, "一手出完"

    best_i, best = pool[0]
    return best_i, f"启发式选择（分数 {best.score:.1f}）"
