'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');
const {createSeries}=require('../server/series-api.cjs');
const {plan,hash}=require('../cli/selection.cjs');
const Life=require('../kernel/engine.js');

function folder(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bukashki-series-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
async function wait(s){
  for(let i=0;i<1000&&s.busy;i++)await delay(30);
  assert.equal(s.busy,false);
  const {run}=s.status();
  assert.notEqual(run.stage,'error',run.error);
  return run;
}
test('Панель задаёт число миров независимо от потоков. Ключ воспроизводит имена',()=>{
  const params={count:1000,key:'Группа 2'};
  const a=plan(params,true),b=plan({...params,food:0},true);
  assert.deepEqual(a.worlds,b.worlds);
  assert.equal(new Set(a.worlds.map(w=>w.seed)).size,1000);
  assert.notEqual(plan({},true).key,plan({},true).key);
  assert.ok(a.worlds.every((w,i)=>w.id===String(i+1).padStart(2,'0')));
  assert.equal(a.checkpoint,384);assert.equal(a.settings.food,18);
  assert.equal(plan().worlds[0].seed,'Прилив');
  assert.equal(plan({count:1,single:'Риф'},true).worlds[0].seed,'Риф');
  assert.equal(plan({count:1,single:a.worlds[2].seed},true).worlds[0].seed,a.worlds[2].seed);
  assert.throws(()=>plan({count:2,single:'Риф'}));
  assert.throws(()=>plan({count:1,single:'../Риф'}));
  for(const options of [{count:0},{count:1.5},{count:1001},{until:0},{key:'../'},{scale:3},{food:201}]){
    assert.throws(()=>plan(options,true));
  }
});
test('Пауза до сравнения, открытие панели заново и продолжение из снимка без повторного старта',async t=>{
  const dir=folder(t),s=createSeries(dir);
  const {id}=s.command('start',{key:'Волна',scale:1,food:17,count:2,until:20});
  assert.throws(()=>s.command('start',{}));
  assert.throws(()=>createSeries(dir).command('start',{}));
  s.command('pause',{id});
  const first=await wait(s);
  assert.equal(first.stage,'paused');
  assert.equal(first.worlds[1].live,null);
  const stamp=fs.statSync(path.join(dir,id,'01','initial.json')).mtimeMs;
  // Recreate a power loss at the paused checkpoint. No process owns these markers.
  const file=path.join(dir,id,'series.json');
  fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file)),stage:'selection',active:'01'}));
  for(const name of ['.series.pid',path.join(id,'01','running.pid')])fs.writeFileSync(path.join(dir,name),'2000000000');
  const next=createSeries(dir);
  assert.equal(next.status().run.stage,'paused');
  next.command('resume',{id});
  const r=await wait(next);
  assert.equal(r.stage,'finished');
  assert.equal(fs.statSync(path.join(dir,id,'01','initial.json')).mtimeMs,stamp);
  for(const w of r.worlds){
    assert.equal(w.live.epoch,20);assert.equal(w.result.pop,w.live.pop);
    const read=n=>fs.readFileSync(path.join(dir,id,w.id,n),'utf8');
    const start=JSON.parse(read('initial.json'));
    assert.equal(start.tick,0);assert.equal(start.settings.food,17);
    assert.equal(start.bugs.length,168);assert.ok(start.bugs.every(b=>!b.parent&&b.gen===1));
    const direct=Life.World.restore(start).run(20*Life.EPOCH);
    assert.equal(JSON.stringify(direct.snapshot()),read('final.json'));
  }
  assert.throws(()=>next.command('resume',{id}));
  assert.throws(()=>next.world(id,'..',''));
  assert.throws(()=>next.world(id,'01','job.json'));
});
test('Первая отметка сохраняется, все выжившие продолжают по очереди',async t=>{
  const dir=folder(t),s=createSeries(dir);
  // At 11% food this fixture exercises both early extinction and continuation.
  const {id}=s.command('start',{key:'classic',count:3,until:385,food:11});
  const r=await wait(s);
  assert.equal(r.stage,'finished');
  for(const w of r.worlds){
    assert.ok(w.result);
    if(w.result.pop){
      assert.equal(w.result.epoch,384);
      assert.ok(w.live.epoch>384||w.live.state==='extinct');
      assert.ok(s.world(id,w.id,'384').bytes.length>0);
    }else assert.equal(w.live.state,'extinct');
    assert.equal(w.live.state==='done'||w.live.state==='extinct',true);
  }
  assert.ok(r.worlds.some(w=>w.live.epoch===385));
  assert.ok(r.worlds.some(w=>w.live.state==='extinct'));
  const next=s.command('start',{count:1,scale:1,until:1});
  await wait(s);
  assert.notEqual(next.id,id);
  assert.equal(s.status(id).run.worlds.length,3);
  assert.ok(s.world(id,'01','start').bytes.length>0);
});


test('Один мир проходит отметку сравнения без перезапуска, итог совпадает с JS',async t=>{
  const dir=folder(t),s=createSeries(dir);
  const {id}=s.command('start',{key:'classic',count:1,scale:8,until:385,food:18});
  const r=await wait(s),[world]=r.worlds;
  assert.equal(r.stage,'finished');
  assert.equal(world.result.epoch,384);
  assert.ok(world.result.pop>0);
  assert.equal(world.live.epoch,385);
  assert.equal(world.live.state,'done');
  const file=name=>fs.readFileSync(path.join(dir,id,'01',name+'.json'),'utf8');
  const get=key=>s.world(id,'01',key).bytes.toString();
  const meta=JSON.parse(get('review.json'));
  assert.ok(meta.compatible&&meta.done&&meta.cycle&&r.cycle);
  const job=JSON.parse(file('job')),cp=JSON.parse(file('checkpoint'));
  // Saved runs use the original version key even after the engine moved.
  assert.equal(job.versions['engine.js'],hash(require.resolve('../kernel/engine.js')));
  for(const [,asset] of get('start').matchAll(/(?:src|href)="([^"]+)"/g)){
    assert.equal(get(asset),fs.readFileSync(path.join(__dirname,'..',asset),'utf8'),asset);
  }
  assert.equal(get('engine.js'),get('kernel/engine.js'));
  assert.ok(job.cycle&&Math.abs(cp.resources.total-job.initialMinerals)<1e-7);
  assert.deepEqual(world.live.resources,cp.resources);
  assert.deepEqual(cp.resources,Life.mineralBudget(Life.World.restore(JSON.parse(file('final')))));
  assert.deepEqual(meta.frames.map(f=>f.key),['start','32','64','100','138','192','256','384','last']);
  assert.equal(get('frame-384.json'),file('384'));
  assert.equal(get('frame-last.json'),file('final'));
  const R=require('../web/review-data.js'),rows=R.parse(get('history.csv'),meta.tick);
  assert.equal(rows.length,386);
  for(const f of meta.frames){
    const map=Life.World.restore(JSON.parse(get('frame-'+f.key+'.json')));
    assert.ok(R.matches(map,rows[R.indexAt(rows,f.tick)]));
  }
  const a=Life.World.restore(JSON.parse(file('384')));
  assert.equal(JSON.stringify(a.run(Life.EPOCH).snapshot()),file('final'));
});

test('Панель сохраняет повышенную мощность и воспроизводит мир после паузы',async t=>{
  const dir=folder(t),s=createSeries(dir);
  const {id}=s.command('start',{key:'classic',count:1,scale:2,food:18,until:32,highPower:true});
  s.command('pause',{id});
  const first=await wait(s);
  assert.equal(first.stage,'paused');
  s.command('resume',{id});
  const run=await wait(s);
  assert.equal(run.stage,'finished');
  const get=key=>s.world(id,'01',key).bytes.toString();
  const meta=JSON.parse(get('review.json'));
  assert.ok(run.highPower&&meta.highPower&&meta.done);
  const w=Life.World.restore(JSON.parse(get('frame-start.json')));
  assert.ok(w.highPower&&w.bugs.every(b=>b.body.highPower));
  w.run(meta.tick);
  assert.ok(JSON.stringify(w.snapshot())===get('frame-last.json'));
});
