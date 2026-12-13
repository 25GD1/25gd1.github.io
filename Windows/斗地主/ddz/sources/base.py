"""采集源抽象。

框架只依赖这个接口。换游戏、换设备、换采集方式（adb / 窗口 / 回放）
都只需要换一个实现，识别层、规则层、决策层一行都不用改。
"""
from __future__ import annotations

from typing import Optional, Protocol, Tuple

import numpy as np


class FrameSource(Protocol):
    def size(self) -> Tuple[int, int]:
        """返回 (宽, 高)，单位像素。"""
        ...

    def grab(self) -> np.ndarray:
        """抓一帧，返回 (H, W, 3) uint8 RGB。

        实现必须保证：不产生任何磁盘文件，返回的数组与内部缓冲无关
        （否则下一帧会把它覆盖掉）。
        """
        ...

    def tap(self, x: int, y: int) -> None:
        ...

    def close(self) -> None:
        ...


class NullSource:
    """占位实现，用于纯离线跑规则引擎/单测。"""

    def size(self) -> Tuple[int, int]:
        return (1920, 1080)

    def grab(self) -> np.ndarray:
        raise RuntimeError("NullSource 不能抓帧")

    def tap(self, x: int, y: int) -> None:
        pass

    def close(self) -> None:
        pass
