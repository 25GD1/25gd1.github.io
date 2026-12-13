import sys
sys.path.insert(0, r"C:\Users\21305\Desktop\斗地主")
from ddz.config import load
from ddz.sources.adb import AdbSource
from ddz import imaging as im
from ddz.recognizer import detect_slots
from ddz.cli import _save_overlay, _rt_dir
import os, json
import numpy as np

cfg = load()
src = AdbSource(adb_path=cfg["adb"]["path"], serial=cfg["adb"].get("serial"))
frame = src.grab_once()
np.save(r"C:\Users\21305\Desktop\斗地主\runtime\_peek_frame.npy", frame)
box = cfg["boxes"]["hand"]
gray = im.to_gray(im.crop(frame, box))
slots = detect_slots(gray, count=None, step_hint=None, min_w=10)
print("slots:", len(slots))
_save_overlay(frame, box, slots, os.path.join(_rt_dir(cfg), "_debug_hand.png"))
print("saved")
