"""区域标定。

本机 Python 没有 tkinter，所以不用原生 GUI，改成"内嵌截图的 HTML 页面 + 本地服务"：
  1. 抓一帧，PNG 压成 base64 直接塞进页面（不落盘）
  2. 浏览器里用鼠标拖框圈出各个区域
  3. 点保存，坐标 POST 回来，直接写 config.json

好处是截图坐标 = 模拟器像素坐标，跟窗口位置/缩放彻底解耦。
"""
from __future__ import annotations

import base64
import io
import json
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Dict, Optional

import numpy as np

from . import config as cfgmod

# 需要标定的区域及其中文说明。顺序即建议的标定顺序。
REGIONS = [
    ("hand",            "我的手牌区（整排牌的横向范围，高度略高于牌）"),
    ("play",            "出牌区（桌面中央，显示最近一手牌的位置，不含对手牌数徽章）"),
    ("seat_left",       "左家剩余牌数徽章（数字方块，可选）"),
    ("seat_right",      "右家剩余牌数徽章（数字方块，可选）"),
    ("jipaiqi",         "游戏自带记牌器面板（显示各点数剩余张数，可选）"),
    ("play_left",       "左上家的出牌区（可选，分开识别更准）"),
    ("play_right",      "右上家的出牌区（可选）"),
    ("bottom",          "底牌展示区（可选）"),
    ("btn_play",        "“出牌”按钮"),
    ("btn_pass",        "“不出”按钮"),
    ("btn_pass2",       "“要不起”按钮（可选，没有可跳过）"),
    ("btn_hint",        "“提示”按钮（可选）"),
    ("btn_bid",         "“叫地主”按钮（叫分阶段，可选）"),
    ("btn_bid_no",      "“不叫”按钮（叫分阶段，可选）"),
    ("btn_double",      "“加倍”按钮（可选）"),
    ("btn_super_double","“超级加倍”按钮（可选）"),
    ("btn_no_double",   "“不加倍”按钮（可选）"),
    ("btn_ready",       "“准备 / 开始”按钮（可选）"),
]

PAGE = r"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>斗地主框架 · 区域标定</title>
<style>
 *{box-sizing:border-box}
 body{margin:0;background:#11151c;color:#e6edf3;font:14px/1.5 "Segoe UI",system-ui,sans-serif;display:flex;height:100vh}
 #left{flex:1;position:relative;overflow:auto;background:#0b0e13;display:flex;align-items:center;justify-content:center}
 #stage{position:relative;cursor:crosshair;line-height:0}
 #stage img{display:block;max-width:100%;user-select:none;-webkit-user-drag:none}
 .box{position:absolute;border:2px solid #4aa8ff;background:rgba(74,168,255,.14);pointer-events:none}
 .box span{position:absolute;top:-20px;left:0;font-size:11px;background:#4aa8ff;color:#04121f;padding:1px 5px;border-radius:3px;white-space:nowrap}
 #sel{position:absolute;border:1px dashed #ffd166;background:rgba(255,209,102,.12);pointer-events:none}
 #right{width:340px;border-left:1px solid #26303d;padding:16px;overflow:auto;background:#151b24}
 h1{font-size:15px;margin:0 0 4px}
 .hint{color:#8b98a9;font-size:12px;margin-bottom:14px;line-height:1.6}
 .item{padding:9px 10px;border:1px solid #26303d;border-radius:6px;margin-bottom:7px;cursor:pointer;background:#1a222c}
 .item.active{border-color:#4aa8ff;background:#1e2b3d}
 .item.done .nm::after{content:" ✓";color:#3ddc97}
 .nm{font-weight:600;display:block}
 .ds{color:#8b98a9;font-size:11.5px;display:block;margin-top:2px}
 .val{color:#3ddc97;font-size:11px;font-family:Consolas,monospace}
 button{width:100%;padding:10px;border:0;border-radius:6px;background:#2f81f7;color:#fff;font-weight:600;cursor:pointer;margin-top:6px}
 button.sec{background:#2a3441}
 button:disabled{opacity:.45;cursor:not-allowed}
 #msg{font-size:12px;margin-top:8px;color:#3ddc97;min-height:18px}
</style></head><body>
<div id="left"><div id="stage"><img id="im"><div id="sel" style="display:none"></div></div></div>
<div id="right">
  <h1>区域标定</h1>
  <div class="hint">点左侧列表选择要标的区域，然后在图上拖框。<br>按 <b>Enter</b> 抓取下一帧刷新画面。<br>建议先标 <b>手牌区</b> 和 <b>出牌区</b>，其余可跳过。</div>
  <div id="list"></div>
  <button id="save" disabled>保存到 config.json</button>
  <button class="sec" id="clear">清空全部</button>
  <div id="msg"></div>
</div>
<script>
const REGIONS = __REGIONS__;
const SIZE = __SIZE__;
let boxes = __BOXES__, cur = null;
const stage = document.getElementById('stage'), img = document.getElementById('im');
const sel = document.getElementById('sel'), list = document.getElementById('list');

img.src = 'data:image/png;base64,__IMAGE__';
img.onload = () => { setScale(); render(); };
function setScale(){ /* 图片按容器宽度自适应，坐标换算靠 getBoundingClientRect */ }
window.addEventListener('resize', render);

function dispScale(){
  const r = img.getBoundingClientRect();
  return { sx: r.width / SIZE[0], sy: r.height / SIZE[1], r };
}

function render(){
  document.querySelectorAll('.box').forEach(e=>e.remove());
  const {sx,sy,r} = dispScale();
  for (const [name, b] of Object.entries(boxes)){
    const d = document.createElement('div');
    d.className='box';
    d.style.left = (b[0]*sx)+'px'; d.style.top = (b[1]*sy)+'px';
    d.style.width = (b[2]*sx)+'px'; d.style.height = (b[3]*sy)+'px';
    d.innerHTML = '<span>'+name+'</span>';
    stage.appendChild(d);
  }
  renderList();
}

function renderList(){
  list.innerHTML='';
  REGIONS.forEach(([name,desc])=>{
    const d=document.createElement('div');
    d.className='item'+(cur===name?' active':'')+(boxes[name]?' done':'');
    let v = boxes[name] ? `<span class="val">${boxes[name].join(', ')}</span><i data-del="${name}" title="删除该区域" style="float:right;color:#ff7b72;font-style:normal;cursor:pointer;padding:0 4px">✕</i>` : '';
    d.innerHTML=`<span class="nm">${name}</span><span class="ds">${desc}</span>${v}`;
    d.onclick=(ev)=>{
      if(ev.target.dataset.del){ delete boxes[ev.target.dataset.del]; render(); return; }
      cur=name; renderList();
    };
    list.appendChild(d);
  });
  document.getElementById('save').disabled = Object.keys(boxes).length===0;
}

let dragStart=null;
function toImg(ev){
  const {sx,sy,r}=dispScale();
  return [Math.round((ev.clientX-r.left)/sx), Math.round((ev.clientY-r.top)/sy)];
}
stage.addEventListener('mousedown', ev=>{
  if(!cur){ document.getElementById('msg').textContent='先选一个区域'; return; }
  dragStart = toImg(ev); sel.style.display='block';
});
stage.addEventListener('mousemove', ev=>{
  if(!dragStart) return;
  const {sx,sy}=dispScale();
  const [x0,y0]=dragStart, [x1,y1]=toImg(ev);
  sel.style.left=Math.min(x0,x1)*sx+'px'; sel.style.top=Math.min(y0,y1)*sy+'px';
  sel.style.width=Math.abs(x1-x0)*sx+'px'; sel.style.height=Math.abs(y1-y0)*sy+'px';
});
window.addEventListener('mouseup', ev=>{
  if(!dragStart) return;
  const [x0,y0]=dragStart, [x1,y1]=toImg(ev);
  dragStart=null; sel.style.display='none';
  const x=Math.min(x0,x1), y=Math.min(y0,y1);
  const w=Math.abs(x1-x0), h=Math.abs(y1-y0);
  if(w<4||h<4){ return; }
  boxes[cur]=[x,y,w,h];
  // 自动跳到下一个未标区域
  const idx = REGIONS.findIndex(r=>r[0]===cur);
  const nxt = REGIONS.slice(idx+1).find(r=>!boxes[r[0]]);
  cur = nxt ? nxt[0] : cur;
  render();
});

document.getElementById('clear').onclick=()=>{boxes={};render();};

// Enter 抓下一帧：画面变了坐标才标得准。已有框保留，等保存时一起提交。
window.addEventListener('keydown', async ev=>{
  if(ev.key !== 'Enter') return;
  ev.preventDefault();               // 防止焦点在按钮上时误触发点击
  if(document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
  const msg=document.getElementById('msg');
  msg.textContent='抓帧中…';
  try{
    const r=await fetch('/frame');
    const j=await r.json();
    if(!j.ok){ msg.textContent='抓帧失败: '+j.error; return; }
    img.onload = () => { setScale(); render(); };
    img.src = 'data:image/png;base64,'+j.image;
    msg.textContent='已刷新为最新画面 ✓（未保存的框还在，可直接保存）';
  }catch(e){ msg.textContent='刷新失败: '+e; }
});
document.getElementById('save').onclick=async()=>{
  const msg=document.getElementById('msg');
  msg.textContent='保存中…';
  try{
    const r=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(boxes)});
    const j=await r.json();
    msg.textContent = j.ok ? '已写入 config.json ✓ 可继续修改，改完再点保存即可（结束请在黑窗口按 Ctrl+C）' : ('失败: '+j.error);
  }catch(e){ msg.textContent='提交失败: '+e; }
};
</script></body></html>"""


def _b64_png(frame: np.ndarray) -> str:
    from PIL import Image
    buf = io.BytesIO()
    Image.fromarray(frame).save(buf, format="PNG", optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def run_calibration(cfg: dict, frame: np.ndarray, port: int = 8765,
                    open_browser: bool = True, timeout: float = 900.0,
                    grab_fn=None) -> Dict:
    """阻塞式标定。返回被写入的 boxes（空 dict 表示用户没保存）。

    grab_fn: 可选的抓帧函数，提供后页面按 Enter 可刷新画面。
    """
    h, w = frame.shape[:2]
    # 过滤 null / 非法条目，避免页面 JS 遍历时崩溃
    valid_boxes = {k: v for k, v in cfg.get("boxes", {}).items()
                   if isinstance(v, (list, tuple)) and len(v) == 4}
    page = (PAGE
            .replace("__REGIONS__", json.dumps(REGIONS, ensure_ascii=False))
            .replace("__SIZE__", json.dumps([w, h]))
            .replace("__BOXES__", json.dumps(valid_boxes, ensure_ascii=False))
            .replace("__IMAGE__", _b64_png(frame)))

    result: Dict = {}
    done = threading.Event()

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path == "/frame":
                if grab_fn is None:
                    out = {"ok": False, "error": "未提供抓帧函数"}
                else:
                    try:
                        out = {"ok": True, "image": _b64_png(grab_fn())}
                    except Exception as e:
                        out = {"ok": False, "error": str(e)}
                body = json.dumps(out).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            body = page.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            n = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(n)
            try:
                data = json.loads(raw)
                cfg.setdefault("boxes", {})
                for k, v in data.items():
                    if isinstance(v, list) and len(v) == 4:
                        cfg["boxes"][k] = [int(x) for x in v]
                cfgmod.save(cfg)
                out = {"ok": True}
                result.update(data)
            except Exception as e:
                out = {"ok": False, "error": str(e)}
            body = json.dumps(out).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            # 保存后不关服务，允许继续修改再保存；由 Ctrl+C 或超时结束

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    url = f"http://127.0.0.1:{port}/"
    print(f"标定页面: {url}")
    print("（截图只保留在内存里，保存后不产生任何图片文件）")
    if open_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        # Windows 上 Event.wait(长超时) 会吞掉 Ctrl+C，改成短轮询让中断即时生效
        deadline = time.time() + timeout
        while not done.is_set() and time.time() < deadline:
            done.wait(0.5)
    except KeyboardInterrupt:
        print("\n(Ctrl+C) 标定服务已停止。")
    finally:
        srv.shutdown()
        srv.server_close()
    return result
