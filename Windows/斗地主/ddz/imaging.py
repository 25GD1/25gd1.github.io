"""纯 numpy 图像工具。

刻意不依赖 OpenCV：
  - 用户机器上装 cv2 经常因为 wheel / 编译问题卡住
  - 这里需要的算子只有灰度、缩放、投影、归一化互相关，numpy 足够
  - 少一个依赖，框架就能在更多机器上活下来
"""
from __future__ import annotations

from typing import List, Optional, Sequence, Tuple

import numpy as np


# --------------------------------------------------------------------------
# 基础
# --------------------------------------------------------------------------

def to_gray(img: np.ndarray) -> np.ndarray:
    """RGB(A) -> 灰度 uint8。"""
    if img.ndim == 2:
        return img
    if img.shape[2] >= 3:
        rgb = img[:, :, :3].astype(np.float32)
        g = rgb[:, :, 0] * 0.299 + rgb[:, :, 1] * 0.587 + rgb[:, :, 2] * 0.114
        return g.astype(np.uint8)
    return np.repeat(img[:, :, :1], 3, axis=2).mean(axis=2).astype(np.uint8)


def crop(img: np.ndarray, box: Sequence[int]) -> np.ndarray:
    """box = (x, y, w, h)，越界自动裁剪到图像范围内。"""
    x, y, w, h = [int(v) for v in box]
    H, W = img.shape[:2]
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(W, x + w), min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return np.zeros((1, 1) + img.shape[2:], dtype=img.dtype)
    return img[y0:y1, x0:x1]


def resize(img: np.ndarray, size: Tuple[int, int]) -> np.ndarray:
    """双线性缩放。size = (w, h)。"""
    tw, th = int(size[0]), int(size[1])
    if tw <= 0 or th <= 0:
        raise ValueError("resize 尺寸必须为正")
    h, w = img.shape[:2]
    if h == th and w == tw:
        return img.copy()

    ys = (np.arange(th) + 0.5) * (h / th) - 0.5
    xs = (np.arange(tw) + 0.5) * (w / tw) - 0.5
    ys = np.clip(ys, 0, h - 1)
    xs = np.clip(xs, 0, w - 1)
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    wy = (ys - y0).reshape(-1, 1)
    wx = (xs - x0).reshape(1, -1)

    src = img.astype(np.float32)
    if src.ndim == 3:
        wy = wy[:, :, None]
        wx = wx[:, :, None]
    top = src[y0][:, x0] * (1 - wx) + src[y0][:, x1] * wx
    bot = src[y1][:, x0] * (1 - wx) + src[y1][:, x1] * wx
    out = top * (1 - wy) + bot * wy
    return out.astype(img.dtype)


def norm(a: np.ndarray) -> np.ndarray:
    """按 均值/标准差 归一化，抵消亮度与对比度差异。"""
    f = a.astype(np.float32)
    f = f - f.mean()
    s = f.std()
    if s < 1e-6:
        return np.zeros_like(f)
    return f / s


def ncc(a: np.ndarray, b: np.ndarray) -> float:
    """归一化互相关（Pearson 相关系数），范围 [-1, 1]。

    norm() 之后每个向量标准差为 1，因此点积除以元素个数即为相关系数。
    """
    if a.shape != b.shape:
        b = resize(b, (a.shape[1], a.shape[0]))
    fa = norm(a).ravel()
    fb = norm(b).ravel()
    n = fa.size
    if n == 0:
        return 0.0
    return float(np.dot(fa, fb) / n)


# --------------------------------------------------------------------------
# 投影 / 边界
# --------------------------------------------------------------------------

def col_edge_profile(gray: np.ndarray) -> np.ndarray:
    """列方向垂直边缘强度：每列与其右邻列的像素差之和。

    牌与牌之间往往有一条明显的分割线或阴影，会在该位置上产生尖峰。
    """
    if gray.shape[1] < 2:
        return np.zeros(gray.shape[1], dtype=np.float64)
    g = gray.astype(np.int16)
    diff = np.abs(np.diff(g, axis=1))
    return diff.sum(axis=0).astype(np.float64)


def col_dark_profile(gray: np.ndarray) -> np.ndarray:
    """每列的平均亮度。牌间隙通常是背景色（偏暗或偏亮），形成低谷/高峰。"""
    return gray.mean(axis=0).astype(np.float64)


def find_peaks(profile: np.ndarray, min_distance: int, threshold_ratio: float = 0.35) -> List[int]:
    """简易峰值检测：高于 threshold_ratio * max 的局部极大值，且彼此间隔足够。"""
    if profile.size == 0:
        return []
    p = profile.astype(np.float64)
    mx = p.max()
    if mx <= 0:
        return []
    thr = mx * threshold_ratio
    cand = []
    for i in range(1, len(p) - 1):
        if p[i] >= thr and p[i] >= p[i - 1] and p[i] >= p[i + 1]:
            cand.append(i)
    # 按强度从大到小贪心保留，保证最小间隔
    cand.sort(key=lambda i: -p[i])
    kept: List[int] = []
    for i in cand:
        if all(abs(i - k) >= min_distance for k in kept):
            kept.append(i)
    return sorted(kept)


def segment_by_width(width: int, count: int, overlap: float = 0.0) -> List[Tuple[int, int]]:
    """在 width 内等分出 count 个切片，(起始, 宽度)。

    overlap>0 表示牌是层叠摆放的，每张牌只露出一部分 —— 此时步长 < 单个牌宽。
    """
    if count <= 0:
        return []
    slots = []
    # 步长：若给定 overlap（0~0.9，表示遮住的比例），牌宽 = step / (1-overlap)
    step = width / count
    card_w = step if overlap <= 0 else step / max(0.15, 1.0 - overlap)
    for i in range(count):
        x = int(round(i * step))
        w = int(round(card_w))
        if x + w > width:
            w = width - x
        slots.append((max(0, x), max(1, w)))
    return slots


# --------------------------------------------------------------------------
# 模板搜索
# --------------------------------------------------------------------------

def fit_pad(img: np.ndarray, size: Tuple[int, int], pad: Optional[int] = None) -> np.ndarray:
    """等比缩放后居中填充到目标尺寸。

    为什么不能直接 resize：斗地主手牌是层叠的，每张牌只露出一条窄边，
    而"露出多宽"会随手牌张数变化。直接拉伸到固定尺寸会把同一张牌
    在不同张数下变成不同形状，模板永远对不上。等比缩放才能保证
    "同一张牌，不管露出多宽，缩完之后看起来一样"。
    """
    tw, th = int(size[0]), int(size[1])
    h, w = img.shape[:2]
    if h <= 0 or w <= 0:
        return np.full((th, tw) + img.shape[2:], 0 if pad is None else pad, dtype=np.uint8)
    s = min(tw / w, th / h)
    nw = max(1, int(round(w * s)))
    nh = max(1, int(round(h * s)))
    small = resize(img, (nw, nh))
    fill = int(img.mean()) if pad is None else int(pad)
    shape = (th, tw) + (img.shape[2:] if img.ndim == 3 else ())
    canvas = np.full(shape, fill, dtype=np.uint8)
    ox, oy = (tw - nw) // 2, (th - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw] = small
    return canvas


def sliding_match(gray: np.ndarray, tmpl: np.ndarray, step: int = 2) -> Tuple[float, int, int]:
    """在 gray 里滑动搜索 tmpl，返回 (最高分, x, y)。用于定位小型元素。"""
    th, tw = tmpl.shape[:2]
    H, W = gray.shape[:2]
    if th > H or tw > W:
        return -1.0, 0, 0
    best, bx, by = -1.0, 0, 0
    for y in range(0, H - th + 1, step):
        for x in range(0, W - tw + 1, step):
            s = ncc(gray[y:y + th, x:x + tw], tmpl)
            if s > best:
                best, bx, by = s, x, y
    return best, bx, by


def color_ratio(img: np.ndarray, color: Tuple[int, int, int], tol: int = 40) -> float:
    """区域内接近某颜色的像素占比。用于判断按钮是否高亮/可点击。"""
    if img.ndim != 3:
        return 0.0
    d = np.abs(img[:, :, :3].astype(np.int16) - np.array(color, dtype=np.int16))
    hit = (d.max(axis=2) <= tol)
    return float(hit.mean())
