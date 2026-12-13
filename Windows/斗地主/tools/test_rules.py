import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from collections import Counter
from ddz import cards as C, rules as R

fails = []
def eq(got, want, tag):
    if got != want:
        fails.append(f"{tag}: got {got} want {want}")

def T(s):
    return R.classify(C.parse(s))

# ---- 牌型判定 ----
cases = [
    ("3", R.PType.SINGLE, 1),
    ("33", R.PType.PAIR, 1),
    ("333", R.PType.TRIPLE, 1),
    ("3333", R.PType.BOMB, 1),
    ("16 17", R.PType.ROCKET, 1),
    ("3334", R.PType.TRIPLE_SINGLE, 1),
    ("33344", R.PType.TRIPLE_PAIR, 1),
    ("34567", R.PType.STRAIGHT, 5),
    ("3456789 10 J", R.PType.STRAIGHT, 9),
    ("334455", R.PType.PAIRS_CHAIN, 3),
    ("333444", R.PType.PLANE, 2),
    ("333444555", R.PType.PLANE, 3),
    ("33344456", R.PType.PLANE_SINGLE, 2),
    ("3334445566", R.PType.PLANE_PAIR, 2),
    ("3333 4 5", R.PType.FOUR_TWO_SINGLE, 1),
    ("33334455", R.PType.FOUR_TWO_PAIR, 1),
]
for s, want_type, want_len in cases:
    p = T(s)
    if p is None:
        fails.append(f"classify {s!r} -> None, want {want_type.name}")
    else:
        eq(p.type, want_type, f"classify({s}).type")
        eq(p.length, want_len, f"classify({s}).length")

# 非法牌型
for s in ["34", "334", "3456", "234", "33334444", "16 3"]:
    if T(s) is not None:
        fails.append(f"classify({s!r}) 应为非法, 得到 {T(s)}")

# 2 和王不能连
for s in ["JQKA2", "10JQKA2"]:
    if T(s) is not None and T(s).type == R.PType.STRAIGHT:
        fails.append(f"{s} 不该是顺子")

# ---- 比较 ----
def B(a, b):
    pa, pb = T(a), (T(b) if b else None)
    assert pa is not None, f"beats: {a!r} 不是合法牌型"
    return R.beats(pa, pb)

tests = [
    ("44", "33", True), ("33", "44", False),
    ("3333", "AA", True),          # 炸弹压对子
    ("AA", "3333", False),
    ("16 17", "3333", True),       # 王炸压炸弹
    ("3333", "16 17", False),
    ("5555", "3333", True),
    ("45678", "34567", True),
    ("34567", "45678", False),
    ("345678", "34567", False),    # 长度不同不能比
    ("333444", "555666", False),   # 飞机长度相同比 key
    ("3334", "3335", False),
    ("5553", "3334", True),
]
for a, b, want in tests:
    eq(B(a, b), want, f"beats({a},{b})")

# ---- 枚举 ----
hand = Counter(C.parse("3344556677 8 9 10 J Q K A 2 16"))
mv = R.enumerate_moves(hand, None, limit=200)
print(f"自由出牌枚举 {len(mv)} 个，示例：")
for m in mv[:8]:
    print("   ", m, f"score={m.score:.1f}")
if len(mv) < 20:
    fails.append(f"自由出牌枚举过少: {len(mv)}")

last = T("8")
mv2 = R.enumerate_moves(hand, last, limit=200)
bad = [m for m in mv2 if not R.beats(m.play, last)]
if bad:
    fails.append(f"跟牌枚举含非法项: {bad[:3]}")
print(f"\n跟 8 的合法回应 {len(mv2)} 个：")
for m in mv2[:8]:
    print("   ", m)

# 跟单张2：只有王和炸弹能压，普通单张（key<=15）不允许
mv3 = R.enumerate_moves(Counter(C.parse("3 4 5 3333 16 17")), T("2"), limit=50)
kinds = {m.play.type for m in mv3}
print("\n跟单张2 的可选类型:", [k.name for k in kinds])
bad3 = [m for m in mv3 if m.play.type == R.PType.SINGLE and m.play.key <= 15]
if bad3:
    fails.append(f"单张2 被普通单张压过: {bad3[:3]}")
if not any(m.play.type == R.PType.SINGLE and m.play.key > 15 for m in mv3):
    fails.append("单张2 应能被大小王单张压过")

# ---- 手数估算 ----
eq(R.est_hands(Counter(C.parse("34567"))), 1, "est_hands 顺子")
eq(R.est_hands(Counter(C.parse("33 44 55"))), 1, "est_hands 连对")
eq(R.est_hands(Counter(C.parse("3 5 7 9"))), 4, "est_hands 四单张")

print("\n" + ("全部通过 ✓" if not fails else "失败:\n" + "\n".join(fails)))
sys.exit(1 if fails else 0)
