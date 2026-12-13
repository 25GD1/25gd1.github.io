"""命令行入口。

    python main.py probe        # 检查 adb / 分辨率 / 抓帧速度
    python main.py calibrate    # 圈定手牌区、出牌区、按钮
    python main.py learn        # 采集牌面模板（标一次，长期可用）
    python main.py selftest     # 自检：让模板库认自己
    python main.py debug        # 在单帧上验证识别效果
    python main.py run          # 主循环（默认干跑，不动鼠标）
    python main.py run --live   # 真的点
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from collections import Counter

from . import cards as C
from . import calib
from . import config as cfgmod
from . import imaging as im
from . import rules as R
from .board import Board
from .journal import Journal
from .recognizer import Recognizer, detect_slots, patch_for_slot, selfcheck
from .runner import Runner, Runtime
from .templates import TemplateStore


def _src(cfg, stream=True):
    from .sources import AdbSource
    a = cfg.get("adb", {})
    return AdbSource(a.get("path"), a.get("serial"), stream=stream)


def _tpl_path(cfg):
    return cfgmod.resolve_path(cfg.get("templates", "templates/cards.npz"))


def _load_store(cfg, required=True):
    p = _tpl_path(cfg)
    if not os.path.exists(p):
        if required:
            print(f"模板库不存在: {p}")
            print("先运行:  python main.py learn")
            sys.exit(2)
        return TemplateStore()
    return TemplateStore.load(p)


# --------------------------------------------------------------------------

def cmd_probe(args):
    cfg = cfgmod.load(args.config)
    print("== 配置 ==")
    print(f"  adb: {cfg['adb']['path']}")
    print(f"  模板: {_tpl_path(cfg)}  {'存在' if os.path.exists(_tpl_path(cfg)) else '缺失'}")
    b = cfg.get("boxes", {})
    done = [k for k, v in b.items() if v]
    print(f"  已标定区域: {done if done else '无'}")
    print("\n== 设备 ==")
    s = _src(cfg)
    info = s.probe()
    for k, v in info.items():
        print(f"  {k}: {v}")
    print("\n== 抓帧 ==")
    ts = []
    for _ in range(8):
        t = time.perf_counter()
        f = s.grab()
        ts.append((time.perf_counter() - t) * 1000)
    ts.sort()
    print(f"  {f.shape[1]}x{f.shape[0]}  median {ts[len(ts)//2]:.1f}ms  "
          f"约 {1000/ts[len(ts)//2]:.0f} fps")
    print(f"  写入磁盘的图像字节: {s.bytes_saved_to_disk}（应为 0）")
    s.close()


def cmd_calibrate(args):
    cfg = cfgmod.load(args.config)
    s = _src(cfg, stream=False)
    print("正在抓一帧用于标定…")
    frame = s.grab_once()
    print(f"画面 {frame.shape[1]}x{frame.shape[0]}")
    got = calib.run_calibration(cfg, frame, port=args.port,
                                grab_fn=lambda: s.grab_once())
    s.close()
    if got:
        print("\n已保存的区域:")
        for k, v in got.items():
            print(f"  {k}: {v}")
        print("\n下一步: python main.py learn")
    else:
        print("没有保存任何区域。")


def cmd_learn(args):
    cfg = cfgmod.load(args.config)
    box = cfg.get("boxes", {}).get("hand")
    if not box:
        print("还没标定手牌区，先运行: python main.py calibrate")
        sys.exit(2)

    store = _load_store(cfg, required=False)
    print(f"当前模板库: {store.summary()}\n")

    s = _src(cfg)
    rec_cfg = cfg.get("recognizer", {})
    rounds = 0
    try:
        while True:
            print(f"\n===== 第 {rounds+1} 轮采集 =====")
            frame = s.fresh_frame(0.35)
            region = im.crop(frame, box)
            gray = im.to_gray(region)
            slots = detect_slots(gray, count=None,
                                 step_hint=rec_cfg.get("hand_step"),
                                 min_w=int(rec_cfg.get("min_card_w", 10)))
            print(f"在手牌区切出 {len(slots)} 个切片。")
            if len(slots) < 1:
                print("切分失败，检查手牌区是否标对。")
                break

            _save_overlay(frame, box, slots, os.path.join(_rt_dir(cfg), "_debug_hand.png"))
            print(f"切分示意已输出到 runtime/_debug_hand.png（该文件每次覆盖，不会累积）")

            raw = input("按屏幕从左到右的顺序输入这排牌（回车跳过，q 退出，Ctrl+C 退出）: ").strip()
            if raw.lower() in ("q", "quit", "exit"):
                break
            if not raw:
                rounds += 1
                continue
            try:
                seq = C.parse_order(raw)
            except ValueError as e:
                print(f"  解析失败: {e}")
                continue
            if len(seq) != len(slots):
                # 兜底：按用户申报的张数等分重切，重建示意并采用
                print(f"  切出 {len(slots)} 张 ≠ 输入 {len(seq)} 张，改按 {len(seq)} 张等分重切。")
                slots = detect_slots(gray, count=len(seq))
                _save_overlay(frame, box, slots, os.path.join(_rt_dir(cfg), "_debug_hand.png"))

            # 不排序：seq 顺序 = 屏幕从左到右，与 slots 一一对应
            corner = rec_cfg.get("corner")
            for slot, rank in zip(slots, seq):
                patch = patch_for_slot(gray, slot, corner)
                store.add(rank, patch)
            store.save(_tpl_path(cfg))
            rounds += 1
            print(f"  已学习。{store.summary()}")
            if not store.missing_ranks():
                print("\n15 种点数都覆盖了。建议再采 2~3 轮，每种牌多几个样本更稳。")
                if input("继续采？(y/N): ").strip().lower() != "y":
                    break
    except KeyboardInterrupt:
        print("\n(Ctrl+C) 停止采集。")
    s.close()
    store.save(_tpl_path(cfg))
    print(f"\n模板已保存: {_tpl_path(cfg)}")


def cmd_serve(args):
    from . import agent_api
    cfg = cfgmod.load(args.config)
    agent_api.serve(_rt_dir(cfg), port=args.port)


def cmd_selftest(args):
    cfg = cfgmod.load(args.config)
    store = _load_store(cfg)
    print(store.summary())
    errs = selfcheck(store, cfg.get("recognizer", {}))
    if errs:
        print("\n自检失败:")
        for e in errs:
            print("  - " + e)
        sys.exit(1)
    print("\n自检通过：模板库能正确认回自己的样本。")
    print("注意：这只证明图像链路没有 bug，真实准确率还要靠 debug / run 验证。")


def cmd_debug(args):
    cfg = cfgmod.load(args.config)
    store = _load_store(cfg)
    s = _src(cfg)
    rec = Recognizer(store, cfg.get("recognizer", {}))

    frames = args.frames
    print(f"连续识别 {frames} 帧，观察稳定性（Ctrl+C 中断）")
    prev = None
    for i in range(frames):
        frame = s.fresh_frame(0.2)
        hand_box = cfg.get("boxes", {}).get("hand")
        play_box = cfg.get("boxes", {}).get("play")
        hand = rec.read_hand(frame, hand_box) if hand_box else None
        play = rec.read_play(frame, play_box) if play_box else None
        hs = f"手牌({len(hand.cards)}): {C.fmt(hand.cards)}" if hand else "手牌: 未配置"
        ps = f"出牌区: {C.fmt(play.cards) if not play.empty else '(空)'}" if play else "出牌区: 未配置"
        conf = f"conf={hand.confidence:.2f} margin={hand.margin:.3f}" if hand else ""
        flag = " <<不确定" if (hand and hand.uncertain) else ""
        line = f"[{i:02d}] {hs} | {ps} | {conf}{flag}"
        print(line)
        if hand and hand.slots and hand_box:
            _save_overlay(frame, hand_box, hand.slots,
                          os.path.join(_rt_dir(cfg), "_debug_hand.png"), play_box=play_box)
        time.sleep(args.interval)
    s.close()


def cmd_run(args):
    cfg = cfgmod.load(args.config)
    if args.live:
        cfg.setdefault("executor", {})["dry_run"] = False
        print("!! 全自动模式：会真的点击屏幕")
    else:
        print("干跑模式：只打印将要点哪里，不动屏幕。加 --live 才真点。")

    store = _load_store(cfg)
    print(store.summary())

    missing = [k for k in ("hand", "play", "btn_play") if not cfg.get("boxes", {}).get(k)]
    if missing:
        print(f"\n缺少必要的区域标定: {missing}")
        print("先运行: python main.py calibrate")
        sys.exit(2)

    s = _src(cfg)
    jrn = Journal(cfgmod.resolve_path(cfg.get("logs", "logs")),
                  max_mb=float(cfg.get("log_max_mb", 24)))
    rt = Runtime(cfg)
    runner = Runner(cfg, s, store, jrn, rt, verbose=not args.quiet)

    # 初始手牌：必须是完整的 17/20 张才算开局，否则等（发牌动画/等待房读到
    # 3 张牌就开始打，是之前"乱打"的根源）
    print("\n读取初始手牌…")
    hand = None
    prev = None
    stable = 0
    for _ in range(90):
        frame = s.fresh_frame(0.5)
        hand = runner.rec.read_hand(frame, cfg["boxes"]["hand"])
        n = len(hand.cards) if hand and not hand.empty else -1
        if n in (17, 20) and hand.cards == prev:
            stable += 1
        else:
            stable = 0
        prev = hand.cards if n >= 0 else None
        if stable >= 2:
            break
        if (_ + 1) % 10 == 0:
            print(f"  等待完整发牌… 当前读到: {n} 张")
    if hand and len(hand.cards) in (17, 20):
        runner.board.set_hand(hand.cards)
        runner.stable_hand = sorted(hand.cards)
        runner.prev_hand = sorted(hand.cards)
        runner.board.phase = "playing"
        print(f"初始手牌({len(hand.cards)}): {C.fmt(hand.cards)}")
    else:
        print("没等到完整发牌，进入循环后会边等边试。")

    print(f"状态文件: {rt.state_md}")
    print(f"把决策编号写进: {rt.action_txt}")
    try:
        runner.run(duration=args.duration)
    finally:
        jrn.close()
        s.close()
        print("\n" + jrn.stats())


# --------------------------------------------------------------------------

def _rt_dir(cfg) -> str:
    d = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime")
    os.makedirs(d, exist_ok=True)
    return d


def _save_overlay(frame, hand_box, slots, path, play_box=None) -> None:
    """把切分/识别框画到一张图上，覆盖写同一个文件。

    这是唯一的图片输出，而且：
      - 固定文件名，覆盖不累积
      - 只在 learn/debug 时生成
      - 运行时主循环完全不产生图片
    """
    from PIL import Image, ImageDraw
    img = Image.fromarray(frame).convert("RGB")
    d = ImageDraw.Draw(img)
    hx, hy, hw, hh = hand_box
    for i, s in enumerate(slots):
        x0 = hx + s.x
        d.rectangle([x0, hy, x0 + s.w, hy + hh - 1], outline=(0, 200, 255), width=2)
        if i < 10:
            d.text((x0 + 2, hy + 2), str(i), fill=(255, 220, 0))
    d.rectangle([hx, hy, hx + hw, hy + hh], outline=(0, 255, 120), width=3)
    if play_box:
        px, py, pw, ph = play_box
        d.rectangle([px, py, px + pw, py + ph], outline=(255, 80, 80), width=3)
    try:
        img.save(path)
    except OSError:
        # 文件被看图软件锁定等情况下不中断采集；换一个临时名再试一次
        try:
            img.save(path + ".tmp", format="PNG")
            print("  （_debug_hand.png 被占用，已写到 _debug_hand.png.tmp）")
        except OSError as e:
            print(f"  （示意图像保存失败，忽略: {e}）")


def build_parser():
    ap = argparse.ArgumentParser("ddz", description="屏幕驱动斗地主框架")
    ap.add_argument("--config", default=cfgmod.CONFIG_PATH)
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("probe", help="检查设备与抓帧性能").set_defaults(fn=cmd_probe)

    p = sub.add_parser("calibrate", help="圈定区域")
    p.add_argument("--port", type=int, default=8765)
    p.set_defaults(fn=cmd_calibrate)

    sub.add_parser("learn", help="采集牌面模板").set_defaults(fn=cmd_learn)
    sub.add_parser("selftest", help="模板自检").set_defaults(fn=cmd_selftest)

    p = sub.add_parser("serve", help="启动 HTTP 接入服务（给 AI 用）")
    p.add_argument("--port", type=int, default=8770)
    p.set_defaults(fn=cmd_serve)

    p = sub.add_parser("debug", help="单帧识别调试")
    p.add_argument("--frames", type=int, default=20)
    p.add_argument("--interval", type=float, default=0.4)
    p.set_defaults(fn=cmd_debug)

    p = sub.add_parser("run", help="主循环")
    p.add_argument("--live", action="store_true", help="真的点击屏幕")
    p.add_argument("--duration", type=float, default=None, help="运行多少秒后停止")
    p.add_argument("--quiet", action="store_true")
    p.set_defaults(fn=cmd_run)
    return ap


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    args = build_parser().parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
