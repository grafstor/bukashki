'use strict';
// Read-only archive API. Only the explicit command at the bottom may build
// derived snapshots. A page visit never executes the simulation on the server.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const read=(dir,file)=>fs.readFileSync(path.join(dir,file));
const json=(dir,file)=>JSON.parse(read(dir,file));
const engine=()=>hash(read(__dirname,'../kernel/engine.js'));
// Current restore keeps the metabolic constants of pre-rebalance shoals.
const legacyShoals='dc23cae4893f7e23b092ab1b071879f4aa44a8ea3fbc56f65b6bd9f1c6e969ce';
const sharedGut='ec1b1d827fe9e6a6a93be30b53549766e0397efdf6e3f11e5347744fbf3a5a61';
const firstBalance='379b4f31581fd0324570f8cd52c44116cfd379672e8b51a7169686b2e572889b';
const numberFile=/^[1-9]\d{0,6}\.json$/;
function manifest(dir){
  const job=json(dir,'job.json'),cp=json(dir,'checkpoint.json'),status=json(dir,'progress.json');
  const frames=new Map();
  function add(tick,key,source){
    if(Number.isSafeInteger(tick)&&tick>=0&&tick<=cp.tick)frames.set(tick,{tick,key,source});
  }
  add(job.from*48,'start','start');
  if(cp.done){
    for(const slot of ['slot-0','slot-1']){
      if(fs.existsSync(path.join(dir,slot+'.json')))add(json(dir,slot+'.json').tick,slot,'slot');
    }
    const index=path.join(dir,'review','index.json');
    if(fs.existsSync(index)){
      const cache=json(dir,'review/index.json');
      if(cache.sha256===cp.sha256&&cache.source===job.source)
        for(const tick of cache.ticks)add(tick,'r'+tick,'verified');
    }
  }
  for(const name of fs.readdirSync(dir))if(numberFile.test(name))add(Number(name.split('.')[0])*48,name.slice(0,-5),'saved');
  // Prefer an immutable milestone when a running job is already advancing.
  if(cp.done||!frames.has(cp.tick))add(cp.tick,'last',cp.done?'final':'last');
  return {seed:job.seed,scale:job.scale,state:status.state,done:cp.done,tick:cp.tick,
    cycle:job.cycle===true,highPower:job.highPower===true,
    compatible:[engine(),legacyShoals,firstBalance,sharedGut,hash(read(__dirname,'../kernel/v6-cycle/engine.js')),
      hash(read(__dirname,'../kernel/engine-v6-power.js'))].includes(job.versions['engine.js']),frames:[...frames.values()].sort((a,b)=>a.tick-b.tick)};
}
function frame(dir,key){
  if(key==='start')return read(dir,'initial.json');
  if(key==='last'){
    const {name}=json(dir,'checkpoint.json');
    if(['slot-0.json','slot-1.json','final.json'].includes(name))return read(dir,name);
  }
  if(numberFile.test(key+'.json'))return read(dir,key+'.json');
  if((key==='slot-0'||key==='slot-1')&&json(dir,'checkpoint.json').done)return read(dir,key+'.json');
  if(/^r\d{1,12}$/.test(key)){
    const index=json(dir,'review/index.json'),cp=json(dir,'checkpoint.json');
    if(cp.done&&index.sha256===cp.sha256&&index.source===json(dir,'job.json').source&&index.ticks.includes(+key.slice(1))){
      const bytes=zlib.gunzipSync(read(dir,'review/'+key+'.gz'),{maxOutputLength:192e6});
      if(hash(bytes)===index.hashes[key])return bytes;
    }
  }
  throw Error('Нет такого снимка');
}
module.exports={manifest,frame};

// Optional one-off archive enrichment for an already completed run. All
// prior checkpoints, every CSV row and the exact final digest must match.
// Never overwrite a run, its milestones or a published cache.
if(require.main===module){
  const assert=require('node:assert/strict'),R=require('../web/review-data.js'),L=require('../kernel/engine.js');
  const dir=path.resolve(process.argv[2]),root=path.dirname(path.dirname(dir));
  const idle=()=>assert.ok(!fs.existsSync(path.join(root,'.series.pid'))&&!fs.existsSync(path.join(dir,'running.pid')),'Идёт расчёт');
  idle();
  const info=manifest(dir),cp=json(dir,'checkpoint.json'),job=json(dir,'job.json');
  assert.ok(cp.done&&info.compatible&&job.from===0);
  assert.ok(!fs.existsSync(path.join(dir,'review')));
  const csv=read(dir,'history.csv');
  assert.equal(csv.length,cp.csvBytes);
  const rows=R.parse(csv.toString(),info.tick),targets=new Set(R.moments(rows).map(e=>rows[e.i].tick));
  const stride=Math.max(1,Math.ceil(rows.length/14));
  for(let i=stride;i<rows.length;i+=stride)targets.add(rows[i].tick);
  const known=new Map(info.frames.map(f=>[f.tick,f.key]));
  const start=frame(dir,'start');assert.equal(hash(start),job.source);
  const w=L.World.restore(JSON.parse(start)),K=require('../kernel/shoals.js');
  assert.ok(K.supports(w));
  const kernel=K.create(L,w,null,process.argv[3]==='--native');
  const cache={source:job.source,sha256:cp.sha256,ticks:[],hashes:{}};
  const tmp=fs.mkdtempSync(path.join(dir,'.review-'));
  let bytes=0;
  try{
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(!(i%100))idle();
      kernel.run(row.tick-w.tick);
      assert.ok(R.matches(w,row),'Несовпадение в строке '+(i+2));
      if(!targets.has(row.tick)&&!known.has(row.tick))continue;
      kernel.sync();
      const raw=JSON.stringify(w.snapshot()),digest=hash(raw);
      if(known.has(row.tick)){
        assert.equal(digest,hash(frame(dir,known.get(row.tick))));
        if(row.tick===info.tick)assert.equal(digest,cp.sha256);
      }else{
        const id='r'+row.tick;
        const data=zlib.gzipSync(raw,{level:1});
        bytes+=data.length;assert.ok(bytes<=64*1024*1024);
        fs.writeFileSync(path.join(tmp,id+'.gz'),data,{flag:'wx'});
        cache.ticks.push(row.tick);cache.hashes[id]=digest;
      }
    }
    assert.equal(w.tick,cp.tick);
    fs.writeFileSync(path.join(tmp,'index.json'),JSON.stringify(cache),{flag:'wx'});
    fs.renameSync(tmp,path.join(dir,'review'));
    console.log(info.seed,rows.length,'rows',cache.ticks.length,'extra frames',bytes,'bytes',cp.sha256);
  }finally{kernel.close();}
}
