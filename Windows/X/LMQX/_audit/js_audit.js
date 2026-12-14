const fs=require('fs'),vm=require('vm');
const files=[String.raw`C:\Users\21305\Desktop\X\LMQX\架构\关系数据.js`,String.raw`C:\Users\21305\Desktop\X\LMQX\政和架构\关系数据.js`];
for(const f of files){
  const src=fs.readFileSync(f,'utf8');
  const ctx={window:{}};
  try{ vm.createContext(ctx); vm.runInContext(src,ctx);}catch(e){ console.log('LOAD FAIL',f,e.message); continue; }
  const d=ctx.window.GRAPH_DATA;
  console.log('==== '+f);
  console.log('nodes',d.nodes.length,'edges',d.edges.length,'clusters',(d.clusters||[]).length);
  const ids=new Set(); const dup=[];
  for(const n of d.nodes){ if(ids.has(n.id)) dup.push(n.id); ids.add(n.id); }
  console.log('dup node ids',dup);
  const bad=[];
  for(const e of d.edges){ if(!ids.has(e.s)) bad.push(['s',e.s,e.label]); if(!ids.has(e.t)) bad.push(['t',e.t,e.label]); }
  console.log('dangling edges',bad.length, bad.slice(0,20));
  const types={}; for(const n of d.nodes) types[n.type]=(types[n.type]||0)+1;
  console.log('types',types);
  const et={}; for(const e of d.edges) et[e.type]=(et[e.type]||0)+1;
  console.log('edge types',et);
  const conf={}; for(const e of d.edges) conf[e.conf]=(conf[e.conf]||0)+1;
  console.log('conf',conf);
  const cl={}; for(const n of d.nodes) cl[n.cluster]=(cl[n.cluster]||0)+1;
  console.log('clusters used',cl);
  const declared=new Set((d.clusters||[]).map(c=>c.id));
  console.log('undeclared clusters',Object.keys(cl).filter(k=>!declared.has(k)));
}
