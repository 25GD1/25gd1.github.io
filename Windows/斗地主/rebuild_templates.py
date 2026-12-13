# 重建模板库: 用 peek_hand.py 保存的帧(runtime/_peek_frame.npy)学习, 避免竞态
import sys
import numpy as np
sys.path.insert(0, r"C:\Users\21305\Desktop\斗地主")
from ddz.config import load
from ddz import imaging as im
from ddz.recognizer import detect_slots, patch_for_slot, Recognizer
from ddz.templates import TemplateStore
from ddz import cards as C

cfg = load()
box = cfg["boxes"]["hand"]
rec_cfg = cfg.get("recognizer", {})

# 屏幕从左到右的标签, 由我看图后填入
LABELS = sys.argv[1] if len(sys.argv) > 1 else ""

store = TemplateStore()
frame = np.load(r"C:\Users\21305\Desktop\斗地主\runtime\_peek_frame.npy")
gray = im.to_gray(im.crop(frame, box))
slots = detect_slots(gray, count=None, step_hint=rec_cfg.get("hand_step"),
                     min_w=int(rec_cfg.get("min_card_w", 10)))
seq = C.parse_order(LABELS)
print(f"slots={len(slots)} labels={len(seq)}")
assert len(slots) == len(seq), "数量不匹配"
corner = rec_cfg.get("corner")
for slot, rank in zip(slots, seq):
    store.add(rank, patch_for_slot(gray, slot, corner))
store.save(r"C:\Users\21305\Desktop\斗地主\templates\cards.npz")
print("重建:", store.summary())

# 验证: 用同一帧读回
rec = Recognizer(store, rec_cfg)
rd = rec.read_hand(frame, box)
print("读回:", C.fmt(rd.cards), "conf=", round(rd.confidence, 3))
print("期望:", C.fmt(sorted(seq)), "一致:", sorted(rd.cards) == sorted(seq))
