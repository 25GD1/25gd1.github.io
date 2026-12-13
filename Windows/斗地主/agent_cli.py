"""给电脑 Agent 的单次命令接口。

为什么要做成"一条命令一件事"而不是常驻循环：
电脑 Agent 的工作方式就是"执行命令 -> 读输出 -> 决定下一步"。
每次调用自动从 runtime/board_state.json 恢复牌局，做完再存回去，
所以 Agent 不需要维持一个长驻进程，也不怕中途被打断。

    python agent_cli.py init              初始化：读出我的手牌
    python agent_cli.py state             抓帧更新，输出局面 + 带编号的动作
    python agent_cli.py state --json      同上，输出 JSON
    python agent_cli.py do 3              执行第 3 号动作
    python agent_cli.py pass              不出
    python agent_cli.py hand 334455...    纠正手牌（识别出错时用）
    python agent_cli.py seat 1            纠正"该谁出牌"
    python agent_cli.py live on|off       切换真实点击 / 干跑
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ddz import cards as C
from ddz import config as cfgmod
from ddz import serialize as S
from ddz.bridge import Bridge


def _open(cfg_path, live_override=None) -> Bridge:
    cfg = cfgmod.load(cfg_path)
    live = cfg.get("executor", {}).get("dry_run", True) is False
    if live_override is not None:
        live = live_override
    try:
        b = Bridge(cfg_path, live=live)
    except FileNotFoundError as e:
        print(f"[未就绪] {e}", file=sys.stderr)
        sys.exit(3)
    except Exception as e:
        print(f"[初始化失败] {e}", file=sys.stderr)
        print("常见原因：模拟器没开 / adb 路径不对 / 模板库缺失", file=sys.stderr)
        sys.exit(3)
    b.restore()
    return b


def _settle(b: Bridge, frames: int = 3, gap: float = 0.18) -> str:
    """连抓几帧让手牌识别稳定下来。"""
    state = "wait"
    for i in range(frames):
        state = b.advance()
        if i < frames - 1:
            time.sleep(gap)
    return state


def cmd_init(args):
    b = _open(args.config)
    try:
        state = _settle(b, frames=5, gap=0.2)
        hand = list(b.board.my_hand.elements())
        if hand:
            b.board.phase = "playing"
            print(f"手牌({len(hand)}张): {C.fmt(hand)}")
            print(f"压缩写法: {C.fmt_compact(hand)}")
            print(f"身份: {b.board.roles[0]}")
        else:
            print("没能读出手牌。检查：区域是否标定、模板库是否有样本、画面里是否真的有手牌。")
        print(f"状态: {state}")
    finally:
        b.close()


def cmd_state(args):
    b = _open(args.config)
    try:
        state = _settle(b, frames=args.frames)
        if args.json:
            payload = {
                "turn_state": state,
                "my_turn": b.is_my_turn(),
                "board": b.snapshot(),
                "moves": [
                    {"id": i, "text": m.play.to_text(), "type": m.play.type.name,
                     "cards": list(m.play.cards), "note": m.note}
                    for i, m in enumerate(b.moves())
                ] if b.is_my_turn() else [],
                "pass_id": b.pass_id() if b.is_my_turn() and b._allow_pass else None,
            }
            print(json.dumps(payload, ensure_ascii=False, indent=2))
        else:
            print(f"[状态] {state}")
            print()
            print(b.state_text())
            if b.is_my_turn():
                print()
                print("=== 可选动作 ===")
                print(b.moves_text())
                if b._allow_pass:
                    print(f"\n(不出 = 编号 {b.pass_id()})")
            else:
                print("\n(还没轮到我，不用出牌)")
    finally:
        b.close()


def cmd_do(args):
    b = _open(args.config)
    try:
        _settle(b, frames=1, gap=0)
        if not b.is_my_turn():
            print(f"现在不是我的回合（state={b.board.turn}），拒绝执行。")
            return 2
        moves = b.moves()
        if args.id < 0 or args.id >= len(moves):
            print(f"编号 {args.id} 越界，合法范围 0~{len(moves)-1}")
            return 2
        mv = moves[args.id]
        print(f"执行 #{args.id}: {mv.play.to_text()}")
        ok = b.do(args.id)
        print("已执行" if ok else "执行失败（点击没生效，或干跑模式）")
        if b.live:
            time.sleep(0.4)
            _settle(b, frames=2, gap=0.2)
            print(f"执行后手牌({sum(b.board.my_hand.values())}张): "
                  f"{C.fmt(b.board.my_hand.elements())}")
        return 0 if ok else 1
    finally:
        b.close()


def cmd_pass(args):
    b = _open(args.config)
    try:
        _settle(b, frames=1, gap=0)
        if not b.is_my_turn():
            print("现在不是我的回合，拒绝执行。")
            return 2
        b.pass_out()
        print("已选择不出")
        return 0
    finally:
        b.close()


def cmd_hand(args):
    b = _open(args.config)
    try:
        cards = C.parse(args.cards)
        b.force_hand(cards)
        print(f"手牌已设定({len(cards)}张): {C.fmt(cards)}")
        if b.is_my_turn():
            print("\n=== 可选动作 ===")
            print(b.moves_text())
        return 0
    finally:
        b.close()


def cmd_seat(args):
    b = _open(args.config)
    try:
        b.force_seat(args.seat)
        print(f"已设定下一手由座位 {args.seat} 出牌")
        if b.is_my_turn():
            print("\n=== 可选动作 ===")
            print(b.moves_text())
        return 0
    finally:
        b.close()


def cmd_live(args):
    cfg = cfgmod.load(args.config)
    flag = args.mode.lower() in ("on", "1", "true", "yes")
    cfg.setdefault("executor", {})["dry_run"] = not flag
    cfgmod.save(cfg, args.config)
    print(f"已设置为 {'真实点击' if flag else '干跑（不动鼠标）'}")


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    ap = argparse.ArgumentParser("ddz-agent", description="给电脑 Agent 的单次命令接口")
    ap.add_argument("--config", default=cfgmod.CONFIG_PATH)
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("init").set_defaults(fn=cmd_init)

    p = sub.add_parser("state")
    p.add_argument("--json", action="store_true")
    p.add_argument("--frames", type=int, default=3)
    p.set_defaults(fn=cmd_state)

    p = sub.add_parser("do")
    p.add_argument("id", type=int)
    p.set_defaults(fn=cmd_do)

    sub.add_parser("pass").set_defaults(fn=cmd_pass)

    p = sub.add_parser("hand")
    p.add_argument("cards")
    p.set_defaults(fn=cmd_hand)

    p = sub.add_parser("seat")
    p.add_argument("seat", type=int)
    p.set_defaults(fn=cmd_seat)

    p = sub.add_parser("live")
    p.add_argument("mode", choices=["on", "off"])
    p.set_defaults(fn=cmd_live)

    args = ap.parse_args(argv)
    return args.fn(args) or 0


if __name__ == "__main__":
    sys.exit(main())
