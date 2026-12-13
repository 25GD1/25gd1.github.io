const fs=require('fs');
const OUT=process.argv[2]||'/tmp/shot.png';
const CLICK=process.argv[3]||'';
const WAIT=+process.argv[4]||900;
(async()=>{
  const list=await (await fetch('http://127.0.0.1:9333/json')).json();
  const page=list.find(t=>t.type==='page'&&t.url.startsWith('file:'));
  if(!page){ console.log('no page'); process.exit(1); }
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend={};
  const send=(method,params)=>{ const mid=++id; ws.send(JSON.stringify({id:mid,method,params:params||{}})); return new Promise(r=>pend[mid]=r); };
  ws.onmessage=(ev)=>{
    const m=JSON.parse(ev.data);
    if(m.id&&pend[m.id]){ pend[m.id](m.result||m.error); delete pend[m.id]; }
    if(m.method==='Runtime.exceptionThrown'){ console.log('EXCEPTION:', (m.params.exceptionDetails.exception&&m.params.exceptionDetails.exception.description||'').slice(0,300)); }
  };
  await new Promise(r=>ws.onopen=r);
  await send('Runtime.enable'); await send('Page.enable');
  if(CLICK){
    const [x,y]=CLICK.split(',').map(Number);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none'});
    await new Promise(r=>setTimeout(r,120));
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await new Promise(r=>setTimeout(r,80));
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
  }
  await new Promise(r=>setTimeout(r,WAIT));
  const shot=await send('Page.captureScreenshot',{format:'png'});
  if(shot.data) fs.writeFileSync(OUT,Buffer.from(shot.data,'base64'));
  console.log('saved',OUT);
  process.exit(0);
})();
