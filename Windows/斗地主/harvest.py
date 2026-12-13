# 收割器: 循环等新发牌, 抓帧存图后退出, 供贴标签增量入库
# 用法: python harvest.py [最小张数]  （默认15；学完这一手自动退出）
import sys, time
import numpy as np
sys.path.insert(0, r"C:\Users\21305\Desktop\斗地主")
from ddz.config import load
from ddz.sources.adb import AdbSource
from ddz import imaging as im
from ddz.recognizer import detect_slots
from ddz.cli import _save_overlay, _rt_dir
import os

c = load(); s = AdbSource(adb_path=c["adb"]["path"], serial=c["adb"].get("serial"))
box = c["boxes"]["hand"]
min_n = int(sys.argv[1]) if len(sys.argv) > 1 else 15
stable = 0
for i in range(300):
    time.sleep(2)
    frame = s.grab_once()
    slots = detect_slots(im.to_gray(im.crop(frame, box)), count=None,
                         step_hint=None, min_w=10)
    stable = stable + 1 if len(slots) >= min_n else 0
    if stable >= 2:
        np.save(r"C:\Users\21305\Desktop\斗地主\runtime\_peek_frame.npy", frame)
        _save_overlay(frame, box, slots, os.path.join(_rt_dir(c), "_debug_hand.png"))
        print("harvested:", len(slots), "slots", flush=True)
        break
else:
    print("timeout waiting deal", flush=True)
