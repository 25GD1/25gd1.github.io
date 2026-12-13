const fs=require('fs');
const OUT=process.argv[2]||'/tmp/shot.png';
const WAIT=+process.argv[3]||1200;
(async()=>{
  const list=await (await fetch('http://127.0.0.1:9333/json')).json();
  const page=list.find(t=>t.type==='page'&&t.url.startsWith('file:'));
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend={};
  const send=(m,p)=>{ const mid=++id; ws.send(JSON.stringify({id:mid,method:m,params:p||{}})); return new Promise(r=>pend[mid]=r); };
  ws.onmessage=(ev)=>{const m=JSON.parse(ev.data); if(m.id&&pend[m.id]){pend[m.id](m.result||m.error);delete pend[m.id];}
    if(m.method==='Runtime.exceptionThrown') console.log('EXC:',JSON.stringify(m.params.exceptionDetails.text), (m.params.exceptionDetails.exception||{}).description);};
  await new Promise(r=>ws.onopen=r);
  await send('Runtime.enable'); await send('Page.enable');
  const r0=await send('Runtime.evaluate',{expression:"document.querySelector('#search').focus();'f'",returnByValue:true});
  console.log('focus',JSON.stringify(r0).slice(0,120));
  await send('Input.insertText',{text:'刘用仙'});
  await new Promise(r=>setTimeout(r,600));
  const r=await send('Runtime.evaluate',{expression:"JSON.stringify({v:document.querySelector('#search').value,p:document.querySelector('#panel').className})",returnByValue:true});
  console.log('EVAL:',JSON.stringify(r).slice(0,300));
  await new Promise(r=>setTimeout(r,WAIT));
  const shot=await send('Page.captureScreenshot',{format:'png'});
  if(shot.data){ fs.writeFileSync(OUT,Buffer.from(shot.data,'base64')); console.log('saved',OUT); }
  ws.close(); process.exit(0);
})();
