"""牌面模板库。

为什么用整张牌模板而不是 OCR 认角标数字：
  - 角标只有 8~12 个像素高，OCR 在这个尺度下错误率高得离谱
  - 斗地主同一花色的牌，整张牌的底色、花纹、点数位置完全一致，
    整张做模板匹配等于同时利用了"字形 + 排版 + 花色"，信噪比高一个量级
  - 纯 numpy 矩阵乘法就能算完，不吃 OCR 依赖

代价是需要标定一次：把每种点数拍几张真实牌面存下来。
这件事只做一次，之后 UI 不变就一直可用。
"""
from __future__ import annotations

import json
import os
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

from . import imaging as im
from . import cards as C

# 模板统一尺寸。太大浪费算力，太小丢细节。40x56 是实测比较平衡的取值。
DEFAULT_SIZE = (40, 56)


class TemplateStore:
    def __init__(self, size: Tuple[int, int] = DEFAULT_SIZE):
        self.size = (int(size[0]), int(size[1]))
        self._samples: Dict[int, List[np.ndarray]] = {}   # rank -> [归一化向量]
        self._matrix: Optional[np.ndarray] = None          # (M, D)
        self._row_rank: Optional[np.ndarray] = None        # (M,) 每行对应的 rank
        self._rank_cols: Dict[int, np.ndarray] = {}
        self._dirty = True

    # ---------------- 样本维护 ----------------

    def add(self, rank: int, patch: np.ndarray) -> None:
        """加入一张样本。patch 是 RGB 或灰度切片，任意尺寸。"""
        g = im.fit_pad(im.to_gray(patch), self.size)
        v = im.norm(g).ravel().astype(np.float32)
        if float(np.abs(v).sum()) < 1e-6:
            return                       # 纯色切片，没信息，丢掉
        self._samples.setdefault(int(rank), []).append(v)
        self._dirty = True

    def add_many(self, rank: int, patches: Sequence[np.ndarray]) -> None:
        for p in patches:
            self.add(rank, p)

    def sample_count(self, rank: int) -> int:
        return len(self._samples.get(int(rank), []))

    def total_samples(self) -> int:
        return sum(len(v) for v in self._samples.values())

    def covered_ranks(self) -> List[int]:
        return sorted(self._samples)

    def missing_ranks(self) -> List[int]:
        return [r for r in range(C.RANK_MIN, C.RANK_MAX + 1) if r not in self._samples]

    def clear_rank(self, rank: int) -> None:
        self._samples.pop(int(rank), None)
        self._dirty = True

    # ---------------- 编译与打分 ----------------

    def _build(self) -> None:
        rows: List[np.ndarray] = []
        ranks: List[int] = []
        for rank in sorted(self._samples):
            for v in self._samples[rank]:
                rows.append(v)
                ranks.append(rank)
        if not rows:
            self._matrix = None
            self._row_rank = None
            self._rank_cols = {}
            self._dirty = False
            return
        self._matrix = np.stack(rows).astype(np.float32)
        self._row_rank = np.array(ranks, dtype=np.int32)
        cols: Dict[int, np.ndarray] = {}
        for rank in sorted(self._samples):
            cols[rank] = np.where(self._row_rank == rank)[0]
        self._rank_cols = cols
        self._dirty = False

    @property
    def ranks(self) -> List[int]:
        return sorted(self._samples)

    def score_matrix(self, patches: Sequence[np.ndarray]) -> Tuple[np.ndarray, List[int]]:
        """对每个切片给出每个候选点数的得分。

        返回 (scores[n_patch, n_rank], rank_list)。
        """
        if self._dirty:
            self._build()
        rank_list = self.ranks
        if not rank_list or self._matrix is None or len(patches) == 0:
            return np.zeros((len(patches), 0), dtype=np.float32), rank_list

        D = self._matrix.shape[1]
        P = np.stack([
            im.norm(im.fit_pad(im.to_gray(p), self.size)).ravel().astype(np.float32)
            for p in patches
        ])
        S = (P @ self._matrix.T) / D          # (n, M) 相关系数
        out = np.zeros((S.shape[0], len(rank_list)), dtype=np.float32)
        for j, rank in enumerate(rank_list):
            idx = self._rank_cols[rank]
            out[:, j] = S[:, idx].max(axis=1)
        return out, rank_list

    # ---------------- 持久化 ----------------

    def save(self, path: str) -> None:
        if self._dirty:
            self._build()
        os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
        if self._matrix is None:
            data = np.zeros((0, self.size[0] * self.size[1]), dtype=np.float32)
            ranks = np.zeros((0,), dtype=np.int32)
        else:
            data = self._matrix
            ranks = self._row_rank
        meta = {"size": list(self.size), "version": 2}
        # 用 npz 存二进制 + 旁挂一个 json 存元数据，方便人工查看
        np.savez_compressed(path, data=data, ranks=ranks)
        with open(path + ".meta.json", "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)

    @classmethod
    def load(cls, path: str) -> "TemplateStore":
        if not os.path.exists(path):
            raise FileNotFoundError(f"模板文件不存在: {path}")
        meta = {}
        mpath = path + ".meta.json"
        if os.path.exists(mpath):
            with open(mpath, "r", encoding="utf-8") as f:
                meta = json.load(f)
        size = tuple(meta.get("size", DEFAULT_SIZE))
        store = cls(size=size)  # type: ignore[arg-type]
        with np.load(path) as z:
            data = z["data"]
            ranks = z["ranks"]
        for row, rank in zip(data, ranks):
            store._samples.setdefault(int(rank), []).append(row.astype(np.float32))
        store._dirty = True
        store._build()
        return store

    def summary(self) -> str:
        if not self.ranks:
            return "模板库为空"
        parts = [f"{C.name(r)}×{self.sample_count(r)}" for r in self.ranks]
        missing = self.missing_ranks()
        head = f"已覆盖 {len(self.ranks)}/15 种点数，共 {self.total_samples()} 个样本"
        if missing:
            head += f"；缺: {' '.join(C.name(r) for r in missing)}"
        return head + "\n" + "  ".join(parts)
