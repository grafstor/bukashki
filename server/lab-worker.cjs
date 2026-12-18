'use strict';
// Each independent world lives in a separate process. IPC carries only
// progress and occasional complete snapshots. No simulation runs in the UI.
const Life=require('../kernel/engine.js');
const {create,createNative}=require('../kernel/bridge.js');
let stop=false;
process.on('disconnect',()=>process.exit(0));
process.once('message',async task=>{
  process.on('message',m=>{if(m==='stop')stop=true});
  let kernel;
  const send=message=>new Promise((resolve,reject)=>process.send(message,e=>e?reject(e):resolve()));
  try{
    const {snapshot,seed,scale,settings,threads,engine,physics,target}=task;
    const w=snapshot?Life.World.restore(JSON.parse(snapshot)):new Life.World(seed,{...settings,scale,ocean:true});
    if(!w.ocean)throw Error('Для фонового расчёта нужен океан');
    task=null;
    const options={physics:physics==='auto'?undefined:physics==='parallel'};
    const shoals=require('../kernel/shoals.js'),mobile=shoals.supports(w);
    kernel=mobile?shoals.create(Life,w):w.ecology?{get alive(){return w.bugs.length>0},run:n=>w.run(n),sync(){},close(){},parallelPhysics:false}:
      engine==='native'?await createNative(Life,w,threads,options):await create(Life,w,threads,null,options);
    const start=performance.now(),from=w.tick;
    let lastReport=0,lastSave=0;
    async function report(state,save){
      const now=performance.now();
      if(save){kernel.sync();lastSave=now}
      lastReport=now;
      const c=w.census(),total=w.bugs.length;
      await send({state,...(mobile?{engine:'wasm-v6'}:{}),epoch:w.epoch,total,counts:c.counts,species:c.ranked.length,
        eyes:w.bugs.reduce((n,b)=>n+Number(b.body.eyes.length>0),0),generation:c.maxGen,kills:w.stats.kills,
        rate:Math.round((w.tick-from)*10000/Life.EPOCH/Math.max(1,now-start))/10,
        parallel:kernel.parallelPhysics,...(save?{snapshot:JSON.stringify(w.snapshot())}:{})});
    }
    await report('running',true);
    while(w.tick<target*Life.EPOCH&&kernel.alive&&!stop){
      const end=performance.now()+75;
      do{
        kernel.run(Life.EPOCH-w.tick%Life.EPOCH);
      }while(kernel.alive&&w.epoch<target&&performance.now()<end);
      const now=performance.now();
      if(now-lastReport>=500)await report('running',now-lastSave>=Math.max(4000,2000*w.scale));
      await new Promise(resolve=>setImmediate(resolve));
    }
    await report(!kernel.alive?'extinct':w.epoch>=target?'done':'paused',true);
  }catch(error){
    await send({state:'error',error:String(error.message).slice(0,200)}).catch(()=>{});
  }finally{
    kernel?.close();
    if(process.connected)process.disconnect();
  }
});
