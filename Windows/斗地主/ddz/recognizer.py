"""牌面识别器。

一次识别的完整链路（全程在内存里，不落盘）：
    区域截图 -> 灰度 -> 定位每张牌的横向切片 -> 与模板库做矩阵比对
    -> 得到 切片×点数 的得分矩阵 -> 用"手牌升序"先验做动态规划解码

关键点是最后一步。斗地主的手牌必然是 3<4<...<A<2<小王<大王 的顺序，
所以只要得分矩阵里存在一条单调不减的最优路径，就用它作为最终结果。
这一步能把相邻点数的误判（比如把 5 认成 6）自动纠正回来 —— 单帧识别
的准确率因此从"每张 95%"变成"整排 99%+"。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

from . import cards as C
from . import imaging as im
from .templates import TemplateStore


@dataclass
class Slot:
    x: int
    w: int
    score: float = 0.0
    rank: int = 0


@dataclass
class Reading:
    cards: List[int] = field(default_factory=list)
    slots: List[Slot] = field(default_factory=list)
    confidence: float = 0.0          # 最优路径的平均相关度
    margin: float = 1.0              # 最优与次优的差距，越小越可疑
    empty: bool = False
    note: str = ""

    @property
    def uncertain(self) -> bool:
        """是否可疑。

        margin 阈值刻意压得很低：同一张牌的不同花色本来就高度相似，
        两个候选的分数差常常只有 0.02~0.05，那是正常的，不是识别错了。
        真正该警惕的是 confidence 掉下来（说明这一帧和模板库里的样本都不像）。
        """
        return (not self.empty) and (self.confidence < 0.62 or self.margin < 0.012)

    def text(self) -> str:
        if self.empty:
            return "(空)"
        return C.fmt(self.cards)


# --------------------------------------------------------------------------
# 滑窗分割
# --------------------------------------------------------------------------

def patch_for_slot(gray: np.ndarray, slot: Slot,
                   corner: Optional[Sequence[int]] = None) -> np.ndarray:
    """从一张牌的位置上提取用来比对的图像。

    corner = (cx, cy, cw, ch)，表示"相对该牌左边缘"要取的矩形。

    为什么默认取左上角而不是整张牌：手牌是层叠的，每张牌只露出一条左边，
    而"露出多宽"会随手牌张数变化（17 张时窄、3 张时宽）。左上角的
    点数角标位置固定、尺寸固定，且永远是露出最充分的部分，
    所以它是唯一稳定的比对区域。

    不配 corner 时退化成"取整条可见边"，此时模板学习必须用同样的方式，
    否则两边取的图像范围不一致，永远对不上。
    """
    if corner:
        cx, cy, cw, ch = [int(v) for v in corner]
        x0 = slot.x + cx
        patch = gray[cy:cy + ch, x0:x0 + cw]
        if patch.size and patch.shape[0] >= 4 and patch.shape[1] >= 4:
            return patch
    return gray[:, slot.x:slot.x + slot.w]


def _filter_by_spacing(lefts: List[int], tol: float = 0.30) -> List[int]:
    """按"等间距扇形"规律过滤杂峰。

    手牌是等间距层叠的，真正的牌缝左边缘序列间距一致；
    标定框两端（框边、首张牌的整宽边缘、尾部空白）产生的杂峰
    与主体的间距对不上。取出现最多的间距为主步长，
    只保留能连成等间距序列的最长一段。
    """
    if len(lefts) < 3:
        return lefts
    diffs = [b - a for a, b in zip(lefts, lefts[1:])]
    # 统计主步长：把间距按 15% 容差聚类，取样本最多的簇的中位数
    clusters: List[List[int]] = []
    for d in sorted(diffs):
        for c in clusters:
            if abs(d - c[0]) <= c[0] * tol:
                c.append(d)
                break
        else:
            clusters.append([d])
    if not clusters:
        return lefts
    best = max(clusters, key=len)
    if len(best) < 2:
        return lefts
    step = sorted(best)[len(best) // 2]
    lo, hi = step * (1 - tol), step * (1 + tol)

    # 贪心找最长连续等间距子序列（允许 ±tol 容差）
    best_run: List[int] = []
    run = [lefts[0]]
    for a, b in zip(lefts, lefts[1:]):
        if lo <= b - a <= hi:
            run.append(b)
        else:
            if len(run) > len(best_run):
                best_run = run
            run = [b]
    if len(run) > len(best_run):
        best_run = run
    return best_run


def detect_slots(gray: np.ndarray, count: Optional[int] = None,
                 step_hint: Optional[int] = None,
                 min_w: int = 10) -> List[Slot]:
    """确定手牌区里每张牌的横向位置。

    切片的宽度固定取"这张牌左边缘到下一张牌左边缘"，也就是它露出来的那条边。
    不要贪心去取整张牌宽 —— 整张牌的右半边其实是被下一张盖住的，
    取进去只会把邻牌内容混进样本，学习时和运行时还混得不一样。

    优先顺序：
      1. 已知张数 -> 按宽度等分
      2. 已知步长 -> 按步长切
      3. 都没有   -> 用列边缘投影找牌缝
    """
    H, W = gray.shape[:2]
    if W <= 4:
        return []

    prof = None
    lefts: List[int]
    if count and count > 0:
        step = W / count
        lefts = [int(round(i * step)) for i in range(count)]
    elif step_hint and step_hint > 0:
        lefts = list(range(0, W, int(step_hint)))
    else:
        prof = im.col_edge_profile(gray)
        if prof.size == 0:
            return [Slot(0, W)]
        peaks = im.find_peaks(prof, min_distance=max(min_w, W // 40), threshold_ratio=0.30)
        lefts = [0] + [p for p in peaks if min_w <= p < W - min_w]
        lefts = _filter_by_spacing(lefts)

    lefts = sorted({x for x in lefts if 0 <= x < W})
    slots: List[Slot] = []
    for i, x in enumerate(lefts):
        nxt = lefts[i + 1] if i + 1 < len(lefts) else W
        w = nxt - x
        if w >= min_w:
            slots.append(Slot(x, w))

    # 内容过滤：空白区域（背景）的列边缘能量接近 0，按能量剔除空切片。
    # 标定框比牌面宽时，两端空白会被误切成"牌"，这里兜底。
    if len(slots) > 2 and prof is not None and prof.size:
        energies = [float(prof[s.x:s.x + s.w].sum()) for s in slots]
        med = sorted(energies)[len(energies) // 2]
        if med > 0:
            slots = [s for s, e in zip(slots, energies) if e >= med * 0.25]
    return slots or [Slot(0, W)]


# --------------------------------------------------------------------------
# 单调解码
# --------------------------------------------------------------------------

def monotone_decode(scores: np.ndarray, rank_list: Sequence[int],
                    descending: bool = False) -> Tuple[List[int], float, float]:
    """在得分矩阵上找一条点数单调的最优路径（默认不减；descending 为不增）。

    返回 (牌序列, 平均得分, 最小决策间距)。
    min_margin 衡量"每一步最优与次优有多接近"，越小说明越可能认错。
    """
    n, m = scores.shape
    if n == 0 or m == 0:
        return [], 0.0, 0.0
    # 降序 = 把候选点数轴翻转后按升序解，再映射回来
    if descending:
        cards, avg, margin = monotone_decode(scores[:, ::-1], list(rank_list)[::-1], False)
        return cards, avg, margin
    if n == 1:
        j = int(np.argmax(scores[0]))
        second = np.sort(scores[0])[-2] if m > 1 else -1.0
        return [rank_list[j]], float(scores[0][j]), float(scores[0][j] - second)

    NEG = -1e9
    dp = np.full((n, m), NEG, dtype=np.float64)
    bp = np.zeros((n, m), dtype=np.int32)
    dp[0] = scores[0]

    # 记录每步的最优与次优，用来算 margin
    step_gap = np.zeros(n, dtype=np.float64)

    for i in range(1, n):
        prev = dp[i - 1]
        best_so_far = NEG
        best_idx = 0
        for j in range(m):
            if prev[j] > best_so_far:
                best_so_far = prev[j]
                best_idx = j
            dp[i][j] = scores[i][j] + best_so_far
            bp[i][j] = best_idx

    # 回溯
    j = int(np.argmax(dp[n - 1]))
    path = [j]
    for i in range(n - 1, 0, -1):
        j = int(bp[i][j])
        path.append(j)
    path.reverse()

    picked = [rank_list[k] for k in path]
    avg = float(np.mean([scores[i][path[i]] for i in range(n)]))

    # 每步的"最优 vs 次优"间距
    for i in range(n):
        row = np.sort(scores[i])
        if m > 1:
            step_gap[i] = float(row[-1] - row[-2])
    margin = float(np.min(step_gap)) if n else 0.0

    return picked, avg, margin


# --------------------------------------------------------------------------
# 识别器
# --------------------------------------------------------------------------

class Recognizer:
    def __init__(self, store: TemplateStore, cfg: Dict):
        self.store = store
        self.cfg = cfg or {}
        corner = self.cfg.get("corner")
        self.corner = [int(v) for v in corner] if corner else None

    # ---------- 手牌 ----------

    def read_hand(self, frame: np.ndarray, box: Sequence[int]) -> Reading:
        region = im.crop(frame, box)
        if region.size == 0:
            return Reading(empty=True, note="手牌区越界")
        gray = im.to_gray(region)
        if gray.shape[0] < 6 or gray.shape[1] < 6:
            return Reading(empty=True, note="手牌区过小")

        count = self.cfg.get("hand_count")
        slots = detect_slots(gray, count=count,
                             step_hint=self.cfg.get("hand_step"),
                             min_w=int(self.cfg.get("min_card_w", 10)))
        return self._read_slots(gray, slots, monotone=True)

    # ---------- 出牌区 ----------

    def read_play(self, frame: np.ndarray, box: Sequence[int]) -> Reading:
        region = im.crop(frame, box)
        if region.size == 0:
            return Reading(empty=True, note="出牌区越界")
        gray = im.to_gray(region)

        # 空场判断：出牌区没有牌时几乎是纯色背景，标准差极低
        if float(gray.std()) < float(self.cfg.get("empty_std", 9.0)):
            return Reading(empty=True)

        count = self.cfg.get("play_count")
        slots = detect_slots(gray, count=count,
                             step_hint=self.cfg.get("play_step"),
                             min_w=int(self.cfg.get("min_card_w", 10)))
        return self._read_slots(gray, slots, monotone=False)

    # ---------- 通用 ----------

    def _read_slots(self, gray: np.ndarray, slots: List[Slot], monotone: bool) -> Reading:
        if not slots:
            return Reading(empty=True, note="未定位到牌位")
        patches = [patch_for_slot(gray, s, self.corner) for s in slots]
        keep = [(s, p) for s, p in zip(slots, patches)
                if p.shape[0] >= 4 and p.shape[1] >= 4]
        if not keep:
            return Reading(empty=True, note="切片过小")
        slots = [s for s, _ in keep]
        patches = [p for _, p in keep]

        scores, rank_list = self.store.score_matrix(patches)
        if scores.size == 0 or not rank_list:
            return Reading(empty=True, note="模板库为空")

        if monotone:
            # 手牌排列方向未知（升序/降序都有可能），两个方向各解一次取得分高的
            up_cards, up_avg, up_margin = monotone_decode(scores, rank_list, False)
            dn_cards, dn_avg, dn_margin = monotone_decode(scores, rank_list, True)
            if dn_avg > up_avg:
                cards, avg, margin = dn_cards, dn_avg, dn_margin
            else:
                cards, avg, margin = up_cards, up_avg, up_margin
        else:
            idx = np.argmax(scores, axis=1)
            cards = [rank_list[i] for i in idx]
            avg = float(np.mean(scores[np.arange(len(idx)), idx]))
            srt = np.sort(scores, axis=1)
            margin = float(np.min(srt[:, -1] - srt[:, -2])) if scores.shape[1] > 1 else 1.0

        for s, c_idx in zip(slots, range(len(cards))):
            s.rank = cards[c_idx] if c_idx < len(cards) else 0

        conf = float(avg)
        note = ""
        if conf < 0.55:
            note = "低置信度"
        return Reading(cards=cards, slots=slots, confidence=conf, margin=margin, note=note)


# --------------------------------------------------------------------------
# 自检：用模板自身生成合成帧，验证整条链路
# --------------------------------------------------------------------------

def selfcheck(store: TemplateStore, cfg: Optional[Dict] = None) -> List[str]:
    """拿模板库里的样本拼一条"假手牌"，跑一遍识别，看能不能原样认回来。

    这一步比任何参数调优都有用：如果连自己存的模板都认不出，
    说明尺寸/预处理链路有 bug，不用去怀疑游戏 UI。
    """
    errs: List[str] = []
    rec = Recognizer(store, cfg or {})
    ranks = store.ranks
    if not ranks:
        return ["模板库为空，无法自检"]

    # 每个点数取一个样本，按点数升序拼成一条横排
    w, h = store.size
    seq = sorted(ranks)
    canvas = np.full((h, w * len(seq), 3), 255, dtype=np.uint8)
    for i, r in enumerate(seq):
        v = store._samples[r][0]
        g = (v * 30 + 128).clip(0, 255).astype(np.uint8)      # 反归一化回图像
        patch = im.resize(g.reshape(h, w), (w, h))[:, :, None].repeat(3, axis=2)
        canvas[:, i * w:(i + 1) * w] = patch

    # 合成帧里卡片是无缝紧贴的等宽块，直接按已知张数等分，
    # 不走"找牌缝"启发式（启发式是为真实层叠手牌设计的）
    rec.cfg["hand_count"] = len(seq)
    rd = rec.read_hand(canvas, (0, 0, canvas.shape[1], canvas.shape[0]))
    if rd.cards != seq:
        errs.append(f"自检不匹配: 期望 {C.fmt(seq)} 得到 {C.fmt(rd.cards)}")
    if rd.confidence < 0.6:
        errs.append(f"自检置信度过低: {rd.confidence:.3f}")
    return errs
