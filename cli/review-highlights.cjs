'use strict';
// Recover missing turning points from a stopped run, one interval at a time.
// The original checkpoints, journal and job metadata are never modified.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {manifest,frame}=require('./review.cjs'),R=require('../web/review-data.js');
const {hash}=require('./selection.cjs');
const digest=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
function restoreHighlights(dir){
  const read=name=>fs.readFileSync(path.join(dir,name));
  const json=name=>JSON.parse(read(name));
  const job=json('job.json'),cp=json('checkpoint.json');
  function idle(){
    assert(!fs.existsSync(path.resolve(dir,'../../.series.pid'))&&!fs.existsSync(path.join(dir,'running.pid')),'Идёт расчёт');
    assert.equal(json('checkpoint.json').sha256,cp.sha256);
  }
  idle();
  assert(cp.done||json('progress.json').state==='paused');
  assert.equal(digest(read(cp.name)),cp.sha256);
  const pinned=require.resolve('../kernel/engine-v6-power.js');
  const engine=job.versions['engine.js']===hash(pinned)?pinned:require.resolve('../kernel/engine.js');
  for(const name of ['engine.js','kernel/shoals.js','kernel/shoals.node']){
    const file=name==='engine.js'?engine:path.join(__dirname,'../kernel',path.basename(name));
    assert.equal(hash(file),job.versions[name],name);
  }
  const L=require(engine);
  const bytes=read('history.csv');
  assert.equal(bytes.length,cp.csvBytes);
  const rows=R.parse(bytes.toString(),cp.tick);
  const frames=manifest(dir).frames.map(f=>({...f,i:R.indexAt(rows,f.tick)}));
  const byIndex=new Map(frames.map(f=>[f.i,f]));
  const targets=R.highlights(rows,frames).filter(c=>!byIndex.has(c.i));
  const starts=new Set(targets.map(c=>c.before));
  const kernel=require('../kernel/shoals.js');
  let saved=0;
  for(const lo of starts){
    const group=targets.filter(c=>c.before===lo),hi=group[0].after;
    const pending=new Set(group.map(c=>c.i));
    idle();
    const source=frame(dir,byIndex.get(lo).key);
    const w=L.World.restore(JSON.parse(source));
    assert.equal(digest(JSON.stringify(w.snapshot())),digest(source));
    assert.equal(w.tick,rows[lo].tick);
    const k=kernel.create(L,w,null,true,8);
    const out=[];
    try{
      console.log('Replay',rows[lo].epoch,'→',rows[hi].epoch);
      for(let j=lo+1;j<=hi;j++){
        if((j-lo)%100===0)idle();
        const r=rows[j];
        k.run(r.tick-w.tick);
        assert(R.matches(w,r),'Расхождение на эпохе '+r.epoch);
        if((j-lo)%1000===0)console.log('Verified to',r.epoch);
        if(!pending.has(j)&&j!==hi)continue;
        k.sync();
        const snapshot=JSON.stringify(w.snapshot());
        if(j===hi){
          const expected=digest(frame(dir,byIndex.get(hi).key));
          assert.equal(digest(snapshot),expected);
          console.log('Verified endpoint',r.epoch,expected);
        }else{
          assert.equal(r.tick,r.epoch*L.EPOCH);
          assert.equal(digest(JSON.stringify(L.World.restore(JSON.parse(snapshot)).snapshot())),digest(snapshot));
          out.push({epoch:r.epoch,snapshot});
        }
      }
    }finally{k.close()}
    idle();
    for(const {epoch,snapshot} of out){
      const disk=fs.statfsSync(dir);
      assert(disk.bavail*disk.bsize>21*1024**3,'Недостаточно места');
      const temp=path.join(dir,'.highlight-'+epoch+'-'+process.pid);
      fs.writeFileSync(temp,snapshot,{flag:'wx'});
      try{
        const sha=hash(temp);
        assert.equal(sha,digest(snapshot));idle();
        // Atomic and exclusive: do not replace an existing milestone.
        fs.linkSync(temp,path.join(dir,epoch+'.json'));
        console.log('Saved',epoch,sha);saved++;
      }finally{fs.unlinkSync(temp)}
    }
  }
  console.log('New verified snapshots',saved);
}
if(require.main===module)restoreHighlights(path.resolve(process.argv[2]));
