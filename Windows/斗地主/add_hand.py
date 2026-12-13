# 增量入库: 把 _peek_frame.npy 的手牌按标签加入现有模板库
# 用法: python add_hand.py "2222QQQQTT9988884"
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
labels = sys.argv[1] if len(sys.argv) > 1 else ""
assert labels, "用法: python add_hand.py <从左到右的牌> [张数]"
count = int(sys.argv[2]) if len(sys.argv) > 2 else None

store = TemplateStore.load(r"C:\Users\21305\Desktop\斗地主\templates\cards.npz")
frame = np.load(r"C:\Users\21305\Desktop\斗地主\runtime\_peek_frame.npy")
gray = im.to_gray(im.crop(frame, box))
slots = detect_slots(gray, count=count, step_hint=rec_cfg.get("hand_step"),
                     min_w=int(rec_cfg.get("min_card_w", 10)))
seq = C.parse_order(labels)
print(f"slots={len(slots)} labels={len(seq)}")
assert len(slots) == len(seq), "数量不匹配"
corner = rec_cfg.get("corner")
for slot, rank in zip(slots, seq):
    store.add(rank, patch_for_slot(gray, slot, corner))
store.save(r"C:\Users\21305\Desktop\斗地主\templates\cards.npz")
print("入库:", store.summary())

rec = Recognizer(store, rec_cfg)
rd = rec.read_hand(frame, box)
print("读回:", C.fmt(rd.cards), "conf=", round(rd.confidence, 3))
