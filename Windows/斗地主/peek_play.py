# 抓出牌区看看识别区里到底有什么
import sys
import numpy as np
sys.path.insert(0, r"C:\Users\21305\Desktop\斗地主")
from PIL import Image
from ddz.config import load
from ddz.sources.adb import AdbSource
from ddz import imaging as im

c = load()
s = AdbSource(adb_path=c["adb"]["path"], serial=c["adb"].get("serial"))
frame = s.grab_once()
for name in ("play", "play_left", "play_right"):
    b = c.get("boxes", {}).get(name)
    if not b:
        continue
    crop = im.crop(frame, b)
    Image.fromarray(crop).save(rf"C:\Users\21305\Desktop\斗地主\runtime\_peek_{name}.png")
    print(name, b, "saved, std=", round(float(im.to_gray(crop).std()), 1))
