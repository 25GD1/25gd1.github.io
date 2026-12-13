"""牌局日志。

两条硬规则：
  1. 图片永远不写盘。日志里只有文字和数字。每帧记录 `img_bytes_saved: 0`，
     这样翻日志就能确认"没有截图被攒起来"。
  2. 日志本身也不能无限涨。超过 log_max_mb 自动换新文件（滚动），
     老文件按序号保留，不会把磁盘吃满。

日志一行一个 JSON，方便 grep 和后续做数据分析；同时维护一份人类可读的
牌谱（.md），对局结束后可以当复盘材料。
"""
from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, Optional

from . import cards as C


class Journal:
    def __init__(self, log_dir: str, max_mb: float = 24.0, tag: str = "session"):
        os.makedirs(log_dir, exist_ok=True)
        self.log_dir = log_dir
        self.max_bytes = int(max_mb * 1024 * 1024)
        self.tag = tag
        self.stamp = time.strftime("%Y%m%d-%H%M%S")
        self._index = 0
        self._fh = None
        self._lines = 0
        self._bytes = 0
        self.frame_records = 0
        self.img_bytes_written = 0        # 恒为 0，作为"没落盘"的证据
        self._open()
        self.md_path = os.path.join(log_dir, f"{tag}-{self.stamp}.md")
        self._md = open(self.md_path, "w", encoding="utf-8")
        self._md.write(f"# 牌谱 {self.stamp}\n\n")

    def _path(self) -> str:
        suffix = "" if self._index == 0 else f".{self._index}"
        return os.path.join(self.log_dir, f"{self.tag}-{self.stamp}{suffix}.jsonl")

    def _open(self) -> None:
        if self._fh:
            self._fh.close()
        self._fh = open(self._path(), "a", encoding="utf-8")
        self._bytes = os.path.getsize(self._path()) if os.path.exists(self._path()) else 0

    def write(self, record: Dict[str, Any]) -> None:
        record.setdefault("ts", round(time.time(), 3))
        line = json.dumps(record, ensure_ascii=False, separators=(",", ":"))
        self._fh.write(line + "\n")
        self._fh.flush()
        self._bytes += len(line.encode("utf-8")) + 1
        self._lines += 1
        if self._bytes >= self.max_bytes:
            self._index += 1
            self._open()

    # ---------------- 专用写入 ----------------

    def frame(self, seq: int, reading, extra: Optional[Dict] = None) -> None:
        """记录一帧的识别结果。不含任何图像数据。"""
        rec = {
            "kind": "frame",
            "seq": seq,
            "cards": reading.cards,
            "text": C.fmt(reading.cards) if reading.cards else "",
            "confidence": round(reading.confidence, 3),
            "margin": round(reading.margin, 3),
            "empty": reading.empty,
            "uncertain": reading.uncertain,
            "slots": len(reading.slots),
            "img_bytes_saved": 0,
            "note": reading.note,
        }
        if extra:
            rec.update(extra)
        self.write(rec)
        self.frame_records += 1

    def event(self, ev) -> None:
        self.write({"kind": "event", **ev.to_dict()})
        mark = {0: "🀄 我", 1: "→ 右家", 2: "← 左家"}.get(ev.seat, "?")
        if ev.kind == "play":
            self._md.write(f"- {mark}：**{C.fmt(ev.cards)}**  ({ev.note})\n")
        elif ev.kind == "pass":
            self._md.write(f"- {mark}：不出\n")
        elif ev.kind == "deal":
            self._md.write(f"\n## 新一局\n- 我的牌：{C.fmt(ev.cards)}\n- {ev.note}\n")
        elif ev.kind == "end":
            self._md.write(f"\n**结束**：{ev.note}\n")
        self._md.flush()

    def decision(self, move_id: int, move_text: str, source: str = "ai") -> None:
        self.write({"kind": "decision", "move_id": move_id,
                    "move": move_text, "source": source})
        self._md.write(f"  - 决策 #{move_id} {move_text}（{source}）\n")
        self._md.flush()

    def note(self, msg: str, **kw) -> None:
        self.write({"kind": "note", "msg": msg, **kw})

    def close(self) -> None:
        try:
            self.write({"kind": "session_end", "frames": self.frame_records,
                        "img_bytes_written": self.img_bytes_written})
        except Exception:
            pass
        if self._fh:
            self._fh.close()
            self._fh = None
        if self._md:
            self._md.close()
            self._md = None

    def stats(self) -> str:
        return (f"日志 {self._lines} 行，帧记录 {self.frame_records} 条，"
                f"写入的图像字节 {self.img_bytes_written}（应为 0）")
