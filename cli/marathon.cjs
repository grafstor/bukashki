#!/usr/bin/env node
'use strict';
// Single-world headless run. The two alternating slots never overwrite the
// last published checkpoint until its replacement has been fully written.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {values:args}=require('node:util').parseArgs({options:{
  dir:{type:'string'},load:{type:'string'},until:{type:'string'},threads:{type:'string'},
  'power-v6':{type:'boolean'},
  fresh:{type:'boolean'},seed:{type:'string'},scale:{type:'string'},food:{type:'string'},'pause-at':{type:'string'},'fixed-v6':{type:'boolean'},'cycle-v6':{type:'boolean'},'high-power':{type:'boolean'},'v6-native':{type:'boolean'},'single-world':{type:'boolean'}
}});
const dir=path.resolve(args.dir),file=name=>path.join(dir,name);
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const read=name=>fs.readFileSync(file(name),'utf8');
const put=(name,data)=>{fs.writeFileSync(file(name+'.tmp'),data);fs.renameSync(file(name+'.tmp'),file(name))};
let threads=Number(args.threads??6);
const starting=args.fresh||args.load;
let pauseAt=args['pause-at']===undefined?Infinity:Number(args['pause-at']);
if(pauseAt!==Infinity)assert.ok(!args.load&&Number.isSafeInteger(pauseAt)&&pauseAt>0);
const food=Number(args.food);
if(args.food!==undefined)assert.ok(args.fresh&&Number.isInteger(food)&&food>=0&&food<=200);
assert.ok(!(args.fresh&&args.load),'Новый мир нельзя одновременно загружать из снимка');
assert.ok(args.fresh||(!args.seed&&!args.scale),'Ключ и размер задаются при запуске с нуля');
assert.ok(Number.isInteger(threads)&&threads>0&&threads<=8);
let stop=false,acceptSample;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stop=true});
// A queued pause can arrive while Node is still starting the world.
if(process.send){
  process.on('message',m=>{
    if(m==='pause')stop=true;
    if(m==='pause'||m==='continue')acceptSample?.();
  });
  process.on('disconnect',()=>{stop=true;acceptSample?.()});
  process.channel.unref();
}
async function main(){
  fs.mkdirSync(dir,{recursive:true});
  const lock=file('running.pid');
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  let kernel;
  try{
    let meta,src,slot=0,fresh;
    // Pinned sources for the original million-epoch job. Only trusted, local
    // modules are eligible. Validate all three digests before loading a kernel.
    if(!starting)meta=JSON.parse(read('job.json'));
    const climate=args.fresh||meta?.controller==='ocean-v6';
    const pinned=meta?.versions?.['engine.js']==='9926f8ac3ab9cdc94e41796667a301fc15ec22239826d9f22fa4b09da389558f';
    // A paused cycle world keeps all three original digests on resume.
    const oldCycle=args['cycle-v6']||meta?.versions?.['engine.js']==='ccc687c0bbcdf759fbb5102778bac68a29264e1598b508a74bfbbf13f9f6460a';
    const oldPower=args['power-v6']||meta?.versions?.['engine.js']==='7809c97f6da23aef060619f66299cdcea8ff26548ddacec3a7c24b59013640a8';
    const engine=oldPower?'kernel/engine-v6-power.js':'kernel/engine.js';
    assert.ok(!args['high-power']||(args.fresh&&!args['fixed-v6']&&!oldCycle));
    // Keep the original manifest keys so existing checkpoints still validate.
    const files=climate?{'engine.js':args['fixed-v6']?'kernel/engine-v6-fixed.js':oldCycle?'kernel/v6-cycle/engine.js':engine}:{'engine.js':pinned?'kernel/engine-v4.js':engine,
      'kernel/bridge.js':pinned?'kernel/bridge-v4.js':'kernel/bridge.js','kernel/ocean.node':'kernel/ocean.node'};
    // A resumed world keeps the backend recorded at creation, including
    // older jobs whose manifest only contains the JS reference engine.
    const accelerated=climate&&!args['fixed-v6']&&(starting||!!meta?.versions?.['kernel/shoals.js']);
    const native=accelerated&&(starting?args['v6-native']:!!meta.versions['kernel/shoals.node']);
    if(climate)threads=native&&process.platform==='darwin'?
      Math.min(Number(args.threads??8),require('node:os').availableParallelism()):1;
    if(accelerated){
      files['kernel/shoals.js']=oldCycle?'kernel/v6-cycle/shoals.js':'kernel/shoals.js';
      const binary=native?'kernel/shoals.node':'kernel/shoals.wasm';
      files[binary]=oldCycle?'kernel/v6-cycle/'+path.basename(binary):binary;
    }
    const versions=Object.fromEntries(Object.entries(files).map(([k,f])=>[k,hash(fs.readFileSync(path.join(__dirname,'..',f)))]));
    if(meta)assert.deepEqual(versions,meta.versions);
    const L=require('../'+files['engine.js']);
    if(starting){
      assert.ok(!fs.existsSync(file('job.json')),'Этот прогон уже существует. Для продолжения оставьте только --dir и --threads');
      if(climate)fresh=new L.World(args.seed??'Прилив',{scale:Number(args.scale??2),climate:true,highPower:!!args['high-power'],
        food:args.food===undefined?L.RESOURCE_DEFAULTS.food:food});
      const raw=climate?JSON.stringify(fresh.snapshot()):fs.readFileSync(args.load,'utf8');
      src=raw.trimStart().startsWith('{')?raw:raw.match(/<script id="initial" type="application\/json">(.*?)<\/script>/)[1];
      const input=fresh??JSON.parse(src);
      meta={source:hash(src),from:input.tick/L.EPOCH,target:Number(args.until),seed:input.seed,created:Date.now(),versions};
      if(climate)Object.assign(meta,{controller:'ocean-v6',scale:input.scale??1,fresh:true});
      if(fresh?.highPower)meta.highPower=true;
      if(fresh?.cycle)Object.assign(meta,{cycle:true,initialMinerals:L.mineralBudget(fresh).total});
      assert.ok(Number.isSafeInteger(meta.target)&&meta.target>meta.from&&Number.isSafeInteger(meta.target*L.EPOCH));
    }else{
      const checkpoint=JSON.parse(read('checkpoint.json'));
      src=read(checkpoint.name);assert.equal(hash(src),checkpoint.sha256);
      slot=checkpoint.slot;
      if(checkpoint.done)return;
      fs.truncateSync(file('history.csv'),checkpoint.csvBytes);
    }
    if(pauseAt!==Infinity)assert.ok(climate&&pauseAt<meta.target);
    const w=fresh??L.World.restore(JSON.parse(src));
    assert.ok(climate?w.climate:!w.ecology,'Для снимков экосистемы используйте cli/run.cjs --engine js');
    if(!fresh)assert.equal(hash(JSON.stringify(w.snapshot())),hash(src));
    assert.ok(w.ocean&&w.bugs.length>0);
    if(starting){
      if(climate)assert.ok(w.tick===0&&w.stats.born===0&&w.bugs.every(b=>b.gen===1&&b.parent===0));
      put('initial.json',src);
      put('job.json',JSON.stringify(meta));
      put('history.csv','epoch,total,photos,foragers,hunters,species,sighted,gen,ever,born,deaths,kills,mutations'+
        (climate?',crosses,outcrosses,divisions,famine':'')+'\n');
    }
    const started=performance.now(),from=w.tick;
    const initialPopulation=w.bugs.length-w.stats.born+w.stats.deaths;
    kernel=accelerated?require('../'+files['kernel/shoals.js']).create(L,w,null,native,threads):climate?{get alive(){return w.bugs.length>0},run:n=>w.run(n),sync(){},close(){},parallelPhysics:false}:
      await require('../'+files['kernel/bridge.js']).createNative(L,w,threads);
    // Keep early losses and later rebounds browsable, with sparser maps for
    // longer runs. Only serialise state, never render the world here.
    function landmark(){
      const e=w.epoch;
      if(e===10000||e%100000===0)return true;
      if(!climate)return false;
      if([138,L.YEAR,2*L.YEAR,1000].includes(e))return true;
      if(!w.roaming)return false;
      if(e<1000)return [32,64,100,256,512,768].includes(e);
      return e%(e<=5000?500:e<=10000?1000:e<=100000?5000:50000)===0;
    }
    let lastSaved=-1,lastTime=0,lastPrint=0,lastEpoch=w.epoch,lastReport=0,rows='';
    function flush(){
      if(rows){fs.appendFileSync(file('history.csv'),rows);rows='';}
    }
    let resources=null;
    function save(done){
      flush();
      if(!src)kernel.sync();
      if(w.cycle){
        resources=L.mineralBudget(w);
        assert.ok(Math.abs(resources.total-meta.initialMinerals)<1e-8*Math.max(1,meta.initialMinerals),'Нарушен баланс вещества');
      }
      const data=src??JSON.stringify(w.snapshot());
      const sha256=hash(data);
      slot=1-slot;
      const name=done?'final.json':'slot-'+slot+'.json';
      put(name,data);
      assert.equal(hash(read(name)),sha256);
      const milestone=done||landmark();
      if(milestone){
        // All slots and landmarks are checked on disk. Only rebuild the
        // complete geography when finishing, pausing, or loading a job.
        if(done||stop||!accelerated)assert.equal(hash(JSON.stringify(L.World.restore(JSON.parse(data)).snapshot())),sha256);
        if(!done&&w.epoch){
          const sample=w.epoch+'.json';
          put(sample,data);assert.equal(hash(read(sample)),sha256);
        }
      }
      lastSaved=w.epoch;lastTime=performance.now();
      put('checkpoint.json',JSON.stringify({name,slot,epoch:w.epoch,tick:w.tick,sha256,done,...(resources?{resources}:{}),csvBytes:fs.statSync(file('history.csv')).size}));
    }
    function report(state,writeRow){
      const last=w.history.at(-1);
      const c=w.tick%L.EPOCH===0&&last?.epoch===w.epoch?last:w.census(),total=w.bugs.length;
      const species=c.species??c.ranked.length;
      assert.equal(total,initialPopulation+w.stats.born-w.stats.deaths);
      const sighted=w.bugs.reduce((n,b)=>n+Number(b.body.eyes.length>0),0);
      if(writeRow)rows+=[w.epoch,total,...c.counts,species,sighted,c.maxGen,w.lastSpecies,w.stats.born,w.stats.deaths,w.stats.kills,w.stats.mutations,
        ...(climate?[w.stats.crosses,w.stats.outcrosses,w.stats.divisions,+w.famine.toFixed(3)]:[])].join(',')+'\n';
      if(writeRow&&lastReport&&performance.now()-lastReport<250&&rows.length<65536)return;
      flush();lastReport=performance.now();
      const elapsed=(performance.now()-started)/1000;
      const info={state,epoch:w.epoch,target:meta.target,tick:w.tick,threads,engine:accelerated?(native?'native-v6':'wasm-v6'):climate?'js':'native',parallel:kernel.parallelPhysics,
        ...(climate?{crosses:w.stats.crosses,divisions:w.stats.divisions}:{}),
        rate:+((w.tick-from)/L.EPOCH/Math.max(elapsed,.01)).toFixed(2),seconds:+elapsed.toFixed(1),saved:lastSaved,...(resources?{resources}:{}),
        pop:total,roles:c.counts,species,ever:w.lastSpecies,sighted,gen:c.maxGen,kills:w.stats.kills,updated:Date.now()};
      put('progress.json',JSON.stringify(info));
      if(!lastPrint||w.epoch-lastEpoch>=5000||state!=='running'){
        console.log(JSON.stringify(info));lastPrint=performance.now();lastEpoch=w.epoch;
      }
    }
    if(starting)report('running',true);
    save(false);src=null;
    report('running',false);
    while(w.tick<meta.target*L.EPOCH&&kernel.alive&&!stop&&w.epoch<pauseAt){
      const goal=Math.min(meta.target,climate?w.epoch+1:Math.floor(w.epoch/100)*100+100);
      while(w.tick<goal*L.EPOCH&&kernel.alive&&!stop){
        kernel.run(Math.min(8*L.EPOCH,goal*L.EPOCH-w.tick));
        await new Promise(resolve=>setImmediate(resolve));
      }
      const done=w.tick>=meta.target*L.EPOCH||!kernel.alive;
      if(!done&&!stop&&w.epoch===pauseAt&&args['single-world']&&process.connected){
        // A single-world series has nobody else to schedule. Let the parent
        // verify its comparison point, then keep the already warm kernel.
        report('running',true);save(false);report('paused',false);
        process.channel.ref();
        await new Promise(resolve=>{
          acceptSample=resolve;
          process.send('sample',err=>{if(err){stop=true;resolve();}});
        });
        acceptSample=null;process.channel?.unref();
        if(stop)return;
        pauseAt=Infinity;
        report('running',false);
        continue;
      }
      if(w.epoch>=pauseAt)stop=true;
      if(!accelerated&&(done||stop))kernel.sync();
      const state=!kernel.alive?'extinct':done?'done':stop?'paused':'running';
      report('running',true);
      if(done||stop||landmark()||w.epoch===Math.floor(meta.from/100)*100+100||performance.now()-lastTime>=(climate?20000:45000)){
        save(done);
        report(state,false);
      }
    }
    if((stop||w.epoch>=pauseAt)&&kernel.alive&&w.epoch<meta.target&&JSON.parse(read('progress.json')).state!=='paused'){save(false);report('paused',false)}
  }finally{kernel?.close();fs.unlinkSync(lock)}
}
main().catch(e=>{console.error(e);process.exitCode=1});
