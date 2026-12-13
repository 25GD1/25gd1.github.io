"""端到端链路验证（不需要游戏，用合成牌面）。

验证的核心命题：**学习和识别必须走同一条提取路径**。
测试流程刻意和真实使用完全一致——
  1. 拼一排层叠的手牌
  2. 自动切分定位每张牌
  3. 用已知点数"学习"这些切片（模拟用户输入序列）
  4. 再对同一张图做识别
如果这条链路有 bug，这里一定暴露。
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ddz import cards as C
from ddz import imaging as im
from ddz.recognizer import Recognizer, detect_slots, patch_for_slot
from ddz.templates import TemplateStore

CARD_W, CARD_H = 56, 80
SUITS = {"S": "\u2660", "H": "\u2665", "C": "\u2663", "D": "\u2666"}
RED = {"H", "D"}

_font = None
_font_big = None


def _fonts():
    global _font, _font_big
    if _font is None:
        for p in (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\arial.ttf"):
            if os.path.exists(p):
                _font = ImageFont.truetype(p, 20)
                _font_big = ImageFont.truetype(p, 40)
                break
        else:
            _font = ImageFont.load_default()
            _font_big = _font
    return _font, _font_big


def draw_card(rank: int, suit: str = "S") -> np.ndarray:
    f, fb = _fonts()
    img = Image.new("RGB", (CARD_W, CARD_H), (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, CARD_W - 1, CARD_H - 1], radius=5,
                        fill=(255, 255, 255), outline=(30, 30, 30), width=2)
    color = (200, 20, 40) if suit in RED else (20, 20, 20)
    d.text((5, 2), C.name(rank), font=f, fill=color)
    d.text((5, 24), SUITS[suit], font=f, fill=color)
    d.text((CARD_W // 2 - 12, CARD_H // 2 + 2), SUITS[suit], font=fb, fill=color)
    return np.asarray(img, dtype=np.uint8)


def strip(cards, step=26, gap=0):
    total = step * (len(cards) - 1) + CARD_W + 2 * gap
    canvas = Image.new("RGB", (total, CARD_H + 2 * gap), (18, 60, 40))
    for i, (rank, suit) in enumerate(cards):
        canvas.paste(Image.fromarray(draw_card(rank, suit)), (gap + i * step, gap))
    return np.asarray(canvas, dtype=np.uint8)


def run_once(hand, corner, label):
    img = strip(hand)
    gray = im.to_gray(img)
    slots = detect_slots(gray)
    if len(slots) != len(hand):
        print(f"  [{label}] !! 切分 {len(slots)} != {len(hand)}，跳过")
        return False, 0.0

    store = TemplateStore()
    for (rank, suit), slot in zip(hand, slots):
        store.add(rank, patch_for_slot(gray, slot, corner))

    rec = Recognizer(store, {"corner": corner} if corner else {})
    rd = rec.read_hand(img, (0, 0, img.shape[1], img.shape[0]))
    want = sorted(r for r, _ in hand)
    got = sorted(rd.cards)
    ok = want == got
    hit = sum(1 for a, b in zip(want, got) if a == b)
    print(f"  [{label}] 期望 {C.fmt(want)}")
    print(f"           识别 {C.fmt(got)}")
    print(f"           逐位 {hit}/{len(want)}  conf {rd.confidence:.3f} "
          f"margin {rd.margin:.3f}  {'OK' if ok else 'FAIL'}")
    return ok, rd.confidence


def main():
    print("== 1. 同点数不同花色的匹配度 ==")
    base = draw_card(5, "S")
    for s in SUITS:
        other = draw_card(5, s)
        full = im.ncc(base, other)
        corner = im.ncc(im.crop(base, (2, 0, 26, 48)), im.crop(other, (2, 0, 26, 48)))
        print(f"  S5 vs {SUITS[s]}5 : 整张 {full:.3f}   角标区 {corner:.3f}")

    rng = np.random.default_rng(7)
    deck = [(r, s) for r in range(3, 16) for s in ("S", "H", "C", "D")]
    rng.shuffle(deck)
    hand17 = sorted(deck[:17], key=lambda x: x[0])

    print("\n== 2. 整条可见边做模板 (corner=None) ==")
    ok1, c1 = run_once(hand17, None, "整条边")

    print("\n== 3. 左上角标区做模板 (corner=[2,0,26,48]) ==")
    ok2, c2 = run_once(hand17, [2, 0, 26, 48], "角标区")

    print("\n== 4. 不同张数（验证露出宽度变化下是否稳定）==")
    for n in (10, 5, 3):
        sub = sorted(deck[:n], key=lambda x: x[0])
        run_once(sub, [2, 0, 26, 48], f"{n}张")

    print("\n结论:")
    print(f"  corner=None : {'可用' if ok1 else '不可用'} (conf {c1:.3f})")
    print(f"  corner 角标 : {'可用' if ok2 else '不可用'} (conf {c2:.3f})")
    return 0 if ok2 else 1


if __name__ == "__main__":
    sys.exit(main())
