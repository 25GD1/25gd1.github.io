# 轮询等待发牌: 手牌区连续两次出现>=15个切片视为发牌完成
import sys, time
sys.path.insert(0, r"C:\Users\21305\Desktop\斗地主")
from ddz.config import load
from ddz.sources.adb import AdbSource
from ddz import imaging as im
from ddz.recognizer import detect_slots

c = load(); s = AdbSource(adb_path=c["adb"]["path"], serial=c["adb"].get("serial"))
box = c["boxes"]["hand"]
stable = 0
for i in range(40):
    time.sleep(2)
    n = len(detect_slots(im.to_gray(im.crop(s.grab_once(), box))))
    print(i, "slots=", n, flush=True)
    stable = stable + 1 if n >= 15 else 0
    if stable >= 2:
        print("stable deal"); break
