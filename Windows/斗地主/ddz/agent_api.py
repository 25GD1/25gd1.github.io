"""给 AI 的接入通道。

两种方式，读写同一批文件，可以同时存在、互不干扰：

  方式一：文件协议（最简单，任何能读写文件的模型都能用）
      runtime/state.md     <- 框架写给 AI 的当前局面 + 候选动作
      runtime/state.json   <- 同样的内容，结构化版本
      runtime/action.txt   <- AI 写回一个编号，框架读走就删

  方式二：HTTP（给远程模型、给别的程序调用）
      GET  /state          返回 state.md 的纯文本
      GET  /state.json     返回结构化 JSON
      POST /action         请求体是编号，例如 "3" 或 "不出"
      GET  /health         存活检查

HTTP 服务是独立进程，只读写上面那几个文件，不和主循环共享任何内存，
所以可以随时起停，不会影响正在跑的对局。
"""
from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Optional


def action_path(rt_dir: str) -> str:
    return os.path.join(rt_dir, "action.txt")


def submit_action(rt_dir: str, text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    with open(action_path(rt_dir), "w", encoding="utf-8") as f:
        f.write(t.splitlines()[0].strip())
    return True


def read_state(rt_dir: str, as_json: bool = False) -> str:
    name = "state.json" if as_json else "state.md"
    p = os.path.join(rt_dir, name)
    if not os.path.exists(p):
        return "" if not as_json else "{}"
    with open(p, "r", encoding="utf-8") as f:
        return f.read()


INDEX = """斗地主框架 · AI 接入

  GET  /state        当前局面（纯文本，可直接喂给模型）
  GET  /state.json   结构化状态
  POST /action       提交决策编号，body 形如 "3" 或 "不出"

示例:
  curl http://127.0.0.1:{port}/state
  curl -X POST -d "3" http://127.0.0.1:{port}/action
"""


def make_server(rt_dir: str, port: int) -> ThreadingHTTPServer:
    class H(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str = "text/plain; charset=utf-8"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path.startswith("/state.json"):
                self._send(200, read_state(rt_dir, True).encode("utf-8"),
                           "application/json; charset=utf-8")
            elif self.path.startswith("/state"):
                self._send(200, read_state(rt_dir, False).encode("utf-8"))
            elif self.path.startswith("/health"):
                self._send(200, b'{"ok":true}', "application/json")
            else:
                self._send(200, INDEX.replace("{port}", str(port)).encode("utf-8"))

        def do_POST(self):
            n = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(n).decode("utf-8", "replace")
            if self.path.startswith("/action"):
                if self.path.endswith(".json"):
                    try:
                        raw = str(json.loads(raw).get("id", ""))
                    except Exception:
                        pass
                ok = submit_action(rt_dir, raw)
                self._send(200 if ok else 400,
                           json.dumps({"ok": ok}).encode(), "application/json")
            else:
                self._send(404, b'{"ok":false}')

    return ThreadingHTTPServer(("127.0.0.1", port), H)


def serve(rt_dir: str, port: int = 8770) -> None:
    os.makedirs(rt_dir, exist_ok=True)
    srv = make_server(rt_dir, port)
    print(f"AI 接入服务: http://127.0.0.1:{port}/")
    print(f"  状态: GET  /state")
    print(f"  决策: POST /action   (body: 编号或 '不出')")
    print(f"  来自目录: {rt_dir}")
    print("Ctrl+C 停止")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    finally:
        srv.server_close()
