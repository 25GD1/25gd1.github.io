const fs=require('fs');
const OUT=process.argv[2]||'/tmp/shot.png';
const WAIT=+process.argv[3]||1200;
const EVAL=process.argv[4]||'';
(async()=>{
  const list=await (await fetch('http://127.0.0.1:9360/json')).json();
  const page=list.find(t=>t.type==='page'&&t.url.startsWith('file:'));
  if(!page){ console.log('no page'); process.exit(1); }
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend={};
  const send=(method,params)=>{ const mid=++id; ws.send(JSON.stringify({id:mid,method,params:params||{}})); return new Promise(r=>pend[mid]=r); };
  ws.onmessage=(ev)=>{
    const m=JSON.parse(ev.data);
    if(m.id&&pend[m.id]){ pend[m.id](m.result||m.error); delete pend[m.id]; }
    if(m.method==='Runtime.exceptionThrown'){ console.log('EXCEPTION:',JSON.stringify(m.params.exceptionDetails.text), JSON.stringify(m.params.exceptionDetails.exception&&m.params.exceptionDetails.exception.description||'').slice(0,400)); }
    if(m.method==='Runtime.consoleAPICalled'){ const a=m.params.args.map(x=>x.value||x.description).join(' '); if(m.params.type==='error'||m.params.type==='warning') console.log('CONSOLE['+m.params.type+']:',a.slice(0,300)); }
  };
  await new Promise(r=>ws.onopen=r);
  await send('Runtime.enable');
  await send('Page.enable');
  if(EVAL){ const r=await send('Runtime.evaluate',{expression:EVAL,awaitPromise:true,returnByValue:true}); console.log('EVAL:',JSON.stringify(r).slice(0,600)); }
  await new Promise(r=>setTimeout(r,WAIT));
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  if(shot.data){ fs.writeFileSync(OUT,Buffer.from(shot.data,'base64')); console.log('saved',OUT); }
  else console.log('no data',JSON.stringify(shot).slice(0,300));
  ws.close();
  process.exit(0);
})();
