"""通过 adb 采集模拟器画面并注入点击。

为什么不用截 Windows 窗口：
  - 窗口被遮挡、最小化、拖动位置，窗口截图就会取到别的东西
  - 模拟器缩放会引入非整数倍插值，牌面边缘发虚，模板匹配直接掉点
  - adb 的 exec-out 走的是模拟器内部渲染缓冲，拿到的就是原始像素

性能设计（实测数据，1920x1080）：
  - 每次 subprocess 调 adb.exe 有 ~200ms 固定启动开销，逐帧调用只能到 4.5fps
  - 改成"设备内循环截屏 + 流式读取"后降到 ~119ms/帧（8.4fps），够用

帧生命周期：后台线程只保留"最新一帧"的字节，新帧到达直接覆盖旧帧，
不存在队列、不存在目录、不写磁盘。grab() 时才解码这一帧。
整个框架里没有"截图文件夹"这种东西。
"""
from __future__ import annotations

import io
import random
import struct
import subprocess
import threading
import time
from typing import List, Optional, Tuple

import numpy as np

ADB_DEFAULT = r"E:\软件\leidian\LDPlayer9\adb.exe"
PNG_SIG = b"\x89PNG\r\n\x1a\n"


class AdbError(RuntimeError):
    pass


class _StreamReader:
    """常驻读取 `while true; do screencap -p; done` 的输出，只留最新一帧。"""

    def __init__(self, adb_path: str, serial: str):
        self.adb_path = adb_path
        self.serial = serial
        self._latest: Optional[bytes] = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self.frames = 0
        self.decode_fail = 0
        self.proc: Optional[subprocess.Popen] = None
        self._thread = threading.Thread(target=self._loop, name="adb-stream", daemon=True)
        self._start()

    def _start(self) -> None:
        cmd = [self.adb_path, "-s", self.serial, "exec-out",
               "while true; do screencap -p; done"]
        self.proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
        self._thread = threading.Thread(target=self._loop, name="adb-stream", daemon=True)
        self._thread.start()

    def _loop(self) -> None:
        buf = b""
        proc = self.proc
        assert proc is not None and proc.stdout is not None
        out = proc.stdout
        while not self._stop.is_set():
            try:
                chunk = out.read(65536)
            except Exception:
                break
            if not chunk:
                break
            buf += chunk
            # 从缓冲里切出所有完整 PNG，最后一帧留下
            while True:
                i = buf.find(PNG_SIG)
                if i < 0:
                    # 没有签名，只保留尾部可能的半个签名
                    if len(buf) > 4096:
                        buf = buf[-len(PNG_SIG):]
                    break
                j = buf.find(b"IEND", i)
                if j < 0:
                    buf = buf[i:]
                    if len(buf) > 8 * 1024 * 1024:     # 防御：异常数据
                        buf = buf[-len(PNG_SIG):]
                    break
                end = j + 8                               # IEND + crc
                frame = buf[i:end]
                buf = buf[end:]
                with self._lock:
                    self._latest = frame
                self.frames += 1
            # 缓冲别无限涨
            if len(buf) > 16 * 1024 * 1024:
                buf = b""

    def get_latest(self) -> Optional[bytes]:
        with self._lock:
            return self._latest

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None and not self._stop.is_set()

    def stop(self) -> None:
        self._stop.set()
        try:
            if self.proc and self.proc.poll() is None:
                self.proc.terminate()
        except Exception:
            pass


class AdbSource:
    def __init__(self, adb_path: str = ADB_DEFAULT, serial: Optional[str] = None,
                 timeout: float = 10.0, stream: bool = True):
        self.adb_path = adb_path
        self.serial = serial
        self.timeout = timeout
        self.use_stream = stream
        self._size: Optional[Tuple[int, int]] = None
        self._stream: Optional[_StreamReader] = None
        self._last_frame: Optional[np.ndarray] = None
        self.frame_count = 0
        self.bytes_saved_to_disk = 0        # 永远保持 0，写进日志自证"没落盘"
        self._verify()

    # ---------------- 基础 ----------------

    def _run(self, args: List[str], binary: bool = False):
        cmd = [self.adb_path]
        if self.serial:
            cmd += ["-s", self.serial]
        cmd += args
        try:
            r = subprocess.run(cmd, capture_output=True, timeout=self.timeout)
        except subprocess.TimeoutExpired as e:
            raise AdbError(f"adb 超时: {' '.join(args)}") from e
        except FileNotFoundError as e:
            raise AdbError(f"找不到 adb: {self.adb_path}") from e
        if r.returncode != 0 and not binary:
            msg = (r.stderr or b"").decode("utf-8", "replace").strip()
            raise AdbError(f"adb 失败({r.returncode}): {' '.join(args)} :: {msg}")
        return r.stdout if binary else r.stdout.decode("utf-8", "replace")

    def _verify(self) -> None:
        out = self._run(["devices"])
        lines = [l.strip() for l in out.splitlines() if l.strip()]
        devs = [l.split("\t")[0] for l in lines[1:] if "\tdevice" in l]
        if not devs:
            raise AdbError("没有已连接的设备。请先启动模拟器，或用 adb connect 连上。")
        if self.serial is None:
            self.serial = next((d for d in devs if d.startswith("emulator-")), devs[0])

    # ---------------- 画面 ----------------

    def size(self) -> Tuple[int, int]:
        if self._size is None:
            out = self._run(["shell", "wm", "size"])
            for tok in out.replace(":", " ").split():
                if "x" in tok:
                    a, _, b = tok.partition("x")
                    if a.isdigit() and b.isdigit():
                        self._size = (int(a), int(b))
                        break
            if self._size is None:
                self._size = (1920, 1080)
        return self._size

    def _ensure_stream(self) -> _StreamReader:
        if self._stream is None or not self._stream.alive():
            if self._stream is not None:
                self._stream.stop()
            self._stream = _StreamReader(self.adb_path, self.serial or "")
            # 等第一帧
            deadline = time.time() + 5.0
            while time.time() < deadline and self._stream.get_latest() is None:
                time.sleep(0.02)
        return self._stream

    def grab(self) -> np.ndarray:
        """抓一帧 RGB。优先用常驻流，失败退回一次性调用。"""
        if self.use_stream:
            try:
                return self._grab_stream()
            except Exception:
                pass
        return self.grab_once()

    def _grab_stream(self) -> np.ndarray:
        st = self._ensure_stream()
        data = st.get_latest()
        if data is None:
            raise AdbError("截屏流尚未就绪")
        from PIL import Image
        img = Image.open(io.BytesIO(data)).convert("RGB")
        arr = np.ascontiguousarray(np.asarray(img, dtype=np.uint8))
        self._last_frame = arr
        self.frame_count += 1
        return arr

    def grab_once(self) -> np.ndarray:
        """单次调用，约 220ms。标定、诊断时用。"""
        data = self._run(["exec-out", "screencap", "-p"], binary=True)
        if not data:
            raise AdbError("PNG 截图为空")
        from PIL import Image
        img = Image.open(io.BytesIO(data)).convert("RGB")
        arr = np.ascontiguousarray(np.asarray(img, dtype=np.uint8))
        self._last_frame = arr
        self.frame_count += 1
        return arr

    def fresh_frame(self, min_age: float = 0.0) -> np.ndarray:
        """等一帧"足够新"的画面再返回，避免读到出牌动画的中间态。"""
        if min_age > 0:
            time.sleep(min_age)
        return self.grab()

    # ---------------- 输入 ----------------

    def tap(self, x: int, y: int, jitter: int = 0, rng: Optional[random.Random] = None) -> None:
        rng = rng or random
        if jitter > 0:
            x += rng.randint(-jitter, jitter)
            y += rng.randint(-jitter, jitter)
        w, h = self.size()
        x = max(0, min(w - 1, int(x)))
        y = max(0, min(h - 1, int(y)))
        self._run(["shell", "input", "tap", str(x), str(y)])

    def swipe(self, x1: int, y1: int, x2: int, y2: int, ms: int = 300) -> None:
        self._run(["shell", "input", "swipe", str(x1), str(y1), str(x2), str(y2), str(ms)])

    def close(self) -> None:
        if self._stream:
            self._stream.stop()
            self._stream = None
        self._last_frame = None

    # ---------------- 诊断 ----------------

    def probe(self) -> dict:
        w, h = self.size()
        info = {"serial": self.serial, "size": [w, h], "adb": self.adb_path}
        try:
            info["density"] = self._run(["shell", "wm", "density"]).strip()
        except AdbError:
            pass
        try:
            info["android"] = self._run(["shell", "getprop", "ro.build.version.release"]).strip()
        except AdbError:
            pass
        try:
            info["focus"] = self._run(
                ["shell", "dumpsys", "window"]).split("mCurrentFocus=")[-1].splitlines()[0].strip()
        except Exception:
            pass
        ts = []
        for _ in range(5):
            t = time.perf_counter()
            self.grab()
            ts.append((time.perf_counter() - t) * 1000)
        ts.sort()
        info["grab_median_ms"] = round(ts[len(ts) // 2], 1)
        info["grab_fps"] = round(1000 / max(1e-6, ts[len(ts) // 2]), 1)
        info["stream_frames"] = self._stream.frames if self._stream else 0
        return info
